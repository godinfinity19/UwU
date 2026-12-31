//! The program end to end (ADR-192): the built `uwu-ops`, signed in to the race's Postgres over TLS as `uwu_ops` with
//! the password its credentials folder hands it, compares its clock with a door's on 127.0.0.1, looks up an allocation
//! the product wants running, orders its server once, and writes what came of it to the journal and to its log; and
//! hands a server on once the product has reported its part of the handover (ADR-198). And its one-shot, which issues a
//! release (W-221).
//!
//! `scripts/sql-race/ops-journal.sh` runs it on a journal of its own, in the cluster `postgres_journal.rs` reads: one
//! pass of the program steps so many servers and leaves the rest to the next. The journal's TCP address is in
//! `UWU_OPS_TEST_TLS_DATABASE`, the root that signed its certificate in `UWU_OPS_TEST_ROOT`, and `uwu_ops`' password
//! in the file `UWU_OPS_TEST_PASSWORD` names.

mod cluster;
mod door;

use std::fs;
use std::io::{BufRead, BufReader};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use cluster::{environment, Admin};
use door::{door, door_answering, Reply};
use serde_json::Value;
use uwu_ops::{AllocationId, ProviderRef};

const PROGRAM: &str = env!("CARGO_BIN_EXE_uwu-ops");
/// RFC 8032's first test key (`contract/hosting/rfc8032-test-1.json`), never a key in use.
const SEED_HEX: &str = "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60";
const PUBLIC: &str = "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo";

/// A folder of this test's own.
fn folder(name: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("uwu-ops-e2e-{}-{name}", std::process::id()));
    fs::create_dir_all(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    path
}

fn secret(path: &Path, bytes: &[u8]) {
    fs::write(path, bytes).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    fs::set_permissions(path, fs::Permissions::from_mode(0o400)).unwrap_or_else(|e| panic!("{e}"));
}

/// The credentials folder systemd would hand over: the key, and the race's password with the line end a file written
/// by hand ends in.
fn credentials(name: &str) -> PathBuf {
    let credentials = folder(name);
    secret(&credentials.join("command-key"), format!("{SEED_HEX}\n").as_bytes());
    let password = fs::read(environment("UWU_OPS_TEST_PASSWORD")).unwrap_or_else(|e| panic!("password: {e}"));
    secret(
        &credentials.join("journal-password"),
        &[password.as_slice(), b"\n"].concat(),
    );
    credentials
}

fn journal_settings() -> String {
    format!(
        "host=localhost {} user=uwu_ops application_name=ops-e2e",
        environment("UWU_OPS_TEST_TLS_DATABASE")
    )
}

/// HTTP's date for `offset_s` seconds from now, as `date` writes it: an oracle apart from the parser under test.
fn http_date(offset_s: i64) -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let at = i64::try_from(now).unwrap_or(i64::MAX) + offset_s;
    let output = Command::new("date")
        .env("LC_ALL", "C")
        .args(["-u", "-d", &format!("@{at}"), "+%a, %d %b %Y %H:%M:%S GMT"])
        .output()
        .unwrap_or_else(|e| panic!("date: {e}"));
    String::from_utf8(output.stdout).unwrap_or_default().trim().to_owned()
}

/// `uwu-ops run` with these settings and nothing else from this process' environment.
fn start(settings: &[(&str, &str)]) -> Child {
    Command::new(PROGRAM)
        .arg("run")
        .env_clear()
        .envs(settings.iter().copied())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap_or_else(|e| panic!("{PROGRAM}: {e}"))
}

/// The program's lines until one is `wanted`, within 30 seconds.
fn read_until(child: &mut Child, wanted: impl Fn(&Value) -> bool) -> String {
    let stdout = child.stdout.take().unwrap_or_else(|| panic!("no standard output"));
    let (line, lines) = mpsc::channel();
    thread::spawn(move || {
        for read in BufReader::new(stdout).lines().map_while(Result::ok) {
            if line.send(read).is_err() {
                break;
            }
        }
    });
    let deadline = Instant::now() + Duration::from_secs(30);
    let mut read = String::new();
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        let line = lines
            .recv_timeout(left)
            .unwrap_or_else(|e| panic!("no such line ({e}) in:\n{read}"));
        read.push_str(&line);
        read.push('\n');
        if serde_json::from_str::<Value>(&line).is_ok_and(|line| wanted(&line)) {
            return read;
        }
    }
}

/// Stops the program, as its service manager would, and reads what it wrote to standard error.
fn stop(mut child: Child) -> String {
    child.kill().unwrap_or_else(|e| panic!("kill: {e}"));
    let output = child.wait_with_output().unwrap_or_else(|e| panic!("wait: {e}"));
    String::from_utf8(output.stderr).unwrap_or_else(|e| panic!("{e}"))
}

/// Each line as JSON: anything else on standard output is a bug.
fn lines(stdout: &str) -> Vec<Value> {
    stdout
        .lines()
        .map(|line| serde_json::from_str(line).unwrap_or_else(|e| panic!("{line}: {e}")))
        .collect()
}

/// A server of the race's database the product wants running: adopted at generation 1, its desired state written.
fn wanted(admin: &Admin) -> AllocationId {
    let server = admin.server();
    admin.run("select public.ops_adopt($1::text::uuid)", &[&server.0]);
    assert_eq!(admin.wants(&server, 1, "running"), "written");
    server
}

/// The provider's id for an allocation's server, no other's.
fn reference_of(allocation: &str) -> ProviderRef {
    ProviderRef(format!("vps-{allocation}"))
}

/// The provider takes the command the door read, and its receipt says so before the door answers.
fn takes(command: &Value) -> Reply {
    let allocation = command["allocation"].as_str().unwrap_or_default();
    let (kind, attempt) = (command["command"].as_str(), command["attempt"].as_i64());
    let reference = reference_of(allocation);
    let admin = Admin::connect();
    let intent: i64 = admin
        .run(
            "select id from public.ops_intents
              where server_id = $1::text::uuid and kind = $2 and attempt = $3::bigint order by id desc limit 1",
            &[&allocation, &kind, &attempt],
        )
        .first()
        .map(|row| row.get(0))
        .unwrap_or_else(|| panic!("no reservation for {command}"));
    admin.answered(intent.unsigned_abs(), Some(&reference));
    Reply::Answer(
        200,
        format!(r#"{{"v":1,"answer":"accepted","reference":"{}"}}"#, reference.0),
    )
}

/// The allocation's attempts: kind, attempt, outcome, the provider's reference and the holder.
fn intents(admin: &Admin, server: &AllocationId) -> Vec<(String, i16, String, Option<String>, String)> {
    admin
        .run(
            "select kind, attempt, outcome, provider_ref, holder from public.ops_intents
             where server_id = $1::text::uuid order by id",
            &[&server.0],
        )
        .iter()
        .map(|row| (row.get(0), row.get(1), row.get(2), row.get(3), row.get(4)))
        .collect()
}

#[test]
fn orders_a_wanted_server_once_and_says_so_in_its_journal_and_its_log() {
    let admin = Admin::connect();
    let server = wanted(&admin);
    // the door as a whole, in its own bytes (`contract/hosting/answers.json`): it knows of no server, and takes every
    // order. The program steps every allocation this journal wants something of, this test's among them.
    let door = door_answering(|seen| {
        let command: Value = serde_json::from_slice(&seen.body).unwrap_or_default();
        match (seen.method.as_str(), command["command"].as_str()) {
            ("GET", _) => Reply::Dated(405, http_date(0)),
            (_, Some("lookup")) => Reply::Answer(200, r#"{"v":1,"lookup":"nothing"}"#.to_owned()),
            (_, Some("create" | "cancel")) => takes(&command),
            _ => Reply::Answer(400, String::new()),
        }
    });
    let credentials = credentials("orders");
    let root = environment("UWU_OPS_TEST_ROOT");
    let settings = journal_settings();
    let mut child = start(&[
        ("UWU_OPS_NAME", "e2e-1"),
        ("UWU_OPS_JOURNAL", &settings),
        ("UWU_OPS_JOURNAL_ROOT", &root),
        ("UWU_OPS_DOOR", &door.origin()),
        ("CREDENTIALS_DIRECTORY", &credentials.to_string_lossy()),
    ]);

    // each step is told as soon as it is taken, its answer already written down: stopped once it has told of this
    // allocation's order, the program has left both its journal and its log saying so
    let stdout = read_until(&mut child, |line| {
        line["step"] == "sent" && line["allocation"] == server.0.as_str()
    });
    let stderr = stop(child);
    let seen = door.finish();

    let intents = intents(&admin, &server);
    assert_eq!(intents.len(), 1, "{intents:?}\n{stdout}");
    let (kind, attempt, outcome, reference, holder) = &intents[0];
    assert_eq!((kind.as_str(), *attempt, outcome.as_str()), ("create", 1, "accepted"));
    let ordered = reference_of(&server.0);
    assert_eq!(reference.as_deref(), Some(ordered.0.as_str()));
    assert!(holder.starts_with("e2e-1-"), "{holder}");

    assert_eq!(
        (seen[0].method.as_str(), seen[0].path.as_str()),
        ("GET", "/api/ops/hosting")
    );
    assert!(seen[0].header("x-uwu-ops-signature").is_none() && seen[0].body.is_empty());
    let lookup_sent = format!(r#"{{"v":1,"command":"lookup","allocation":"{}"}}"#, server.0);
    let create_sent = format!(
        r#"{{"v":1,"command":"create","allocation":"{}","generation":1,"attempt":1}}"#,
        server.0
    );
    let ours: Vec<&door::Seen> = seen
        .iter()
        .filter(|request| String::from_utf8_lossy(&request.body).contains(&server.0))
        .collect();
    // looked up, ordered once, and after that only looked up: the order is waited for, never sent again
    assert!(ours.len() >= 2, "{ours:?}");
    assert_eq!(String::from_utf8_lossy(&ours[0].body), lookup_sent);
    assert_eq!(String::from_utf8_lossy(&ours[1].body), create_sent);
    assert!(ours[2..]
        .iter()
        .all(|request| String::from_utf8_lossy(&request.body) == lookup_sent));
    for request in &ours {
        assert_eq!(request.method, "POST");
        assert!(request.header("x-uwu-ops-signature").is_some() && request.header("x-uwu-ops-timestamp").is_some());
    }

    let lines = lines(&stdout);
    let events: Vec<&str> = lines
        .iter()
        .map(|line| line["event"].as_str().unwrap_or_default())
        .collect();
    assert_eq!(events[..2], ["started", "clock"], "{stdout}");
    assert_eq!(lines[0]["holder"], holder.as_str());
    assert_eq!(lines[1]["verdict"], "within");
    let sent = lines
        .iter()
        .find(|line| line["step"] == "sent" && line["allocation"] == server.0.as_str())
        .unwrap_or_else(|| panic!("no step sent for {} in {stdout}", server.0));
    assert_eq!(
        (sent["answer"].clone(), sent["written"].clone()),
        ("accepted".into(), "yes".into())
    );
    assert_eq!(sent["reference"], ordered.0.as_str());

    // nothing of its secrets, or of where its journal and its door are, reaches what it writes
    let password = fs::read_to_string(environment("UWU_OPS_TEST_PASSWORD")).unwrap_or_default();
    let written = format!("{stdout}{stderr}");
    for planted in [
        password.as_str(),
        SEED_HEX,
        &SEED_HEX.to_uppercase(),
        "127.0.0.1",
        "localhost",
        "dbname",
    ] {
        assert!(
            !planted.is_empty() && !written.contains(planted),
            "{planted:?} in {written}"
        );
    }
}

#[test]
fn sends_nothing_while_the_doors_clock_is_an_hour_behind() {
    // work to do: an allocation the product wants running, which a runner whose clock agreed would look up and order
    wanted(&Admin::connect());
    let door = door(vec![Reply::Dated(405, http_date(-3_600))]);
    let credentials = credentials("behind");
    let root = environment("UWU_OPS_TEST_ROOT");
    let settings = journal_settings();
    let mut child = start(&[
        ("UWU_OPS_NAME", "e2e-2"),
        ("UWU_OPS_JOURNAL", &settings),
        ("UWU_OPS_JOURNAL_ROOT", &root),
        ("UWU_OPS_DOOR", &door.origin()),
        ("CREDENTIALS_DIRECTORY", &credentials.to_string_lossy()),
    ]);

    // the program writes its comparison and waits a minute: read until that line has come
    let read = read_until(&mut child, |line| line["event"] == "clock");
    stop(child);
    let seen = door.finish();

    // the comparison alone: no lookup and no command, for this allocation or any other
    assert_eq!(seen.len(), 1, "{seen:?}");
    assert_eq!(seen[0].method, "GET");
    let lines = lines(&read);
    let clock = lines
        .iter()
        .find(|line| line["event"] == "clock")
        .unwrap_or_else(|| panic!("no clock line"));
    assert_eq!(clock["verdict"], "beyond");
    assert!(
        clock["skew_ms"]
            .as_i64()
            .is_some_and(|ms| (-3_605_000..=-3_595_000).contains(&ms)),
        "{clock}"
    );
}

/// The move is the journal's alone, so the program asks it with its door's clock an hour behind, and the door hears
/// the comparison and nothing else.
#[test]
fn hands_a_server_on_once_the_product_reports_its_intake_frozen() {
    let admin = Admin::connect();
    let server = admin.frozen_server();
    let door = door(vec![Reply::Dated(405, http_date(-3_600))]);
    let credentials = credentials("handover");
    let root = environment("UWU_OPS_TEST_ROOT");
    let settings = journal_settings();
    let mut child = start(&[
        ("UWU_OPS_NAME", "e2e-4"),
        ("UWU_OPS_JOURNAL", &settings),
        ("UWU_OPS_JOURNAL_ROOT", &root),
        ("UWU_OPS_DOOR", &door.origin()),
        ("CREDENTIALS_DIRECTORY", &credentials.to_string_lossy()),
    ]);

    let stdout = read_until(&mut child, |line| {
        line["event"] == "handover" && line["allocation"] == server.0.as_str()
    });
    stop(child);
    let seen = door.finish();

    assert_eq!(seen.len(), 1, "{seen:?}");
    assert_eq!(seen[0].method, "GET");
    let lines = lines(&stdout);
    let handover = lines
        .iter()
        .find(|line| line["event"] == "handover" && line["allocation"] == server.0.as_str())
        .unwrap_or_else(|| panic!("no handover line for {} in {stdout}", server.0));
    let said: Vec<Value> = ["stage", "revision", "step", "move", "answer", "to", "to_revision"]
        .iter()
        .map(|field| handover[*field].clone())
        .collect();
    assert_eq!(
        said,
        [
            Value::from("handover_requested"),
            1.into(),
            "asked".into(),
            "intake_frozen".into(),
            "moved".into(),
            "draining".into(),
            2.into()
        ]
    );
    let kept = admin.run(
        "select a.stage, m.event, m.from_stage, m.generation from public.ops_allocations a
           join public.ops_authority_moves m on m.server_id = a.server_id and m.revision = a.revision
          where a.server_id = $1::text::uuid",
        &[&server.0],
    );
    let kept: Vec<(String, String, String, i64)> = kept
        .iter()
        .map(|row| (row.get(0), row.get(1), row.get(2), row.get(3)))
        .collect();
    assert_eq!(
        kept,
        [(
            "draining".to_owned(),
            "intake_frozen".to_owned(),
            "handover_requested".to_owned(),
            2
        )]
    );
}

#[test]
fn ends_with_78_on_a_setting_it_refuses_and_69_on_a_journal_that_does_not_answer() {
    let credentials = credentials("ends");
    let root = environment("UWU_OPS_TEST_ROOT");
    let credentials = credentials.to_string_lossy().into_owned();
    let settings = |journal: &str, door: &str| {
        vec![
            ("UWU_OPS_NAME".to_owned(), "e2e-3".to_owned()),
            ("UWU_OPS_JOURNAL".to_owned(), journal.to_owned()),
            ("UWU_OPS_JOURNAL_ROOT".to_owned(), root.clone()),
            ("UWU_OPS_DOOR".to_owned(), door.to_owned()),
            ("CREDENTIALS_DIRECTORY".to_owned(), credentials.clone()),
        ]
    };
    // a refusal says what to write instead; a journal that did not answer says why in one word
    let cases = [
        (
            settings(&journal_settings(), "http://dashboard.example.com"),
            78,
            "refused",
            "UWU_OPS_DOOR",
            None,
        ),
        (
            settings(
                "host=localhost user=uwu_ops password=written-down",
                "https://dashboard.example.com",
            ),
            78,
            "refused",
            "journal",
            None,
        ),
        (
            settings(
                "host=localhost hostaddr=127.0.0.1 port=1 user=uwu_ops",
                "https://dashboard.example.com",
            ),
            69,
            "unavailable",
            "journal",
            Some("connect"),
        ),
    ];
    for (settings, code, event, what, why) in cases {
        let output = Command::new(PROGRAM)
            .arg("run")
            .env_clear()
            .envs(settings)
            .output()
            .unwrap_or_else(|e| panic!("{e}"));
        let stdout = String::from_utf8_lossy(&output.stdout);
        assert_eq!(output.status.code(), Some(code), "{stdout}");
        let lines = lines(&stdout);
        assert_eq!(lines.len(), 1, "{stdout}");
        assert_eq!(
            (lines[0]["event"].clone(), lines[0]["what"].clone()),
            (event.into(), what.into())
        );
        if let Some(why) = why {
            assert_eq!(lines[0]["why"], why, "{stdout}");
        }
        assert!(!stdout.contains("written-down"), "{stdout}");
    }
}

#[test]
fn prints_the_public_half_of_a_key_file() {
    let credentials = credentials("public");
    secret(&credentials.join("release-key"), SEED_HEX.as_bytes());
    for key in ["command-key", "release-key"] {
        let output = Command::new(PROGRAM)
            .arg("public-key")
            .arg(credentials.join(key))
            .output()
            .unwrap_or_else(|e| panic!("{e}"));
        assert!(output.status.success());
        assert_eq!(String::from_utf8_lossy(&output.stdout), format!("{PUBLIC}\n"));
    }
}

/// The one-shot (W-221), as its service manager starts it for one server: two runs give two releases, each kept whole,
/// and nothing it writes shows the key. A stack no host reads, and a server on its way to its customer, get none.
#[test]
fn issues_a_release_for_the_server_it_is_named_for() {
    let admin = Admin::connect();
    let server = admin.server();
    admin.text("select public.ops_adopt($1::text::uuid)::text", &[&server.0]);
    let handed = |name: &str, stack: &str| {
        let credentials = credentials(name);
        secret(&credentials.join("release-key"), SEED_HEX.as_bytes());
        secret(&credentials.join("stack"), stack.as_bytes());
        credentials
    };
    let run_with = |credentials: &Path, words: &[&str]| {
        let output = Command::new(PROGRAM)
            .args(["release", &server.0])
            .args(words)
            .env_clear()
            .env("UWU_OPS_JOURNAL", journal_settings())
            .env("UWU_OPS_JOURNAL_ROOT", environment("UWU_OPS_TEST_ROOT"))
            .env("CREDENTIALS_DIRECTORY", credentials)
            .output()
            .unwrap_or_else(|e| panic!("{e}"));
        let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
        assert!(!stdout.contains(SEED_HEX) && output.stderr.is_empty(), "{stdout}");
        let [line] = &lines(&stdout)[..] else {
            panic!("{stdout}");
        };
        (output.status.code(), line.clone())
    };
    let run = |credentials: &Path| run_with(credentials, &[]);

    let stack = format!(
        "uwu-stack 1\nengine n8n docker.io/n8nio/n8n@sha256:{}\n",
        "4a".repeat(32)
    );
    let good = handed("release", &stack);
    for number in [1, 2] {
        let (code, line) = run(&good);
        assert_eq!((code, &line["event"]), (Some(0), &"release_issued".into()), "{line}");
        assert_eq!(
            (&line["allocation"], &line["release"]),
            (&server.0.as_str().into(), &number.into())
        );
    }
    let kept =
        "select count(*)::text from public.ops_releases where server_id = $1::text::uuid and kept_at is not null";
    assert_eq!(admin.text(kept, &[&server.0]), "2");

    // the third runs over its customer's work, and only that one
    let (code, line) = run_with(&good, &["over-work"]);
    assert_eq!((code, &line["over_work"]), (Some(0), &true.into()), "{line}");
    let over = "select string_agg(sequence::text, ',') from public.ops_releases where server_id = $1::text::uuid and over_work";
    assert_eq!(admin.text(over, &[&server.0]), "3");

    for (stack, why) in [
        ("uwu-stack 2\n".to_owned(), "not_a_stack"),
        (stack.replace("engine n8n", "engine app"), "not_runnable"),
    ] {
        let (code, line) = run(&handed(why, &stack));
        assert_eq!((code, &line["why"]), (Some(65), &why.into()), "{line}");
    }
    admin.batch(&format!(
        "update public.ops_allocations set stage = 'handover_requested', revision = 1 where server_id = '{}'",
        server.0
    ));
    let (code, line) = run(&good);
    assert_eq!((code, &line["why"]), (Some(75), &"held".into()), "{line}");
    assert_eq!(admin.text(kept, &[&server.0]), "3");
}
