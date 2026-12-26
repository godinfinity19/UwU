//! What lies between a release that is offered and the first thing it changes on its host: its images are brought, which
//! may take minutes, and then the product is asked once more, since it alone knows whether work of the customer's began
//! meanwhile. Only a release offered again is begun, and once begun it is gone on with whatever work is under way.

mod common;

use std::collections::BTreeMap;

use common::issued::manifest;
use common::server::{with_media, Server};
use common::NOW;
use uwu_agent::{Ended, Manifest, Reason, Turn};

const HOUR_MS: u64 = 3_600_000;
const FETCHES: [&str; 2] = ["fetch engine", "fetch media"];

/// Release `sequence` of a server that had none, as long to be begun in as Rust Ops gives one.
fn issue_for_a_day(server: &Server, sequence: u64, version: char) {
    let artifact = with_media(version);
    let lasting = Manifest {
        expires_at_ms: server.machine.borrow().now_ms + 23 * HOUR_MS,
        ..manifest(sequence, None, &artifact)
    };
    server.offer(&lasting, &artifact);
}

/// Take a turn of one start of the agent on `$server`, the host's own clock at `$ms` past `NOW`.
macro_rules! turn_at {
    ($program:ident, $server:ident, $ms:expr) => {{
        $server.machine.borrow_mut().now_ms = NOW + $ms;
        $program.turn(|| NOW).unwrap_or_else(|e| panic!("{e}"))
    }};
}

#[test]
fn a_release_is_begun_when_it_is_offered_again_with_its_images_on_the_host() {
    let server = Server::new();
    server.issue(1, '1', None);
    let mut lines = Vec::new();
    let mut program = server.program(&mut lines);
    turn_at!(program, server, 0);

    let turn = turn_at!(program, server, 0);

    assert_eq!(server.machine.borrow().asked, FETCHES);
    assert_eq!(server.journal(), "");
    // the moment it was offered at is the one to use
    assert_eq!(turn, Turn::Again { wait_ms: 0 });

    turn_at!(program, server, 0);

    assert_eq!(
        server.machine.borrow().asked[FETCHES.len()..],
        [
            "install engine",
            "install media",
            "restart engine",
            "restart media",
            "health"
        ]
    );
    assert!(server.runs('1'));
    drop(program);
    let brought = format!(r#"{{"event":"release_brought","at":{NOW},"release":1}}"#);
    let said = String::from_utf8_lossy(&lines);
    assert_eq!(said.matches(&brought).count(), 1, "{said}");
}

#[test]
fn work_that_began_while_its_images_came_is_waited_for() {
    let server = Server::new();
    server.issue(1, '1', None);
    let mut program = server.program(std::io::sink());
    turn_at!(program, server, 0);
    turn_at!(program, server, 0);
    server.office.borrow_mut().is_at_work = true;

    for _ in 0..20 {
        turn_at!(program, server, 0);
    }

    assert_eq!(server.machine.borrow().asked, FETCHES);
    assert_eq!(server.journal(), "");
    server.office.borrow_mut().is_at_work = false;
    turn_at!(program, server, 0);
    // begun with the images it brought before the wait
    assert!(server.runs('1'));
    assert_eq!(server.asked_of_the_machine(), FETCHES.len() + 5);
}

#[test]
fn a_newer_release_that_took_its_place_has_its_own_images_brought_first() {
    let mut server = Server::new();
    server.issue(1, '1', None);
    let mut program = server.program(std::io::sink());
    turn_at!(program, server, 0);
    turn_at!(program, server, 0);
    server.issue(2, '2', None);

    turn_at!(program, server, 0);

    assert_eq!(server.machine.borrow().asked, [FETCHES, FETCHES].concat());
    drop(program);
    server.run(4);
    assert!(server.runs('2'));
    assert_eq!(server.reports(), [(2, Ended::Healthy)]);
    assert_eq!(server.disk.kept(), ["2"]);
}

/// Its containers may be half made anew: waiting for a quiet moment would leave the customer with that.
#[test]
fn one_that_was_begun_is_gone_on_with_whatever_work_is_under_way() {
    let server = Server::new();
    server.machine.borrow_mut().fails = BTreeMap::from([("restart engine", 2)]);
    server.issue(1, '1', None);
    let mut program = server.program(std::io::sink());
    for _ in 0..3 {
        turn_at!(program, server, 0);
    }
    server.office.borrow_mut().is_at_work = true;

    for _ in 0..3 {
        turn_at!(program, server, 0);
    }

    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
    assert_eq!(
        server.office.borrow().asked,
        ["enroll", "newest", "newest", "standing", "standing", "report"]
    );
}

/// A registry that is away for a while ends no release; an image nobody has does not hold the server until tomorrow.
#[test]
fn images_that_do_not_come_are_asked_for_again_for_an_hour() {
    let mut server = Server::new();
    server.machine.borrow_mut().fails = BTreeMap::from([("fetch media", 99)]);
    issue_for_a_day(&server, 1, '1');
    let mut lines = Vec::new();
    let mut program = server.program(&mut lines);
    turn_at!(program, server, 0);
    for ms in [0, 60_000, HOUR_MS - 1] {
        assert_ne!(turn_at!(program, server, ms), Turn::Again { wait_ms: 0 }, "{ms}");
    }

    turn_at!(program, server, HOUR_MS);
    turn_at!(program, server, HOUR_MS);

    assert_eq!(server.reports(), [(1, Ended::Refused(Reason::NoImages))]);
    // four tries of both, and nothing of the host's was ever touched
    assert_eq!(server.machine.borrow().asked, FETCHES.repeat(4));
    assert_eq!(server.journal(), "");
    drop(program);
    let said = String::from_utf8_lossy(&lines);
    let halted = format!(r#"{{"event":"release_halted","at":{NOW},"why":"images","answer":"fetch media failed"}}"#);
    assert_eq!(said.matches(&halted).count(), 1, "{said}");

    server.machine.borrow_mut().fails.clear();
    issue_for_a_day(&server, 2, '2');
    server.run(4);
    assert!(server.runs('2'));
}

#[test]
fn images_that_come_at_last_are_begun_with() {
    let server = Server::new();
    server.machine.borrow_mut().fails = BTreeMap::from([("fetch engine", 2)]);
    issue_for_a_day(&server, 1, '1');
    let mut program = server.program(std::io::sink());
    turn_at!(program, server, 0);
    for ms in [0, 60_000, HOUR_MS + 60_000, HOUR_MS + 60_000, HOUR_MS + 60_000] {
        turn_at!(program, server, ms);
    }

    assert!(server.runs('1'));
    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
}

/// The hour is each release's own: the images of one that took another's place were never asked for before.
#[test]
fn a_release_s_hour_begins_with_its_own_first_try() {
    let server = Server::new();
    server.machine.borrow_mut().fails = BTreeMap::from([("fetch engine", 99)]);
    issue_for_a_day(&server, 1, '1');
    let mut program = server.program(std::io::sink());
    turn_at!(program, server, 0);
    turn_at!(program, server, 0);
    issue_for_a_day(&server, 2, '2');
    turn_at!(program, server, HOUR_MS / 2);

    turn_at!(program, server, HOUR_MS);
    turn_at!(program, server, HOUR_MS);
    assert_eq!(server.reports(), []);

    turn_at!(program, server, HOUR_MS + HOUR_MS / 2);
    turn_at!(program, server, HOUR_MS + HOUR_MS / 2);
    assert_eq!(server.reports(), [(2, Ended::Refused(Reason::NoImages))]);
}

/// Two tries with hours between them in which nothing was asked for, since the customer was at work or the product could
/// not be heard, say nothing of a registry.
#[test]
fn hours_in_which_no_image_is_asked_for_are_not_the_registry_s() {
    let nothing_is_offered: [fn(&Server); 2] = [
        |server| server.office.borrow_mut().is_at_work = true,
        |server| server.office.borrow_mut().lost = vec!["newest"; 3],
    ];
    for (nth, begins) in nothing_is_offered.iter().enumerate() {
        let server = Server::new();
        server.machine.borrow_mut().fails = BTreeMap::from([("fetch engine", 2)]);
        issue_for_a_day(&server, 1, '1');
        let mut program = server.program(std::io::sink());
        turn_at!(program, server, 0);
        turn_at!(program, server, 0);
        begins(&server);
        for ms in [HOUR_MS / 2, HOUR_MS, 2 * HOUR_MS] {
            turn_at!(program, server, ms);
        }
        server.office.borrow_mut().is_at_work = false;

        for _ in 0..5 {
            turn_at!(program, server, 2 * HOUR_MS);
        }

        assert_eq!(server.reports(), [(1, Ended::Healthy)], "{nth}");
    }
}

/// Only images that do not come end a release so: a disk that fails is this host's own to mend, and its log says it.
#[test]
fn a_disk_that_keeps_no_release_is_never_taken_for_images_that_do_not_come() {
    let server = Server::new();
    std::fs::write(server.disk.home.join("releases"), "").unwrap_or_else(|e| panic!("{e}"));
    issue_for_a_day(&server, 1, '1');
    let mut lines = Vec::new();
    let mut program = server.program(&mut lines);
    for ms in [0, 0, HOUR_MS, 2 * HOUR_MS] {
        turn_at!(program, server, ms);
    }

    assert_eq!(server.reports(), []);
    assert_eq!(server.asked_of_the_machine(), 0);
    drop(program);
    let said = String::from_utf8_lossy(&lines);
    assert!(said.contains(r#""why":"disk""#), "{said}");
}
