//! The agent end to end (ADR-206): the built `uwu-agent`, started as its service starts it, brings the token its server
//! was prepared with to a door on 127.0.0.1, and ends as its service file counts on.

mod common;
#[path = "../../ops/tests/door/mod.rs"]
mod door;

use std::fs;
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};

use common::machine::Disk;
use door::{closed_origin, door, Reply, Seen};
use serde_json::{json, Value};

const PROGRAM: &str = env!("CARGO_BIN_EXE_uwu-agent");
const SERVER: &str = "6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13";

fn token() -> String {
    "a1".repeat(32)
}

fn answer(body: &Value) -> Reply {
    Reply::Answer(200, body.to_string())
}

/// A host prepared for the door at `origin`: its credentials folder and its home.
fn prepared(origin: &str) -> (Disk, Disk) {
    let credentials = Disk::new();
    let enrollment = json!({"v": 1, "server": SERVER, "token": token(), "door": origin});
    fs::write(credentials.home.join("enrollment"), enrollment.to_string()).unwrap_or_else(|e| panic!("{e}"));
    (credentials, Disk::new())
}

/// The program with nothing in its environment but what its service manager puts there.
fn agent((credentials, home): &(Disk, Disk)) -> Command {
    let mut command = Command::new(PROGRAM);
    command
        .arg("run")
        .env_clear()
        .env("CREDENTIALS_DIRECTORY", &credentials.home)
        .env("STATE_DIRECTORY", &home.home);
    command
}

/// How a program that ends by itself ended, and what it wrote.
fn ended(command: &mut Command) -> (Option<i32>, Vec<Value>) {
    let output = command.output().unwrap_or_else(|e| panic!("run: {e}"));
    assert_eq!(String::from_utf8_lossy(&output.stderr), "");
    let said = String::from_utf8_lossy(&output.stdout);
    assert!(!said.contains(&token()), "the log shows the token");
    let lines = said
        .lines()
        .map(|line| serde_json::from_str(line).unwrap_or_else(|e| panic!("{line}: {e}")))
        .collect();
    (output.status.code(), lines)
}

fn body(seen: &Seen) -> Value {
    serde_json::from_slice(&seen.body).unwrap_or_else(|e| panic!("{e}"))
}

struct Running(Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[test]
fn lets_its_host_in_with_the_token_and_ends_well_once_it_is_turned_away() {
    let let_in = door(vec![answer(&json!({"v": 1, "answer": "held", "generation": 3}))]);
    let host = prepared(&let_in.origin());
    let mut running = Running(
        agent(&host)
            .stdout(Stdio::piped())
            .spawn()
            .unwrap_or_else(|e| panic!("start: {e}")),
    );
    let stdout = running.0.stdout.take().unwrap_or_else(|| panic!("no output"));
    let said: Vec<Value> = BufReader::new(stdout)
        .lines()
        .take(2)
        .map(|line| {
            let line = line.unwrap_or_else(|e| panic!("{e}"));
            serde_json::from_str(&line).unwrap_or_else(|e| panic!("{line}: {e}"))
        })
        .collect();
    drop(running);

    assert_eq!(
        (said[0]["event"].clone(), said[0]["server"].clone()),
        ("started".into(), SERVER.into())
    );
    assert_eq!(
        (said[1]["event"].clone(), said[1]["generation"].clone()),
        ("held".into(), 3.into())
    );
    let seen = let_in.finish();
    let first = body(&seen[0]);
    assert_eq!(
        (first["ask"].clone(), first["token"].clone()),
        ("enroll".into(), token().into())
    );

    // the host's next boot, on the same disk: the same key asks, and the product has put it out meanwhile
    let turns_away = door(vec![answer(&json!({"v": 1, "answer": "refused"}))]);
    let enrollment = json!({"v": 1, "server": SERVER, "token": token(), "door": turns_away.origin()});
    fs::write(host.0.home.join("enrollment"), enrollment.to_string()).unwrap_or_else(|e| panic!("{e}"));
    let (code, said) = ended(&mut agent(&host));

    assert_eq!(code, Some(0));
    assert_eq!(
        said.last().map(|line| line["event"].clone()),
        Some("turned_away".into())
    );
    assert_eq!(body(&turns_away.finish()[0])["key"], first["key"]);
}

#[test]
fn ends_as_its_service_file_counts_on() {
    let host = prepared(&closed_origin());
    let (code, said) = ended(agent(&host).env_remove("CREDENTIALS_DIRECTORY"));
    assert_eq!(code, Some(78));
    assert_eq!(
        (said[0]["event"].clone(), said[0]["what"].clone()),
        ("refused".into(), "CREDENTIALS_DIRECTORY".into())
    );

    // with a home that is not there, so that a program that took this setting would end as well, and not as 78
    let (code, said) = ended(
        agent(&host)
            .env("UWU_PATIENCE_SECONDS", "3min")
            .env("STATE_DIRECTORY", "/nowhere/uwu-agent"),
    );
    assert_eq!(code, Some(78));
    assert_eq!(
        (said[0]["event"].clone(), said[0]["what"].clone()),
        ("refused".into(), "UWU_PATIENCE_SECONDS".into())
    );

    let (code, said) = ended(agent(&host).env("STATE_DIRECTORY", "/nowhere/uwu-agent"));
    assert_eq!(code, Some(69));
    assert_eq!(
        (said[0]["event"].clone(), said[0]["why"].clone()),
        ("unavailable".into(), "No such file or directory (os error 2)".into())
    );

    // a log that takes no line
    let full = fs::OpenOptions::new()
        .write(true)
        .open("/dev/full")
        .unwrap_or_else(|e| panic!("{e}"));
    let status = agent(&host)
        .stdout(full)
        .status()
        .unwrap_or_else(|e| panic!("run: {e}"));
    assert_eq!(status.code(), Some(74));

    for arguments in [
        &[][..],
        &["stop"],
        &["run", "now"],
        &["setup", "/elsewhere"],
        &["fetch"],
        &["fetch", "../engine"],
        &["install"],
        &["install", "../engine"],
        &["install", "engine", "media"],
        &["take"],
        &["take", "../engine"],
    ] {
        let output = Command::new(PROGRAM)
            .args(arguments)
            .output()
            .unwrap_or_else(|e| panic!("run: {e}"));
        assert_eq!(output.status.code(), Some(64), "{arguments:?}");
        assert_eq!(
            String::from_utf8_lossy(&output.stderr),
            "usage: uwu-agent run|setup|fetch|install|take engine|media|vault-runtime\n"
        );
    }
}

/// Root's one-shots, started with nothing to bring or install from: each says what it lacks and ends as a unit that failed.
#[test]
fn brings_and_installs_nothing_it_was_not_handed() {
    let folders = ["CREDENTIALS_DIRECTORY", "STATE_DIRECTORY", "RUNTIME_DIRECTORY"];
    let (enrolled, _home) = prepared(&closed_origin());
    for word in ["fetch", "install"] {
        let one_shot = |credentials: &Disk, without: &str| {
            let mut command = Command::new(PROGRAM);
            command.args([word, "engine"]).env_clear();
            for folder in folders.into_iter().filter(|folder| *folder != without) {
                command.env(folder, &credentials.home);
            }
            let (code, said) = ended(&mut command);
            assert_eq!(code, Some(78));
            assert_eq!((&said[0]["event"], &said[0]["what"]), (&"refused".into(), &word.into()));
            said[0]["why"].as_str().unwrap_or_default().to_owned()
        };
        assert!(one_shot(&Disk::new(), "").starts_with("what the product prepared the server with"));
        assert_eq!(
            one_shot(&enrolled, ""),
            "a server prepared with its release signer's key"
        );
        for folder in folders {
            assert!(one_shot(&enrolled, folder).starts_with("the folders the service manager names"));
        }
    }
}

/// Before a component's unit starts it, at every start: where nothing was told there is nothing to do and nothing to say.
#[test]
fn a_component_that_was_told_of_nothing_takes_nothing() {
    let folders = ["RUNTIME_DIRECTORY", "STATE_DIRECTORY", "CONFIGURATION_DIRECTORY"];
    let host = Disk::new();
    let take = |without: &str| {
        let mut command = Command::new(PROGRAM);
        command.args(["take", "engine"]).env_clear();
        for folder in folders.into_iter().filter(|folder| *folder != without) {
            command.env(folder, &host.home);
        }
        ended(&mut command)
    };

    assert_eq!(take(""), (Some(0), Vec::new()));
    for folder in folders {
        let (code, said) = take(folder);
        assert_eq!(code, Some(78));
        assert_eq!(
            (&said[0]["event"], &said[0]["what"]),
            (&"refused".into(), &"take".into())
        );
    }
}

/// Whoever looks for why a release did not take finds it where the unit writes.
#[test]
fn a_component_that_does_not_take_what_it_was_told_of_says_why() {
    let (told, host) = (Disk::new(), Disk::new());
    for (folder, name, images) in [
        (&host, "engine.ran", "of before\nof now\n"),
        (&host, "engine.env", "of now\n"),
        (&told, "engine.env", "of before\n"),
    ] {
        fs::write(folder.home.join(name), images).unwrap_or_else(|e| panic!("{name}: {e}"));
    }

    let (code, said) = ended(
        Command::new(PROGRAM)
            .args(["take", "engine"])
            .env_clear()
            .env("RUNTIME_DIRECTORY", &told.home)
            .env("STATE_DIRECTORY", &host.home)
            .env("CONFIGURATION_DIRECTORY", &host.home),
    );

    assert_eq!(code, Some(78));
    assert_eq!(
        (&said[0]["event"], &said[0]["why"]),
        (&"refused".into(), &"images its data was not moved on from".into())
    );
}
