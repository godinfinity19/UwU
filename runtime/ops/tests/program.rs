//! The program that runs Rust Ops' runner (ADR-192): its settings from the environment and its secrets from files its
//! service manager hands it, the door's clock compared with its own before any command, and one JSON line for what each
//! step did. The program itself, connected to a real journal and door, is run by `program_e2e.rs`.
#![cfg(feature = "command")]

mod persons;
mod returning;

use std::cell::RefCell;
use std::collections::{BTreeSet, HashMap, VecDeque};
use std::ffi::OsString;
use std::fs;
use std::io::{self, Write};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::atomic::{AtomicU32, Ordering};

use returning::approve_return;
use serde_json::Value;
use uwu_ops::{
    AllocationId, Answer, At, Authorities, Authority, AuthorityMoved, CommandKind, Config, DatabaseCode, Desired,
    DesiredState, Desires, DoorClock, Event, Export, Fact, FakeProvider, Faults, Generation, Handover, Handovers,
    Holder, HostSeen, Intent, Journal, JournalFault, Log, Lookup, ManualClock, MemoryJournal, OnController, OnJournal,
    Program, Provider, Rebuild, Rebuilds, ReleaseConfig, ReportWritten, Reservation, ReviewReason, Settle, Skew,
    Snapshot, Stage, Ticket, Unanswered, Unreachable,
};

const START_MS: u64 = 1_797_825_579_000;
/// RFC 8032's first test key (`contract/hosting/rfc8032-test-1.json`), never a key in use.
const SEED_HEX: &str = "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60";
const PUBLIC: &str = "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo";
const ROOT_PEM: &str = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n";

/// A folder of this test's own, as the service manager's credentials folder or beside it.
fn folder(name: &str) -> PathBuf {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let path = std::env::temp_dir().join(format!(
        "uwu-ops-program-{}-{name}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::SeqCst)
    ));
    fs::create_dir_all(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    path
}

fn write(path: &Path, bytes: &[u8], mode: u32) {
    fs::write(path, bytes).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
}

/// A host as the program should find it: its settings, a credentials folder holding the key and the journal's
/// password, and the journal's root beside it.
struct Host {
    variables: HashMap<&'static str, OsString>,
    credentials: PathBuf,
}

impl Host {
    fn new() -> Host {
        let credentials = folder("credentials");
        write(
            &credentials.join("command-key"),
            format!("{SEED_HEX}\n").as_bytes(),
            0o400,
        );
        write(&credentials.join("journal-password"), b"written-down\n", 0o400);
        let root = folder("root").join("root.pem");
        write(&root, ROOT_PEM.as_bytes(), 0o644);
        let variables = HashMap::from([
            ("UWU_OPS_NAME", OsString::from("ovh-1")),
            (
                "UWU_OPS_JOURNAL",
                OsString::from("host=db.example.com dbname=postgres user=uwu_ops"),
            ),
            ("UWU_OPS_JOURNAL_ROOT", root.into_os_string()),
            ("UWU_OPS_DOOR", OsString::from("https://dashboard.example.com")),
            ("CREDENTIALS_DIRECTORY", credentials.clone().into_os_string()),
        ]);
        Host { variables, credentials }
    }

    fn set(mut self, name: &'static str, value: &str) -> Host {
        self.variables.insert(name, OsString::from(value));
        self
    }

    fn unset(mut self, name: &'static str) -> Host {
        self.variables.remove(name);
        self
    }

    fn secret(self, name: &str, bytes: &[u8], mode: u32) -> Host {
        write(&self.credentials.join(name), bytes, mode);
        self
    }

    fn without_secret(self, name: &str) -> Host {
        fs::remove_file(self.credentials.join(name)).unwrap_or_else(|e| panic!("{name}: {e}"));
        self
    }

    fn load(&self) -> Result<Config, &'static str> {
        Config::load(|name| self.variables.get(name).cloned()).map_err(|refused| refused.what)
    }

    /// A host as the one-shot that issues a release should find it: no key for commands, one for releases, and the
    /// stack document of the server it is for.
    fn issuing() -> Host {
        Host::new()
            .unset("UWU_OPS_DOOR")
            .unset("UWU_OPS_NAME")
            .without_secret("command-key")
            .secret("release-key", format!("{SEED_HEX}\n").as_bytes(), 0o400)
            .secret("stack", STACK.as_bytes(), 0o400)
    }

    fn load_release(&self) -> Result<ReleaseConfig, &'static str> {
        ReleaseConfig::load(|name| self.variables.get(name).cloned()).map_err(|refused| refused.what)
    }
}

const STACK: &str = "uwu-stack 1\n";

#[test]
fn issues_with_the_journal_a_release_key_and_a_stack_it_is_handed_and_no_command_key() {
    let config = Host::issuing()
        .load_release()
        .unwrap_or_else(|what| panic!("refused {what}"));
    assert_eq!(config.key.public_base64url(), PUBLIC);
    assert_eq!(config.stack, STACK.as_bytes());
    assert_eq!(config.journal, "host=db.example.com dbname=postgres user=uwu_ops");
    assert!(config.journal_root.is_some() && config.journal_password.is_some());
}

#[test]
fn issues_nothing_without_its_key_its_stack_or_its_way_to_the_journal() {
    for name in ["release-key", "stack", "journal-password"] {
        let host = Host::issuing().without_secret(name);
        assert_eq!(host.load_release().err(), Some(name));
    }
    let host = Host::issuing().unset("UWU_OPS_JOURNAL");
    assert_eq!(host.load_release().err(), Some("UWU_OPS_JOURNAL"));
    let host = Host::issuing().secret("release-key", SEED_HEX.as_bytes(), 0o444);
    assert_eq!(host.load_release().err(), Some("release-key"));
    let host = Host::issuing().secret("release-key", &SEED_HEX.as_bytes()[1..], 0o400);
    assert_eq!(host.load_release().err(), Some("release-key"));
    let host = Host::issuing().secret("stack", &[b's'; 4_097], 0o400);
    assert_eq!(host.load_release().err(), Some("stack"));
}

/// What a unit of `deploy/` says to its service manager, a line each.
fn directives(unit: &str) -> Vec<String> {
    let unit = Path::new(env!("CARGO_MANIFEST_DIR")).join("deploy").join(unit);
    let unit = fs::read_to_string(unit).unwrap_or_else(|e| panic!("{e}"));
    let said = unit.lines().filter(|line| !line.is_empty() && !line.starts_with('#'));
    said.map(str::to_owned).collect()
}

/// Beside the command key, which only the runner is handed: whoever holds one of the two never holds the other.
#[test]
fn its_one_shot_is_handed_the_release_key_and_the_stack_of_the_server_it_is_named_for() {
    let handed: Vec<String> = directives("uwu-release@.service")
        .into_iter()
        .filter(|line| line.starts_with("LoadCredential") || line.starts_with("ExecStart="))
        .collect();
    assert_eq!(
        handed,
        [
            "ExecStart=/usr/local/bin/uwu-ops release %i",
            "LoadCredential=stack:/etc/uwu-ops/stacks/%i",
            "LoadCredentialEncrypted=release-key",
            "LoadCredentialEncrypted=journal-password",
        ]
    );
}

/// The choice to run over a customer's work is a unit of its own, so it is made anew for each release; whatever else a
/// one-shot that holds the release key may do is said once in effect.
#[test]
fn its_one_shot_over_a_customers_work_differs_in_that_word_alone() {
    let (quiet, over) = (
        directives("uwu-release@.service"),
        directives("uwu-release-over-work@.service"),
    );
    let not_in = |other: &[String], line: &String| !other.contains(line) && !line.starts_with("Description=");
    let only_quiet: Vec<&String> = quiet.iter().filter(|line| not_in(&over, line)).collect();
    let only_over: Vec<&String> = over.iter().filter(|line| not_in(&quiet, line)).collect();
    assert_eq!(quiet.len(), over.len());
    assert_eq!(only_quiet, ["ExecStart=/usr/local/bin/uwu-ops release %i"]);
    assert_eq!(only_over, ["ExecStart=/usr/local/bin/uwu-ops release %i over-work"]);
}

#[test]
fn loads_its_settings_from_the_environment_and_its_secrets_from_its_service_manager() {
    let config = Host::new().load().unwrap_or_else(|what| panic!("refused {what}"));
    assert_eq!(config.key.public_base64url(), PUBLIC);
    assert_eq!(config.journal_root.as_deref(), Some(ROOT_PEM.as_bytes()));
    assert!(config.journal_password.is_some());
    assert_eq!(config.journal, "host=db.example.com dbname=postgres user=uwu_ops");
}

#[test]
fn reaches_a_journal_on_this_machine_without_a_root_or_a_password() {
    let config = Host::new()
        .unset("UWU_OPS_JOURNAL_ROOT")
        .without_secret("journal-password")
        .load()
        .unwrap_or_else(|what| panic!("refused {what}"));
    assert!(config.journal_root.is_none() && config.journal_password.is_none());
}

#[test]
fn refuses_a_setting_missing_or_malformed_by_its_name() {
    let long_settings = format!("host=db.example.com user=uwu_ops options={}", "x".repeat(4_060));
    let cases: [(&'static str, Option<&str>); 14] = [
        ("UWU_OPS_NAME", None),
        ("UWU_OPS_NAME", Some("")),
        ("UWU_OPS_NAME", Some("OVH-1")),
        ("UWU_OPS_NAME", Some("ovh 1")),
        ("UWU_OPS_NAME", Some("ovh_1")),
        ("UWU_OPS_NAME", Some("o23456789-123456789-123456789-12345678901")),
        ("UWU_OPS_JOURNAL", None),
        ("UWU_OPS_JOURNAL", Some("")),
        ("UWU_OPS_JOURNAL", Some(long_settings.as_str())),
        ("UWU_OPS_JOURNAL_ROOT", Some("")),
        ("UWU_OPS_DOOR", None),
        ("UWU_OPS_DOOR", Some("http://dashboard.example.com")),
        ("CREDENTIALS_DIRECTORY", None),
        ("CREDENTIALS_DIRECTORY", Some("credentials")),
    ];
    for (name, value) in cases {
        let host = match value {
            Some(value) => Host::new().set(name, value),
            None => Host::new().unset(name),
        };
        assert_eq!(host.load().err(), Some(name), "{name}={value:?}");
    }
}

#[test]
fn takes_a_name_of_forty_lowercase_letters_digits_and_hyphens() {
    let host = Host::new().set("UWU_OPS_NAME", "o23456789-123456789-123456789-1234567890");
    assert!(host.load().is_ok());
}

#[test]
fn takes_journal_settings_of_4096_bytes() {
    let settings = format!("host=db.example.com user=uwu_ops options={}", "x".repeat(4_055));
    assert_eq!(settings.len(), 4_096);
    assert!(Host::new().set("UWU_OPS_JOURNAL", &settings).load().is_ok());
}

#[test]
fn refuses_a_root_it_cannot_read() {
    let host = Host::new().set("UWU_OPS_JOURNAL_ROOT", "/nonexistent/uwu-ops/root.pem");
    assert_eq!(host.load().err(), Some("UWU_OPS_JOURNAL_ROOT"));
}

#[test]
fn reads_a_root_of_64_kib_at_most() {
    let root = folder("large-root").join("root.pem");
    write(&root, &[b'r'; 65_536], 0o644);
    let host = Host::new().set("UWU_OPS_JOURNAL_ROOT", &root.to_string_lossy());
    assert!(host.load().is_ok());
    write(&root, &[b'r'; 65_537], 0o644);
    assert_eq!(host.load().err(), Some("UWU_OPS_JOURNAL_ROOT"));
}

#[test]
fn refuses_a_secret_that_is_not_a_regular_file() {
    let host = Host::new().without_secret("command-key");
    fs::create_dir(host.credentials.join("command-key")).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(host.load().err(), Some("command-key"));
}

#[test]
fn refuses_a_fifo_without_waiting_for_a_writer() {
    let host = Host::new().without_secret("journal-password");
    let fifo = host.credentials.join("journal-password");
    let made = std::process::Command::new("mkfifo")
        .arg(&fifo)
        .status()
        .unwrap_or_else(|e| panic!("mkfifo: {e}"));
    assert!(made.success());
    let (answer, answered) = std::sync::mpsc::channel();
    // opening a FIFO waits for a writer: a load that opened it would never return
    std::thread::spawn(move || answer.send(host.load().err()));
    let refused = answered
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap_or_else(|e| panic!("the load did not return: {e}"));
    assert_eq!(refused, Some("journal-password"));
}

#[test]
fn takes_a_key_of_64_hex_digits_and_at_most_one_line_end() {
    for key in [SEED_HEX.to_owned(), format!("{SEED_HEX}\n"), SEED_HEX.to_uppercase()] {
        let config = Host::new()
            .secret("command-key", key.as_bytes(), 0o400)
            .load()
            .unwrap_or_else(|what| panic!("{key:?}: refused {what}"));
        assert_eq!(config.key.public_base64url(), PUBLIC);
    }
}

#[test]
fn refuses_a_key_in_any_other_form() {
    let keys: [Vec<u8>; 8] = [
        SEED_HEX.as_bytes()[..63].to_vec(),
        format!("{SEED_HEX}0").into_bytes(),
        format!("{SEED_HEX}\r\n").into_bytes(),
        format!("{SEED_HEX}\n\n").into_bytes(),
        format!(" {SEED_HEX}").into_bytes(),
        format!("{}g", &SEED_HEX[..63]).into_bytes(),
        (0..32).collect(),
        Vec::new(),
    ];
    for key in keys {
        let host = Host::new().secret("command-key", &key, 0o400);
        assert_eq!(host.load().err(), Some("command-key"), "{key:?}");
    }
}

#[test]
fn refuses_a_secret_others_may_read_or_anyone_but_its_owner_may_write() {
    for mode in [0o644, 0o604, 0o620, 0o602, 0o666] {
        let host = Host::new().secret("command-key", SEED_HEX.as_bytes(), mode);
        assert_eq!(host.load().err(), Some("command-key"), "{mode:o}");
        let host = Host::new().secret("journal-password", b"written-down", mode);
        assert_eq!(host.load().err(), Some("journal-password"), "{mode:o}");
    }
    // systemd hands a credential over as 0400, with an ACL entry for the service's user that shows as the group's read
    for mode in [0o400, 0o600, 0o440, 0o640] {
        let host = Host::new().secret("command-key", SEED_HEX.as_bytes(), mode).secret(
            "journal-password",
            b"written-down",
            mode,
        );
        assert!(host.load().is_ok(), "{mode:o}");
    }
}

#[test]
fn refuses_a_secret_that_is_missing_or_too_large() {
    let host = Host::new().without_secret("command-key");
    assert_eq!(host.load().err(), Some("command-key"));
    let host = Host::new().secret("journal-password", &[b'p'; 4_097], 0o400);
    assert_eq!(host.load().err(), Some("journal-password"));
}

#[test]
fn asks_a_journal_reached_over_the_network_for_its_password() {
    let host = Host::new().without_secret("journal-password");
    assert_eq!(host.load().err(), Some("journal-password"));
}

#[test]
fn refuses_a_password_the_journal_would_not_take() {
    for password in [&b"\n"[..], b"written\0down"] {
        let host = Host::new().secret("journal-password", password, 0o400);
        assert_eq!(host.load().err(), Some("journal-password"), "{password:?}");
    }
}

/// `deploy/uwu-ops.service` and the settings file beside it, as a host gets them: the credentials the service manager
/// hands over are the secrets the program reads, and the example names every setting it reads, each in a shape it takes.
#[test]
fn its_service_files_hand_it_what_it_reads() {
    let deploy = Path::new(env!("CARGO_MANIFEST_DIR")).join("deploy");
    let unit = fs::read_to_string(deploy.join("uwu-ops.service")).unwrap_or_else(|e| panic!("{e}"));
    let values = |key: &str| -> Vec<String> {
        unit.lines()
            .filter_map(|line| line.strip_prefix(key)?.strip_prefix('='))
            .map(str::to_owned)
            .collect()
    };
    let secrets = HashMap::from([
        ("command-key", format!("{SEED_HEX}\n")),
        ("journal-password", "written-down\n".to_owned()),
    ]);
    let credentials = folder("handed");
    let handed = values("LoadCredentialEncrypted");
    for name in &handed {
        let bytes = secrets
            .get(name.as_str())
            .unwrap_or_else(|| panic!("the program reads no secret named {name}"));
        write(&credentials.join(name), bytes.as_bytes(), 0o400);
    }
    assert_eq!(handed.len(), secrets.len(), "{handed:?}");

    let example = fs::read_to_string(deploy.join("uwu-ops.env.example")).unwrap_or_else(|e| panic!("{e}"));
    let mut settings: HashMap<String, OsString> = example
        .lines()
        .filter(|line| !line.is_empty() && !line.starts_with(['#', ';']))
        .map(|line| {
            let (name, value) = line.split_once('=').unwrap_or_else(|| panic!("{line}"));
            // systemd's own syntax, kept to what this parser reads: no quote, no backslash
            assert!(!value.contains(['"', '\'', '\\']), "{line}");
            (name.trim().to_owned(), OsString::from(value.trim()))
        })
        .collect();
    let named: BTreeSet<String> = settings.keys().cloned().collect();
    // the example names the host's root; this one stands in for it
    let root = folder("root").join("root.pem");
    write(&root, ROOT_PEM.as_bytes(), 0o644);
    settings.insert("UWU_OPS_JOURNAL_ROOT".to_owned(), root.into_os_string());
    settings.insert("CREDENTIALS_DIRECTORY".to_owned(), credentials.into_os_string());
    let asked = RefCell::new(BTreeSet::new());
    let config = Config::load(|name| {
        asked.borrow_mut().insert(name.to_owned());
        settings.get(name).cloned()
    });
    assert!(config.is_ok(), "{config:?}");
    let mut wanted = named;
    wanted.insert("CREDENTIALS_DIRECTORY".to_owned());
    assert_eq!(asked.into_inner(), wanted);

    // a refusal waits for a person; a journal that did not answer, or a line that could not be written, is tried again
    let kept: Vec<String> = values("RestartPreventExitStatus")
        .iter()
        .flat_map(|codes| codes.split_whitespace().map(str::to_owned).collect::<Vec<_>>())
        .collect();
    assert_eq!(kept, ["64", "70", "78", "243"]);
    assert_eq!(values("Restart"), ["on-failure"]);
    assert_eq!(values("ExecStart"), ["/usr/local/bin/uwu-ops run"]);
}

#[test]
fn names_its_holder_by_its_name_its_process_and_its_start() {
    let config = Host::new().load().unwrap_or_else(|what| panic!("refused {what}"));
    assert_eq!(
        config.holder(4_242, At::from_ms(START_MS)),
        Holder("ovh-1-4242-1797825579000".into())
    );
}

/// The door: the fake provider behind it, shared with the test, and the clock comparisons it answers, in order.
struct Door {
    provider: Rc<RefCell<FakeProvider>>,
    skews: VecDeque<Skew>,
    asked: Rc<RefCell<usize>>,
}

impl Provider for Door {
    fn lookup(&mut self, allocation: &AllocationId) -> Result<Lookup, Unreachable> {
        self.provider.borrow_mut().lookup(allocation)
    }

    fn send(&mut self, intent: &Intent) -> Answer {
        self.provider.borrow_mut().send(intent)
    }

    fn outcome(&mut self, reinstall: &Intent) -> Result<Answer, Unreachable> {
        self.provider.borrow_mut().outcome(reinstall)
    }
}

impl DoorClock for Door {
    fn skew(&mut self) -> Skew {
        *self.asked.borrow_mut() += 1;
        self.skews.pop_front().unwrap_or(Skew::Within { ms: 0 })
    }
}

/// Lines written, shared with the test.
#[derive(Clone, Default)]
struct Lines(Rc<RefCell<Vec<u8>>>);

impl Write for Lines {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.borrow_mut().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl Lines {
    fn read(&self) -> Vec<Value> {
        let bytes = self.0.borrow();
        let text = std::str::from_utf8(&bytes).unwrap_or_else(|e| panic!("{e}"));
        assert!(text.is_empty() || text.ends_with('\n'), "{text}");
        text.lines()
            .map(|line| serde_json::from_str(line).unwrap_or_else(|e| panic!("{line}: {e}")))
            .collect()
    }

    fn events(&self) -> Vec<String> {
        self.read()
            .iter()
            .map(|line| line["event"].as_str().unwrap_or_default().to_owned())
            .collect()
    }
}

struct Run {
    clock: ManualClock,
    journal: Rc<RefCell<MemoryJournal>>,
    provider: Rc<RefCell<FakeProvider>>,
    lines: Lines,
    asked: Rc<RefCell<usize>>,
    program: Program<SharedJournal, Door, Lines>,
}

/// The memory journal, shared with the test so it can write desired states while the program runs.
struct SharedJournal(Rc<RefCell<MemoryJournal>>);

impl Journal for SharedJournal {
    fn read(&mut self, allocation: &AllocationId) -> Result<Option<Snapshot<OnJournal>>, JournalFault> {
        self.0.borrow_mut().read(allocation)
    }

    fn reserve(&mut self, intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<Reservation, JournalFault> {
        self.0.borrow_mut().reserve(intent, holder, lease_ms)
    }

    fn settle(&mut self, ticket: Ticket, outcome: Settle) -> Result<bool, JournalFault> {
        self.0.borrow_mut().settle(ticket, outcome)
    }

    fn reclaim(&mut self, intent_id: u64, holder: &Holder, lease_ms: u64) -> Result<Option<Ticket>, JournalFault> {
        self.0.borrow_mut().reclaim(intent_id, holder, lease_ms)
    }
}

impl Desires for SharedJournal {
    fn desires(&mut self, after: Option<&AllocationId>, limit: usize) -> Result<Vec<Desired>, JournalFault> {
        self.0.borrow_mut().desires(after, limit)
    }

    fn waits(&mut self, desired: &Desired, reason: Option<ReviewReason>) -> Result<bool, JournalFault> {
        self.0.borrow_mut().waits(desired, reason)
    }
}

impl Authorities for SharedJournal {
    fn authority(&mut self, allocation: &AllocationId) -> Result<Option<Authority>, JournalFault> {
        self.0.borrow_mut().authority(allocation)
    }

    fn move_authority(
        &mut self,
        allocation: &AllocationId,
        seen: u64,
        event: Event,
    ) -> Result<AuthorityMoved, JournalFault> {
        self.0.borrow_mut().move_authority(allocation, seen, event)
    }
}

impl Rebuilds for SharedJournal {
    fn rebuild(&mut self, allocation: &AllocationId) -> Result<Option<Rebuild>, JournalFault> {
        self.0.borrow_mut().rebuild(allocation)
    }
}

impl Handovers for SharedJournal {
    fn handovers(
        &mut self,
        stages: &[Stage],
        after: Option<&AllocationId>,
        limit: usize,
    ) -> Result<Vec<Handover>, JournalFault> {
        self.0.borrow_mut().handovers(stages, after, limit)
    }
}

impl Run {
    fn new(skews: Vec<Skew>) -> Run {
        let clock = ManualClock::starting_at(START_MS);
        let journal = Rc::new(RefCell::new(MemoryJournal::new(clock.clone())));
        let lines = Lines::default();
        let asked = Rc::new(RefCell::new(0));
        let provider = Rc::new(RefCell::new(FakeProvider::new(
            clock.clone(),
            7,
            Faults::default(),
            180_000,
        )));
        let door = Door {
            provider: Rc::clone(&provider),
            skews: skews.into(),
            asked: Rc::clone(&asked),
        };
        let program = Program::new(
            Holder("ovh-1-4242-1797825579000".into()),
            11,
            SharedJournal(Rc::clone(&journal)),
            door,
            lines.clone(),
        )
        .unwrap_or_else(|e| panic!("{e:?}"));
        Run {
            clock,
            journal,
            provider,
            lines,
            asked,
            program,
        }
    }

    fn want(&self, name: &str, state: DesiredState) -> AllocationId {
        let allocation = AllocationId(name.into());
        let mut journal = self.journal.borrow_mut();
        let generation = journal.adopt(&allocation);
        journal.desire(&allocation, generation, state);
        allocation
    }

    /// One turn, then the wait it asked for.
    fn turn(&mut self) -> u64 {
        let clock = self.clock.clone();
        self.program
            .turn(move || At::<OnController>::from_ms(clock.now_ms()))
            .unwrap_or_else(|e| panic!("turn: {e}"))
    }

    fn orders(&self, allocation: &AllocationId) -> usize {
        self.provider.borrow().orders(allocation)
    }

    fn authority(&self, allocation: &AllocationId) -> Authority {
        let Ok(Some(authority)) = self.journal.borrow_mut().authority(allocation) else {
            panic!("{allocation:?} is not in the journal");
        };
        authority
    }

    fn stage(&self, allocation: &AllocationId) -> Stage {
        self.authority(allocation).stage
    }

    /// The owner's ask, through their own door.
    fn ask(&self, allocation: &AllocationId, event: Event) {
        let seen = self.authority(allocation).revision;
        let moved = self.journal.borrow_mut().person_moves(allocation, seen, event);
        assert!(matches!(moved, AuthorityMoved::Moved(_)), "{event:?}: {moved:?}");
    }

    /// A server adopted under `name`, its handover asked.
    fn asked(&self, name: &str) -> AllocationId {
        let allocation = AllocationId(name.into());
        self.journal.borrow_mut().adopt(&allocation);
        self.ask(&allocation, Event::RequestHandover);
        allocation
    }

    /// A server the provider runs, handed to its customer, whose owner then approved its return.
    fn returning(&self, name: &str) -> AllocationId {
        let server = AllocationId(name.into());
        order(&mut self.provider.borrow_mut(), &server);
        let mut journal = self.journal.borrow_mut();
        journal.adopt(&server);
        approve_return(&mut journal, &server);
        server
    }

    /// The product's report, against the revision it reads.
    fn report(&self, allocation: &AllocationId, fact: Fact) {
        let seen = self.authority(allocation).revision;
        let written = self.journal.borrow_mut().report(allocation, seen, fact);
        assert_eq!(written, ReportWritten::Written, "{fact:?}");
    }

    /// The handover lines written, each as the move it asked, the journal's answer and where it moved the server.
    fn handovers_asked(&self) -> Vec<[Value; 3]> {
        self.lines
            .read()
            .iter()
            .filter(|line| line["event"] == "handover")
            .map(|line| [line["move"].clone(), line["answer"].clone(), line["to"].clone()])
            .collect()
    }
}

#[test]
fn holds_every_command_while_its_clock_and_the_doors_are_more_than_thirty_seconds_apart() {
    for skew in [Skew::Beyond { ms: 45_000 }, Skew::Unread] {
        let mut run = Run::new(vec![skew]);
        let allocation = run.want("server-1", DesiredState::Running);

        let wait = run.turn();

        assert_eq!(wait, 60_000, "{skew:?}");
        assert_eq!(run.orders(&allocation), 0, "{skew:?}");
        assert_eq!(run.lines.events(), ["clock"], "{skew:?}");
    }
}

#[test]
fn steps_once_the_clocks_agree() {
    let mut run = Run::new(vec![Skew::Beyond { ms: 45_000 }, Skew::Within { ms: 500 }]);
    let allocation = run.want("server-1", DesiredState::Running);

    let wait = run.turn();
    run.clock.advance(wait);
    run.turn();

    assert_eq!(run.orders(&allocation), 1);
    assert_eq!(run.lines.events(), ["clock", "clock", "step", "tick"]);
}

#[test]
fn compares_the_clocks_again_an_hour_after_they_last_agreed() {
    let mut run = Run::new(Vec::new());
    run.want("server-1", DesiredState::Running);
    run.turn();
    assert_eq!(*run.asked.borrow(), 1);
    while run.clock.now_ms() < START_MS + 3_600_000 {
        let wait = run.turn();
        assert_eq!(*run.asked.borrow(), 1, "at {}", run.clock.now_ms() - START_MS);
        run.clock.advance(wait);
    }
    run.turn();
    assert_eq!(*run.asked.borrow(), 2);
}

#[test]
fn waits_until_the_next_tick_and_never_past_the_next_clock_check() {
    let mut run = Run::new(Vec::new());
    // nothing to do: the runner asks to read the list again within its minute
    assert_eq!(run.turn(), 60_000);
    run.clock.advance(3_600_000 - 10_000);
    // the clocks were compared at the start: the next comparison is due in ten seconds, before the next tick
    assert_eq!(run.turn(), 10_000);
    run.clock.advance(9_500);
    // and a turn waits a second at least, so that nothing spins
    assert_eq!(run.turn(), 1_000);
}

#[test]
fn writes_each_step_as_one_json_line_naming_its_allocation_and_intent() {
    let mut run = Run::new(Vec::new());
    let allocation = run.want("8f9c3a52-1f7e-4c5b-9a0d-0b6c2e4d7a11", DesiredState::Running);

    run.turn();

    let lines = run.lines.read();
    let step = lines
        .iter()
        .find(|line| line["event"] == "step")
        .unwrap_or_else(|| panic!("no step in {lines:?}"));
    assert_eq!(step["allocation"], allocation.0.as_str());
    assert_eq!(step["generation"], 1);
    assert_eq!(step["desired"], "running");
    assert_eq!(step["step"], "sent");
    assert_eq!(step["kind"], "create");
    assert_eq!(step["attempt"], 1);
    assert_eq!(step["answer"], "accepted");
    assert_eq!(step["written"], "yes");
    assert!(step["reference"].is_string(), "{step}");
    assert_eq!(step["tick"], 1);
    assert_eq!(step["at"], START_MS);
    let tick = lines.last().unwrap_or_else(|| panic!("no lines"));
    assert_eq!(tick["event"], "tick");
    assert_eq!(
        (tick["tick"].clone(), tick["steps"].clone(), tick["listed"].clone()),
        (1.into(), 1.into(), 1.into())
    );
    assert_eq!(tick["stop"], Value::Null);
}

#[test]
fn hands_a_server_on_once_the_product_reports_and_writes_the_move_it_asked() {
    let mut run = Run::new(Vec::new());
    let server = run.asked("8f9c3a52-1f7e-4c5b-9a0d-0b6c2e4d7a11");
    run.report(&server, Fact::IntakeFrozen);

    run.turn();

    assert_eq!(run.stage(&server), Stage::Draining);
    assert_eq!(run.lines.events(), ["clock", "tick", "handover", "handovers"]);
    let lines = run.lines.read();
    let said =
        |line: &Value, fields: &[&str]| -> Vec<Value> { fields.iter().map(|field| line[*field].clone()).collect() };
    assert_eq!(
        said(
            &lines[2],
            &[
                "allocation",
                "stage",
                "generation",
                "revision",
                "step",
                "move",
                "answer"
            ]
        ),
        [
            Value::from(server.0.as_str()),
            "handover_requested".into(),
            1.into(),
            1.into(),
            "asked".into(),
            "intake_frozen".into(),
            "moved".into()
        ]
    );
    assert_eq!(
        said(&lines[2], &["to", "to_generation", "to_revision", "at"]),
        [Value::from("draining"), 2.into(), 2.into(), START_MS.into()]
    );
    assert_eq!(
        said(&lines[3], &["listed", "steps", "asked", "moved", "cut", "stop"]),
        [Value::from(1), 1.into(), 1.into(), 1.into(), false.into(), Value::Null]
    );
}

/// A move is the journal's alone and sends the door nothing, so it is not held while the clocks disagree.
#[test]
fn conducts_a_handover_while_the_clocks_disagree() {
    let mut run = Run::new(vec![Skew::Beyond { ms: 45_000 }]);
    let wanted = run.want("server-1", DesiredState::Running);
    let server = run.asked("server-2");
    run.report(&server, Fact::IntakeFrozen);

    let wait = run.turn();

    assert_eq!(wait, 60_000);
    assert_eq!(run.orders(&wanted), 0);
    assert_eq!(run.stage(&server), Stage::Draining);
    assert_eq!(run.lines.events(), ["clock", "handover", "handovers"]);
}

/// A server whose owner approved its return is reinstalled in one round and moved on in the next, then checked as its
/// new host shows itself, and each step is a line that names the server and the command or the move.
#[test]
fn reinstalls_a_server_whose_return_was_approved_and_moves_it_on() {
    let mut run = Run::new(Vec::new());
    let server = run.returning("server-1");

    run.turn();
    assert_eq!(run.provider.borrow().reinstalls(&server), [Generation(3)]);
    run.clock.advance(MINUTE_MS);
    run.turn();

    assert_eq!(run.stage(&server), Stage::Rebuilding);
    assert_eq!(run.provider.borrow().reinstalls(&server), [Generation(3)]);
    for (told, stage) in [
        (HostSeen::Heard, Stage::Verifying),
        (HostSeen::LetIn, Stage::ReadyPaused),
    ] {
        // the provider needs three minutes to say that it runs
        run.clock.advance(3 * MINUTE_MS);
        assert_eq!(run.journal.borrow_mut().host_asks(&server), Some(told));
        run.turn();
        assert_eq!(run.stage(&server), stage);
    }
    let steps: Vec<_> = run
        .lines
        .read()
        .iter()
        .filter(|line| line["event"] == "restore")
        .map(|line| ["allocation", "generation", "step", "answer", "intent", "to"].map(|field| line[field].clone()))
        .collect();
    let named = |step: &str, answer: &str, intent: Value, to: Value| {
        ["server-1".into(), 3.into(), step.into(), answer.into(), intent, to]
    };
    assert_eq!(
        steps,
        [
            named("sent", "accepted", "server-1:3:reinstall".into(), Value::Null),
            named("asked", "moved", Value::Null, "rebuilding".into()),
            named("asked", "moved", Value::Null, "verifying".into()),
            named("asked", "moved", Value::Null, "ready_paused".into()),
        ]
    );
    let rounds = run.lines.events().iter().filter(|event| *event == "restores").count();
    assert_eq!(rounds, 4);
}

/// A reinstall is a command like any other: the door would turn it away while the clocks disagree, and each time would
/// spend one of its attempts.
#[test]
fn reinstalls_nothing_while_the_clocks_disagree() {
    let mut run = Run::new(vec![Skew::Beyond { ms: 45_000 }]);
    let server = run.returning("server-1");

    let wait = run.turn();

    assert_eq!(run.provider.borrow().reinstalls(&server), []);
    assert_eq!(run.stage(&server), Stage::RestoreApproved);
    assert_eq!(run.lines.events(), ["clock"]);
    run.clock.advance(wait);
    run.turn();
    assert_eq!(run.provider.borrow().reinstalls(&server), [Generation(3)]);
}

/// A server that waits on the product writes no line of its own; a round that read nothing writes none at all.
#[test]
fn reads_the_handovers_once_a_minute() {
    let mut run = Run::new(Vec::new());
    let server = run.asked("server-1");
    run.turn();
    run.report(&server, Fact::IntakeFrozen);
    run.clock.advance(1_000);

    let wait = run.turn();

    assert_eq!(wait, 59_000);
    assert_eq!(run.stage(&server), Stage::HandoverRequested);
    assert_eq!(run.lines.events(), ["clock", "tick", "handovers", "tick"]);
    run.clock.advance(wait);
    run.turn();
    assert_eq!(run.stage(&server), Stage::Draining);
}

/// A seal waits while a command reserved for the server may still reach its provider: the journal answers `unsettled`,
/// the runner settles the command by a lookup, and a later round seals the server. The command is never sent again.
#[test]
fn seals_a_server_once_the_runner_has_settled_its_command_by_a_lookup() {
    let mut run = Run::new(Vec::new());
    let server = run.want("server-1", DesiredState::Running);
    run.provider.borrow_mut().set_faults(Faults {
        lost_after: 1_000,
        ..Faults::default()
    });
    run.turn();
    assert_eq!(run.orders(&server), 1);

    run.ask(&server, Event::RequestHandover);
    run.report(&server, Fact::IntakeFrozen);
    run.provider.borrow_mut().set_faults(Faults {
        unreachable: 1_000,
        ..Faults::default()
    });
    run.clock.advance(60_000);
    run.turn();
    assert_eq!(run.stage(&server), Stage::Draining);
    run.report(
        &server,
        Fact::Drained {
            unknown_effects: 0,
            export: Export::Verified,
        },
    );
    run.clock.advance(60_000);
    run.turn();
    assert_eq!(run.stage(&server), Stage::Draining);

    run.provider.borrow_mut().set_faults(Faults::default());
    while run.stage(&server) != Stage::Sealed {
        assert!(
            run.clock.now_ms() < START_MS + 1_800_000,
            "still {:?}",
            run.stage(&server)
        );
        let wait = run.turn();
        run.clock.advance(wait);
    }

    let asked = run.handovers_asked();
    let unsettled: [Value; 3] = ["drained".into(), "unsettled".into(), Value::Null];
    assert_eq!(
        asked.first(),
        Some(&["intake_frozen".into(), "moved".into(), "draining".into()])
    );
    assert_eq!(asked.last(), Some(&["drained".into(), "moved".into(), "sealed".into()]));
    assert!(
        asked.len() >= 3 && asked[1..asked.len() - 1].iter().all(|line| *line == unsettled),
        "{asked:?}"
    );
    assert_eq!(run.orders(&server), 1);
}

#[test]
fn says_how_far_apart_the_clocks_were() {
    let mut run = Run::new(vec![Skew::Beyond { ms: -45_000 }]);
    run.turn();
    let lines = run.lines.read();
    assert_eq!(lines[0]["verdict"], "beyond");
    assert_eq!(lines[0]["skew_ms"], -45_000);
}

/// A sink that takes nothing, as a closed pipe to the service manager's journal.
struct Closed;

impl Write for Closed {
    fn write(&mut self, _: &[u8]) -> io::Result<usize> {
        Err(io::Error::from(io::ErrorKind::BrokenPipe))
    }

    fn flush(&mut self) -> io::Result<()> {
        Err(io::Error::from(io::ErrorKind::BrokenPipe))
    }
}

#[test]
fn ends_a_turn_when_its_line_cannot_be_written() {
    let clock = ManualClock::starting_at(START_MS);
    let door = Door {
        provider: Rc::new(RefCell::new(FakeProvider::new(
            clock.clone(),
            7,
            Faults::default(),
            180_000,
        ))),
        skews: VecDeque::new(),
        asked: Rc::new(RefCell::new(0)),
    };
    let journal = SharedJournal(Rc::new(RefCell::new(MemoryJournal::new(clock.clone()))));
    let mut program =
        Program::new(Holder("ovh-1".into()), 11, journal, door, Closed).unwrap_or_else(|e| panic!("{e:?}"));
    let answer = program.turn(move || At::<OnController>::from_ms(clock.now_ms()));
    assert_eq!(answer.map_err(|e| e.kind()), Err(io::ErrorKind::BrokenPipe));
}

#[test]
fn writes_that_its_journal_did_not_answer_and_why() {
    let lines = Lines::default();
    let mut log = Log::new(lines.clone());
    let ended = DatabaseCode::new("57P01").unwrap_or_else(|| panic!("a database's code"));
    for why in [Unanswered::Tls, Unanswered::Database(ended)] {
        log.unavailable(At::from_ms(START_MS), "journal", why)
            .unwrap_or_else(|e| panic!("{e}"));
    }
    let lines = lines.read();
    assert_eq!(lines[0]["event"], "unavailable");
    assert_eq!(lines[0]["at"], START_MS);
    let said = |line: &Value| (line["what"].clone(), line["why"].clone(), line["sqlstate"].clone());
    assert_eq!(said(&lines[0]), ("journal".into(), "tls".into(), Value::Null));
    assert_eq!(said(&lines[1]), ("journal".into(), "database".into(), "57P01".into()));
}

/// A sink that takes every line but a step's, as a journal that fills up in the middle of a tick.
struct NoSteps(Lines);

impl Write for NoSteps {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if String::from_utf8_lossy(bytes).contains(r#""event":"step""#) {
            return Err(io::Error::from(io::ErrorKind::StorageFull));
        }
        self.0.write(bytes)
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

#[test]
fn takes_no_further_step_once_a_steps_line_cannot_be_written() {
    let clock = ManualClock::starting_at(START_MS);
    let journal = Rc::new(RefCell::new(MemoryJournal::new(clock.clone())));
    let provider = Rc::new(RefCell::new(FakeProvider::new(
        clock.clone(),
        7,
        Faults::default(),
        180_000,
    )));
    let wanted: Vec<AllocationId> = ["server-1", "server-2"]
        .into_iter()
        .map(|name| {
            let allocation = AllocationId(name.into());
            let generation = journal.borrow_mut().adopt(&allocation);
            journal
                .borrow_mut()
                .desire(&allocation, generation, DesiredState::Running);
            allocation
        })
        .collect();
    let door = Door {
        provider: Rc::clone(&provider),
        skews: VecDeque::new(),
        asked: Rc::new(RefCell::new(0)),
    };
    let lines = Lines::default();
    let mut program = Program::new(
        Holder("ovh-1".into()),
        11,
        SharedJournal(Rc::clone(&journal)),
        door,
        NoSteps(lines.clone()),
    )
    .unwrap_or_else(|e| panic!("{e:?}"));

    let answer = program.turn(move || At::<OnController>::from_ms(clock.now_ms()));

    assert_eq!(answer.map_err(|e| e.kind()), Err(io::ErrorKind::StorageFull));
    let ordered: Vec<usize> = wanted
        .iter()
        .map(|allocation| provider.borrow().orders(allocation))
        .collect();
    assert_eq!(ordered, [1, 0]);
    assert_eq!(lines.events(), ["clock"]);
}

#[test]
fn writes_its_start_and_a_refusal_with_no_value_from_its_settings() {
    let lines = Lines::default();
    let mut log = Log::new(lines.clone());
    log.started(At::from_ms(START_MS), &Holder("ovh-1-4242-1797825579000".into()))
        .and_then(|()| log.refused(At::from_ms(START_MS), "UWU_OPS_DOOR", "an https origin"))
        .unwrap_or_else(|e| panic!("{e}"));
    let lines = lines.read();
    assert_eq!(lines[0]["event"], "started");
    assert_eq!(lines[0]["holder"], "ovh-1-4242-1797825579000");
    assert_eq!(lines[0]["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(lines[1]["event"], "refused");
    assert_eq!(
        (lines[1]["what"].clone(), lines[1]["why"].clone()),
        ("UWU_OPS_DOOR".into(), "an https origin".into())
    );
}

/// The server the provider runs for an allocation, ordered before the program started.
fn order(provider: &mut FakeProvider, server: &AllocationId) {
    let order = Intent {
        allocation: server.clone(),
        generation: Generation(1),
        kind: CommandKind::Create,
        attempt: 1,
    };
    assert!(matches!(provider.send(&order), Answer::Accepted(_)), "{server:?}");
}

/// What the door takes from one address in a minute, the number its own suite reads too (`contract/hosting/limits.json`).
fn door_takes_a_minute() -> usize {
    let limits: Value = serde_json::from_str(include_str!("contract/hosting/limits.json"))
        .unwrap_or_else(|e| panic!("limits.json: {e}"));
    limits["requestsPerMinute"]
        .as_u64()
        .and_then(|takes| usize::try_from(takes).ok())
        .unwrap_or_else(|| panic!("limits.json names no requestsPerMinute: {limits}"))
}

const MINUTE_MS: u64 = 60_000;

/// The provider's faults, as the runner's own chaos runs them (`tests/runner.rs`).
const CHAOS: Faults = Faults {
    lost_before: 40,
    silent: 100,
    lost_after: 40,
    turned_down: 80,
    refused: 80,
    unreachable: 50,
    slow: 20,
    slow_ms: 200_000,
    late: 150,
    late_ms: 600_000,
};

/// The door's count for one address as its isolate keeps it (`withinLimits`): a window opens with a knock and closes a
/// minute later, and a knock past what the door takes in it is turned away. Every knock is heard, taken or not.
struct Turnstile {
    clock: ManualClock,
    takes: usize,
    heard: Vec<u64>,
    window_ends_ms: u64,
    in_window: usize,
    turned_away: usize,
    orders_turned_away: usize,
}

impl Turnstile {
    fn new(clock: ManualClock) -> Turnstile {
        Turnstile {
            clock,
            takes: door_takes_a_minute(),
            heard: Vec::new(),
            window_ends_ms: 0,
            in_window: 0,
            turned_away: 0,
            orders_turned_away: 0,
        }
    }

    fn admits(&mut self) -> bool {
        let now = self.clock.now_ms();
        self.heard.push(now);
        if now >= self.window_ends_ms {
            self.window_ends_ms = now + MINUTE_MS;
            self.in_window = 0;
        }
        self.in_window += 1;
        let taken = self.in_window <= self.takes;
        self.turned_away += usize::from(!taken);
        taken
    }

    /// The most knocks heard in any sixty seconds.
    fn busiest_minute(&self) -> usize {
        let mut first = 0;
        let mut busiest = 0;
        for (last, at) in self.heard.iter().enumerate() {
            while at - self.heard[first] >= MINUTE_MS {
                first += 1;
            }
            busiest = busiest.max(last + 1 - first);
        }
        busiest
    }
}

/// The door behind its count: a knock it turns away is a lookup unanswered or an order turned down, as
/// `CommandProvider` reads its 429 (`tests/command.rs`).
struct CountedDoor {
    provider: Rc<RefCell<FakeProvider>>,
    count: Rc<RefCell<Turnstile>>,
}

impl Provider for CountedDoor {
    fn lookup(&mut self, allocation: &AllocationId) -> Result<Lookup, Unreachable> {
        if !self.count.borrow_mut().admits() {
            return Err(Unreachable);
        }
        self.provider.borrow_mut().lookup(allocation)
    }

    fn send(&mut self, intent: &Intent) -> Answer {
        {
            let mut count = self.count.borrow_mut();
            if !count.admits() {
                count.orders_turned_away += 1;
                return Answer::TurnedDown("http-429".into());
            }
        }
        self.provider.borrow_mut().send(intent)
    }

    fn outcome(&mut self, reinstall: &Intent) -> Result<Answer, Unreachable> {
        if !self.count.borrow_mut().admits() {
            return Err(Unreachable);
        }
        self.provider.borrow_mut().outcome(reinstall)
    }
}

impl DoorClock for CountedDoor {
    fn skew(&mut self) -> Skew {
        Skew::Within { ms: 0 }
    }
}

/// Programs that knock from one address, over one journal and one provider, each turning once the wait its last turn
/// asked for is over, the earliest first.
struct OneAddress {
    clock: ManualClock,
    provider: Rc<RefCell<FakeProvider>>,
    count: Rc<RefCell<Turnstile>>,
    lines: Lines,
    programs: Vec<(Program<SharedJournal, CountedDoor, Lines>, u64)>,
    wanted: Vec<AllocationId>,
    journal: Rc<RefCell<MemoryJournal>>,
}

impl OneAddress {
    /// `allocations` new ones, each wanted running, and `programs` programs to bring them there.
    fn new(allocations: usize, programs: u64, faults: Faults, seed: u64) -> OneAddress {
        let clock = ManualClock::starting_at(START_MS);
        let journal = Rc::new(RefCell::new(MemoryJournal::new(clock.clone())));
        let provider = Rc::new(RefCell::new(FakeProvider::new(clock.clone(), seed, faults, 180_000)));
        let count = Rc::new(RefCell::new(Turnstile::new(clock.clone())));
        let wanted = (0..allocations)
            .map(|n| {
                let allocation = AllocationId(format!("server-{n:04}"));
                let mut journal = journal.borrow_mut();
                let generation = journal.adopt(&allocation);
                journal.desire(&allocation, generation, DesiredState::Running);
                allocation
            })
            .collect();
        let lines = Lines::default();
        let programs = (0..programs)
            .map(|n| {
                let door = CountedDoor {
                    provider: Rc::clone(&provider),
                    count: Rc::clone(&count),
                };
                let store = SharedJournal(Rc::clone(&journal));
                let program = Program::new(Holder(format!("ovh-{n}")), seed ^ (n + 1), store, door, lines.clone())
                    .unwrap_or_else(|e| panic!("{e:?}"));
                (program, START_MS)
            })
            .collect();
        OneAddress {
            clock,
            provider,
            count,
            lines,
            programs,
            wanted,
            journal,
        }
    }

    /// `count` servers the provider runs, each one's return approved.
    fn returning(&mut self, count: usize) -> Vec<AllocationId> {
        let mut provider = self.provider.borrow_mut();
        let mut journal = self.journal.borrow_mut();
        (0..count)
            .map(|n| {
                let server = AllocationId(format!("back-{n:03}"));
                order(&mut provider, &server);
                journal.adopt(&server);
                approve_return(&mut journal, &server);
                server
            })
            .collect()
    }

    /// Every turn due before `end`.
    fn run_until(&mut self, end: u64) {
        while let Some((program, wake)) = self.programs.iter_mut().min_by_key(|(_, wake)| *wake) {
            if *wake >= end {
                break;
            }
            self.clock.advance(wake.saturating_sub(self.clock.now_ms()));
            let clock = self.clock.clone();
            let wait = program
                .turn(move || At::<OnController>::from_ms(clock.now_ms()))
                .unwrap_or_else(|e| panic!("turn: {e}"));
            *wake = self.clock.now_ms() + wait;
        }
        self.clock.advance(end.saturating_sub(self.clock.now_ms()));
    }

    /// Whether every allocation has its one server, ordered once.
    fn all_where_they_should_be(&self) -> bool {
        let provider = self.provider.borrow();
        self.wanted.iter().all(|allocation| {
            (
                provider.live(allocation),
                provider.unending(allocation),
                provider.orders(allocation),
            ) == (1, 1, 1)
        })
    }
}

/// One program never sends the door more in a minute than it takes from one address (`W-232`): held to its pace by a
/// backlog and by servers on their way back, through the provider's faults, an outage and the recheck after it. Here a step's lookup and order are heard
/// as it begins, since this clock moves between steps only; on a host they come a moment later, so the step under way
/// as a minute begins can add both to it.
#[test]
fn sends_the_door_no_more_in_any_minute_than_it_takes_from_one_address() {
    for (faults, seed) in [(Faults::default(), 0), (CHAOS, 0), (CHAOS, 1), (CHAOS, 2)] {
        let mut address = OneAddress::new(300, 1, Faults::default(), seed);
        let back = address.returning(60);
        address.provider.borrow_mut().set_faults(faults);
        address.run_until(START_MS + 20 * MINUTE_MS);
        let outage = Faults {
            unreachable: 1_000,
            ..Faults::default()
        };
        address.provider.borrow_mut().set_faults(outage);
        address.run_until(START_MS + 50 * MINUTE_MS);
        address.provider.borrow_mut().set_faults(faults);
        address.run_until(START_MS + 80 * MINUTE_MS);

        let count = address.count.borrow();
        let busiest = count.busiest_minute();
        // on a host the step under way adds two, and a round whose steps were slow leaves four of its own in the minute
        assert!(busiest + 6 <= count.takes, "seed {seed}: {busiest} in a minute");
        let lines = address.lines.read();
        for event in ["tick", "restores"] {
            assert!(
                lines
                    .iter()
                    .any(|line| line["event"] == event && line["stop"] == "paced"),
                "seed {seed}: no {event} waited for the pace, so nothing held the program to it"
            );
        }
        let provider = address.provider.borrow();
        for server in back {
            assert!(provider.reinstalls(&server).len() <= 1, "seed {seed}: {server:?}");
        }
    }
}

/// Two programs on one address send more than the door takes. It turns some knocks away, a lookup as a fault and an
/// order as refused, and every allocation still gets its one server, ordered once, with nothing left for a person.
#[test]
fn two_programs_on_one_address_are_slowed_by_the_door_and_still_bring_every_allocation_where_it_should_be() {
    let mut address = OneAddress::new(300, 2, Faults::default(), 0);
    let mut minutes = 0;
    while !address.all_where_they_should_be() {
        minutes += 1;
        assert!(minutes <= 180, "not all where they should be after three hours");
        address.run_until(START_MS + minutes * MINUTE_MS);
    }
    let count = address.count.borrow();
    assert!(count.orders_turned_away > 0, "the door turned no order away");
    let reviewed = address
        .lines
        .read()
        .into_iter()
        .filter(|line| line["decision"] == "review")
        .count();
    assert_eq!(reviewed, 0);
}
