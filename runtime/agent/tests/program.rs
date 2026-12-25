//! The agent's program turn by turn (ADR-206): what it asks and when, what ends it, and the line it writes for each
//! thing it learns; what it reads at its start, and the service file that hands it that.

mod common;

use std::cell::RefCell;
use std::collections::{BTreeSet, HashMap, VecDeque};
use std::ffi::OsString;
use std::fs;
use std::io::{self, Write};
use std::os::unix::ffi::OsStringExt;
use std::os::unix::fs::{symlink, PermissionsExt};
use std::path::Path;
use std::rc::Rc;
use std::time::Duration;

use common::machine::{Disk, Machine};
use serde_json::{json, Value};
use uwu_agent::{Answer, Ask, Generation, Prepared, Product, Program, Start, Turn, Unheard, Unready};

const SERVER: &str = "6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13";
const NOW: u64 = 1_766_300_000_000;
/// `RestartSec=` in `deploy/uwu-agent.service`.
const RESTART_AFTER: u64 = 30_000;

fn token() -> String {
    "a1".repeat(32)
}

fn prepared_file(door: &str) -> String {
    json!({"v": 1, "server": SERVER, "token": token(), "door": door}).to_string()
}

fn prepared() -> Prepared {
    Prepared::read(prepared_file("https://dashboard.example.test").as_bytes()).unwrap_or_else(|_| panic!("not read"))
}

/// A product that answers as it is told, then as it did last, and keeps what it was asked.
#[derive(Clone)]
struct Scripted {
    answers: Rc<RefCell<VecDeque<Result<Answer, Unheard>>>>,
    asked: Rc<RefCell<Vec<&'static str>>>,
}

impl Product for Scripted {
    fn ask(&mut self, ask: Ask<'_>) -> Result<Answer, Unheard> {
        self.asked.borrow_mut().push(match ask {
            Ask::Enroll { server, .. } => {
                assert_eq!(server.as_str(), SERVER);
                "enroll"
            }
            Ask::Standing => "standing",
            Ask::Newest => "newest",
            Ask::Report { .. } => "report",
        });
        let mut answers = self.answers.borrow_mut();
        let answer = answers.pop_front().unwrap_or_else(|| panic!("asked more than told"));
        if answers.is_empty() {
            answers.push_back(answer.clone());
        }
        answer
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

/// A program run on a clock that only its own waits move.
struct Run {
    now: u64,
    product: Scripted,
    lines: Lines,
    program: Program<Scripted, Machine, Lines>,
    _disk: Disk,
}

impl Run {
    fn new(answers: impl IntoIterator<Item = Result<Answer, Unheard>>) -> Self {
        let product = Scripted {
            answers: Rc::new(RefCell::new(answers.into_iter().collect())),
            asked: Rc::default(),
        };
        let lines = Lines::default();
        let disk = Disk::new();
        Run {
            now: NOW,
            program: Program::new(prepared(), product.clone(), disk.open(), Machine::new(), lines.clone()),
            product,
            lines,
            _disk: disk,
        }
    }

    fn turn(&mut self) -> Turn {
        let now = self.now;
        let turn = self.program.turn(|| now).unwrap_or_else(|error| panic!("{error}"));
        if let Turn::Again { wait_ms } = turn {
            self.now += wait_ms;
        }
        turn
    }

    /// The waits of as many turns, none of which may end the program.
    fn waits(&mut self, turns: usize) -> Vec<u64> {
        (0..turns)
            .map(|_| match self.turn() {
                Turn::Again { wait_ms } => wait_ms,
                Turn::TurnedAway => panic!("turned away"),
            })
            .collect()
    }

    fn asked(&self) -> Vec<&'static str> {
        self.product.asked.borrow().clone()
    }

    fn said(&self) -> Vec<Value> {
        let bytes = self.lines.0.borrow();
        let text = std::str::from_utf8(&bytes).unwrap_or_else(|error| panic!("{error}"));
        assert!(text.is_empty() || text.ends_with('\n'), "{text}");
        text.lines()
            .map(|line| serde_json::from_str(line).unwrap_or_else(|error| panic!("{line}: {error}")))
            .collect()
    }
}

const HELD: Result<Answer, Unheard> = Ok(Answer::Held(Generation(3)));

#[test]
fn a_host_brings_its_token_once_and_then_asks_where_it_stands() {
    let mut run = Run::new([HELD]);

    run.waits(3);

    assert_eq!(run.asked(), ["enroll", "standing", "standing"]);
    // said once, not at every ask
    assert_eq!(
        run.said(),
        [
            json!({"event": "held", "at": NOW, "generation": 3}),
            json!({"event": "no_signer", "at": NOW}),
        ]
    );
}

#[test]
fn a_host_the_product_is_not_ready_for_brings_its_token_again() {
    let mut run = Run::new([Ok(Answer::Later), Ok(Answer::Later), HELD]);

    run.waits(4);

    assert_eq!(run.asked(), ["enroll", "enroll", "enroll", "standing"]);
    let said: Vec<Value> = run.said().iter().map(|line| line["event"].clone()).collect();
    assert_eq!(said, ["later", "later", "held", "no_signer"]);
}

#[test]
fn a_host_turned_away_asks_nothing_more_whether_it_was_ever_in_or_not() {
    let mut never_in = Run::new([Ok(Answer::Refused)]);
    assert_eq!(never_in.turn(), Turn::TurnedAway);
    assert_eq!(never_in.said(), [json!({"event": "turned_away", "at": NOW})]);

    let mut put_out = Run::new([HELD, Ok(Answer::Refused)]);
    put_out.waits(1);
    assert_eq!(put_out.turn(), Turn::TurnedAway);
    assert_eq!(put_out.asked(), ["enroll", "standing"]);
}

/// An answer that never came is no refusal and no way in: the host goes on asking what it asked, and says why it heard
/// nothing, and that it heard again.
#[test]
fn a_host_that_hears_nothing_asks_again_and_says_why() {
    let mut run = Run::new([
        Err(Unheard::Unsent),
        Err(Unheard::Status(503)),
        HELD,
        Err(Unheard::Unread),
        Err(Unheard::Silent),
        HELD,
        HELD,
    ]);

    run.waits(7);

    assert_eq!(
        run.asked(),
        ["enroll", "enroll", "enroll", "standing", "standing", "standing", "standing"]
    );
    let said: Vec<Value> = run
        .said()
        .into_iter()
        .map(|mut line| {
            line.as_object_mut().map(|line| line.remove("at"));
            line
        })
        .collect();
    assert_eq!(
        said,
        [
            json!({"event": "unheard", "why": "unsent"}),
            json!({"event": "unheard", "why": "status", "status": 503}),
            json!({"event": "held", "generation": 3}),
            json!({"event": "no_signer"}),
            json!({"event": "unheard", "why": "unread"}),
            json!({"event": "unheard", "why": "silent"}),
            json!({"event": "held", "generation": 3}),
        ]
    );
}

/// Five seconds doubling to five minutes, each drawn from its upper half so that hosts turned back together do not come
/// back together.
#[test]
fn waits_longer_after_each_ask_that_settled_nothing_and_five_minutes_at_most() {
    for unsettled in [Ok(Answer::Later), Err(Unheard::Silent)] {
        let mut run = Run::new([unsettled.clone()]);
        let waits = run.waits(100);
        for (wait, longest) in waits.iter().zip([5_000, 10_000, 20_000, 40_000, 80_000, 160_000]) {
            assert!((longest / 2..=longest).contains(wait), "{wait} is not within {longest}");
        }
        assert!(waits[6..].iter().all(|wait| (150_000..=300_000).contains(wait)));
    }
}

#[test]
fn a_host_that_is_in_asks_every_few_minutes_and_starts_its_waits_over_once_it_was_heard() {
    let mut run = Run::new([
        HELD,
        HELD,
        Err(Unheard::Silent),
        Err(Unheard::Silent),
        HELD,
        Err(Unheard::Silent),
    ]);

    let waits = run.waits(6);

    let steady = 150_000..=300_000;
    let within = |wait: u64, longest: u64| (longest / 2..=longest).contains(&wait);
    assert!(steady.contains(&waits[0]) && steady.contains(&waits[1]), "{waits:?}");
    assert!(within(waits[2], 5_000) && within(waits[3], 10_000), "{waits:?}");
    assert!(steady.contains(&waits[4]) && within(waits[5], 5_000), "{waits:?}");
}

#[test]
fn hosts_turned_back_together_do_not_all_wait_the_same() {
    let waits: BTreeSet<u64> = (0..1_000)
        .map(|host| {
            let mut run = Run::new([HELD]);
            run.now = NOW + host;
            run.waits(1)[0]
        })
        .collect();
    assert!(waits.len() > 900, "{} waits among 1,000 hosts", waits.len());
}

/// What the door takes from one address in a minute, the number its own suite reads too.
fn door_limit() -> usize {
    let limits: Value = serde_json::from_str(include_str!("contract/enrollment/limits.json"))
        .unwrap_or_else(|error| panic!("limits.json: {error}"));
    limits["requestsPerMinute"]
        .as_u64()
        .and_then(|limit| usize::try_from(limit).ok())
        .unwrap_or_else(|| panic!("limits.json names no requestsPerMinute: {limits}"))
}

/// The service manager starts a program that failed again after 30 seconds, so the busiest minute holds the first half
/// minutes of two runs and the first ask of a third. Even then the door hears half of what it takes from one address,
/// or less.
#[test]
fn a_host_never_asks_more_than_half_of_what_the_door_takes_whatever_it_hears() {
    for answer in [Ok(Answer::Later), Err(Unheard::Status(429)), Err(Unheard::Unsent), HELD] {
        for host in 0..1_000 {
            let mut run = Run::new([answer.clone()]);
            run.now = NOW + host;
            let restarted = run.now + RESTART_AFTER;
            let mut asks = 0;
            while run.now < restarted {
                run.waits(1);
                asks += 1;
            }
            assert!(2 * asks < door_limit() / 2, "{answer:?}: {asks} asks before a restart");
        }
    }
}

#[test]
fn a_line_that_cannot_be_written_ends_the_program() {
    struct Full;
    impl Write for Full {
        fn write(&mut self, _: &[u8]) -> io::Result<usize> {
            Err(io::Error::from(io::ErrorKind::StorageFull))
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
    let answers = Rc::new(RefCell::new(VecDeque::from([HELD])));
    let product = Scripted {
        answers,
        asked: Rc::default(),
    };
    let disk = Disk::new();
    let mut program = Program::new(prepared(), product, disk.open(), Machine::new(), Full);
    assert!(program.turn(|| NOW).is_err());
}

/// What the service manager hands the program: a folder of credentials and a home, here two disks of the test's own.
struct Service {
    credentials: Disk,
    home: Disk,
    variables: HashMap<&'static str, OsString>,
}

impl Service {
    fn new() -> Self {
        let (credentials, home) = (Disk::new(), Disk::new());
        let variables = HashMap::from([
            ("CREDENTIALS_DIRECTORY", credentials.home.clone().into_os_string()),
            ("STATE_DIRECTORY", home.home.clone().into_os_string()),
        ]);
        let service = Service {
            credentials,
            home,
            variables,
        };
        service.hand(prepared_file("https://dashboard.example.test").as_bytes());
        service
    }

    fn hand(&self, enrollment: &[u8]) {
        fs::write(self.credentials.home.join("enrollment"), enrollment).unwrap_or_else(|e| panic!("{e}"));
    }

    fn set(mut self, name: &'static str, value: impl Into<OsString>) -> Self {
        self.variables.insert(name, value.into());
        self
    }

    fn start(&self) -> Result<Start, Unready> {
        Start::read(|name| self.variables.get(name).cloned())
    }

    fn key(&self) -> String {
        let start = self.start().unwrap_or_else(|unready| panic!("{unready:?}"));
        start.identity.public_base64url()
    }

    /// What it was refused for.
    fn refused(&self) -> Option<&'static str> {
        match self.start() {
            Err(Unready::Refused { what, .. }) => Some(what),
            _ => None,
        }
    }
}

#[test]
fn starts_with_what_its_server_was_prepared_with_and_the_key_it_keeps() {
    let service = Service::new();

    let start = service.start().unwrap_or_else(|unready| panic!("{unready:?}"));

    assert_eq!(start.prepared.server.as_str(), SERVER);
    assert_eq!(start.prepared.door.origin(), "https://dashboard.example.test");
    assert!(!format!("{start:?}").contains(&token()));
    assert_eq!(service.key(), start.identity.public_base64url());
}

/// systemd keeps the state of a user it makes at each start in `/var/lib/private` and names it by a link in `/var/lib`.
#[test]
fn finds_its_home_behind_the_link_the_service_manager_names_it_by() {
    let service = Service::new();
    let link = service.credentials.home.join("uwu-agent");
    symlink(&service.home.home, &link).unwrap_or_else(|e| panic!("{e}"));
    let kept = service.key();

    assert_eq!(service.set("STATE_DIRECTORY", link).key(), kept);
}

#[test]
fn refuses_by_its_name_whatever_starting_again_would_not_change() {
    let unset = |name: &str| {
        let mut service = Service::new();
        service.variables.remove(name);
        service
    };
    assert_eq!(unset("CREDENTIALS_DIRECTORY").refused(), Some("CREDENTIALS_DIRECTORY"));
    assert_eq!(unset("STATE_DIRECTORY").refused(), Some("STATE_DIRECTORY"));
    let relative = Service::new().set("STATE_DIRECTORY", "uwu-agent");
    assert_eq!(relative.refused(), Some("STATE_DIRECTORY"));

    let nothing_handed = Service::new();
    fs::remove_file(nothing_handed.credentials.home.join("enrollment")).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(nothing_handed.refused(), Some("enrollment"));
    let good = prepared_file("https://dashboard.example.test");
    for enrollment in ["{}".to_owned(), format!("{good}{}", " ".repeat(4_096))] {
        let service = Service::new();
        service.hand(enrollment.as_bytes());
        assert_eq!(service.refused(), Some("enrollment"), "{} bytes", enrollment.len());
    }

    let open_to_others = Service::new();
    fs::set_permissions(&open_to_others.home.home, fs::Permissions::from_mode(0o755)).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(open_to_others.refused(), Some("home"));
    let damaged_key = Service::new();
    fs::write(damaged_key.home.home.join("identity"), [7; 31]).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(damaged_key.refused(), Some("home"));
    let damaged_journal = Service::new();
    fs::write(damaged_journal.home.home.join("journal"), "nothing the agent wrote\n").unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(damaged_journal.refused(), Some("home"));
}

/// A machine that runs n8n in software took it 4.5 and 7.5 minutes to come up, and a server 9 seconds.
#[test]
fn how_long_a_component_has_to_come_up_is_its_unit_s_to_say() {
    const SETTING: &str = "UWU_PATIENCE_SECONDS";
    let patience = |service: &Service| service.start().map(|start| start.patience);

    assert_eq!(patience(&Service::new()), Ok(Duration::from_secs(180)));
    for (said, seconds) in [("60", 60), ("180", 180), ("3600", 3_600)] {
        let service = Service::new().set(SETTING, said);
        assert_eq!(patience(&service), Ok(Duration::from_secs(seconds)), "{said}");
    }
    let wrong = [
        "", "59", "3601", "+180", "-180", " 180", "180 ", "180s", "3min", "1e3", "180.0", "0xb4",
    ];
    for said in wrong {
        assert_eq!(Service::new().set(SETTING, said).refused(), Some(SETTING), "{said:?}");
    }
    let past_every_number = "9".repeat(40);
    assert_eq!(Service::new().set(SETTING, past_every_number).refused(), Some(SETTING));
    let not_text = OsString::from_vec(vec![0xff]);
    assert_eq!(Service::new().set(SETTING, not_text).refused(), Some(SETTING));
}

#[test]
fn says_the_disk_did_not_answer_rather_than_refusing_it() {
    let no_home = Service::new().set("STATE_DIRECTORY", "/nowhere/uwu-agent");
    assert!(matches!(no_home.start(), Err(Unready::Disk(io::ErrorKind::NotFound))));
    let no_key = Service::new();
    fs::create_dir(no_key.home.home.join("identity")).unwrap_or_else(|e| panic!("{e}"));
    assert!(matches!(no_key.start(), Err(Unready::Disk(_))));
}

/// `deploy/uwu-agent.service`, as a host gets it: it hands the program the file the product's first boot leaves and a
/// home nobody else may open, and starts it again after everything but what starting again would not change.
#[test]
fn its_service_file_hands_it_what_it_reads() {
    let unit = Path::new(env!("CARGO_MANIFEST_DIR")).join("deploy/uwu-agent.service");
    let unit = fs::read_to_string(unit).unwrap_or_else(|e| panic!("{e}"));
    let values = |key: &str| -> Vec<&str> {
        unit.lines()
            .filter_map(|line| line.strip_prefix(key)?.strip_prefix('='))
            .collect()
    };
    let fixture = include_str!("contract/first-boot/prepared.json");
    let fixture: Value = serde_json::from_str(fixture).unwrap_or_else(|e| panic!("{e}"));
    let document = fixture["document"].as_str().unwrap_or_default();
    let document: Value =
        serde_json::from_str(document.trim_start_matches("#cloud-config\n")).unwrap_or_else(|e| panic!("{e}"));
    let left_by_the_first_boot = document["write_files"][0]["path"].as_str().unwrap_or_default();

    assert_eq!(
        values("LoadCredential"),
        [format!("enrollment:{left_by_the_first_boot}")]
    );
    assert_eq!(values("StateDirectory"), ["uwu-agent"]);
    assert_eq!(values("StateDirectoryMode"), ["0700"]);
    assert_eq!(values("Environment"), ["UWU_PATIENCE_SECONDS=180"]);
    assert_eq!(values("ExecStart"), ["/usr/local/bin/uwu-agent run"]);
    assert_eq!(values("Restart"), ["on-failure"]);
    assert_eq!(values("RestartSec"), [format!("{}s", RESTART_AFTER / 1_000)]);
    assert_eq!(values("RestartPreventExitStatus"), ["64 78 243"]);
}
