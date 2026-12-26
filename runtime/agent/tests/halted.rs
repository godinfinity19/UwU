//! What a host's log says of a release that stopped before it ended: beside the one word for what was tried, what the
//! service manager or the disk answered, as it came. The word alone names neither the unit whose journal says more nor
//! anything a person could mend.

mod common;

use std::cell::Cell;
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io;
use std::path::Path;
use std::rc::Rc;
use std::time::Duration;

use common::issued::manifest;
use common::machine::Disk;
use common::program::Recorded;
use common::server::{with_media, Server};
use common::NOW;
use serde_json::{json, Value};
use uwu_agent::{now_ms, Action, Component, Durable, Ended, Home, Host, Manifest, Systemd};

/// What systemd 255 says of a one-shot that failed, word for word.
fn failed(unit: &str) -> String {
    format!(
        "Job for {unit} failed because the control process exited with error code.\n\
         See \"systemctl status {unit}\" and \"journalctl -xeu {unit}\" for details."
    )
}

fn halted(why: &str, answer: &str) -> Value {
    json!({"event": "release_halted", "at": NOW, "why": why, "answer": answer})
}

/// What was said of each stop, in order.
fn halts(said: &[u8]) -> Vec<Value> {
    of("release_halted", said)
}

fn of(event: &str, said: &[u8]) -> Vec<Value> {
    String::from_utf8_lossy(said)
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).unwrap_or_else(|e| panic!("{line}: {e}")))
        .filter(|line| line["event"] == event)
        .collect()
}

/// Take the next `$turns` turns of an agent.
macro_rules! turns {
    ($program:ident, $turns:expr) => {
        for _ in 0..$turns {
            $program.turn(|| NOW).unwrap_or_else(|e| panic!("{e}"));
        }
    };
}

/// A host whose `systemctl` is stood in for, and that has nothing installed.
fn systemd(home: &Path, systemctl: &Recorded) -> Systemd {
    Systemd {
        systemctl: systemctl.program.clone(),
        root_within: Duration::ZERO,
        ..Systemd::new(home.to_owned(), Duration::ZERO)
    }
}

#[test]
fn a_unit_that_fails_is_named_with_how_it_did() {
    for (unit, why) in [
        ("uwu-fetch@engine.service", "images"),
        ("uwu-install@engine.service", "step"),
    ] {
        let server = Server::new();
        let artifact = with_media('1');
        // this host has no clock but the real one
        let lasting = Manifest {
            expires_at_ms: now_ms() + 3_600_000,
            ..manifest(1, None, &artifact)
        };
        server.offer(&lasting, &artifact);
        let answer = format!(
            "[ \"$3\" != {unit} ] || {{\ncat >&2 <<'END'\n{}\nEND\nexit 1\n}}",
            failed(unit)
        );
        let systemctl = Recorded::new(&server.disk.home, "systemctl", &answer);
        let mut lines = Vec::new();

        let mut program = server.program_on(server.disk.open(), systemd(&server.disk.home, &systemctl), &mut lines);
        turns!(program, 3);
        drop(program);

        assert_eq!(halts(&lines), [halted(why, &failed(unit))]);
    }
}

/// It is tried again every few minutes for as long as it fails, and a log that repeats itself is one nobody reads.
#[test]
fn an_answer_is_said_once_and_another_one_too() {
    let server = Server::new();
    server.machine.borrow_mut().fails = BTreeMap::from([("install engine", 2), ("install media", 1)]);
    server.issue(1, '1', None);
    let mut lines = Vec::new();

    let mut program = server.program(&mut lines);
    turns!(program, 7);
    drop(program);

    assert_eq!(
        halts(&lines),
        [
            halted("step", "install engine failed"),
            halted("step", "install media failed")
        ]
    );
    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
}

/// Whatever ended it, the line says something, and it stays a line of text a person can read.
#[test]
fn the_service_manager_s_answer_is_text_of_a_bounded_length() {
    let disk = Disk::new();
    let systemctl = Recorded::new(&disk.home, "systemctl", "exit 0");
    let artifact = disk.home.join("releases/1/artifact");
    fs::create_dir_all(disk.home.join("releases/1")).unwrap_or_else(|e| panic!("{e}"));
    fs::write(&artifact, with_media('1')).unwrap_or_else(|e| panic!("{e}"));
    let long = "x".repeat(1_000);
    let cases = [
        ("echo 'Access denied' >&2; exit 4", "Access denied"),
        ("echo 'not why' ; exit 4", "exit status: 4"),
        ("kill -9 $$", "signal: 9 (SIGKILL)"),
        ("printf '\\377' >&2; exit 1", "\u{fffd}"),
        ("head -c 100000 /dev/zero | tr '\\0' x >&2; exit 1", long.as_str()),
    ];
    for (does, answer) in cases {
        systemctl.answers(does);
        let mut host = systemd(&disk.home, &systemctl);

        // asked for a step's own unit, and first whether Root is at work
        let restarted = host.run(Action::Restart(Component::Engine), &artifact);
        let installed = host.run(Action::Install(Component::Engine), &artifact);

        for failed in [restarted, installed] {
            assert_eq!(
                failed.map_err(|error| error.to_string()),
                Err(answer.to_owned()),
                "{does}"
            );
        }
    }
}

/// A disk whose files are answered for with `EIO` once it is dying, as a real one's are.
#[derive(Debug, Default)]
struct Dying {
    is_dying: Cell<bool>,
}

impl Durable for Dying {
    fn sync_file(&self, _: &File) -> io::Result<()> {
        if self.is_dying.get() {
            return Err(io::Error::from_raw_os_error(5));
        }
        Ok(())
    }

    fn sync_folder(&self, _: &Path) -> io::Result<()> {
        Ok(())
    }
}

/// Rust has no word of its own for `EIO`, which is what a dying disk answers: "uncategorized error".
#[test]
fn a_disk_that_takes_nothing_more_is_said_in_its_own_words() {
    // before the release is kept, and once it is, when it is the journal that cannot be written
    for good_turns in [1, 2] {
        let server = Server::new();
        server.issue(1, '1', None);
        let disk = Rc::new(Dying::default());
        let home = Home::open(&server.disk.home, disk.clone()).unwrap_or_else(|e| panic!("{e:?}"));
        let mut lines = Vec::new();

        let mut program = server.program_on(home, server.host(), &mut lines);
        turns!(program, good_turns);
        disk.is_dying.set(true);
        turns!(program, 2);
        drop(program);

        assert_eq!(
            halts(&lines),
            [halted("disk", "Input/output error (os error 5)")],
            "{good_turns}"
        );
    }
}

/// The release that was begun is read again from the disk before it is gone on with. One that is not there any more is
/// nothing to wait for (`damaged.rs`).
#[test]
fn a_release_the_disk_lost_is_said_so() {
    let server = Server::new();
    server.machine.borrow_mut().fails = BTreeMap::from([("install engine", 1)]);
    server.issue(1, '1', None);
    let mut lines = Vec::new();

    let mut program = server.program(&mut lines);
    turns!(program, 3);
    lose_the_manifest_of(&server, 1);
    turns!(program, 2);
    drop(program);

    assert_eq!(halts(&lines), [halted("step", "install engine failed")]);
    let given_up = json!({
        "event": "release_taken_back", "at": NOW, "release": 1, "to": "nothing",
        "why": "disk", "answer": "No such file or directory (os error 2)"
    });
    assert_eq!(of("release_taken_back", &lines), [given_up]);
    assert_eq!(server.reports(), [(1, Ended::Stuck)]);
}

fn lose_the_manifest_of(server: &Server, release: u64) {
    let manifest = server.disk.home.join(format!("releases/{release}/manifest"));
    fs::remove_file(manifest).unwrap_or_else(|e| panic!("{e}"));
}

/// What is done is in the journal first: a disk that lost a release and takes no word of it either has nothing undone.
#[test]
fn nothing_is_undone_while_the_disk_takes_no_word_of_it() {
    let server = Server::new();
    server.issue(1, '1', None);
    let disk = Rc::new(Dying::default());
    let home = Home::open(&server.disk.home, disk.clone()).unwrap_or_else(|e| panic!("{e:?}"));
    let mut lines = Vec::new();
    let mut program = server.program_on(home, server.host(), &mut lines);
    turns!(program, 4);
    server.machine.borrow_mut().fails = BTreeMap::from([("install media", 1)]);
    server.issue(2, '2', Some(1));
    turns!(program, 2);
    lose_the_manifest_of(&server, 2);
    let asked = server.asked_of_the_machine();

    disk.is_dying.set(true);
    turns!(program, 2);
    assert_eq!(server.asked_of_the_machine(), asked);
    disk.is_dying.set(false);
    turns!(program, 2);
    drop(program);

    assert!(server.runs('1'));
    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::RolledBack)]);
    assert_eq!(
        halts(&lines),
        [
            halted("step", "install media failed"),
            halted("disk", "Input/output error (os error 5)")
        ]
    );
}
