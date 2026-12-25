//! How a release ended here, until the product heard it. The agent may stop once an ending is in its journal and before
//! it was told, and the product may offer that release no more: a newer one was issued since, or the customer is at work.
//! So every start says once how the last one ended, before it asks for another.

mod common;

use std::collections::BTreeMap;
use std::io;

use common::issued::{enrollment, stack};
use common::machine::Cut;
use common::server::{Server, BOTH};
use common::NOW;
use uwu_agent::{Ended, Turn};

/// The turns of a start that has nothing to tell, up to the end of the release it is offered: it brings its token, and
/// asks for the release before its images are brought and after.
const UNTIL_IT_ENDED: usize = 3;

/// A server whose first release ended, and whose agent stopped before anybody heard how.
fn stopped_before_it_told(server: &mut Server) {
    server.issue(1, '1', None);
    server.run(UNTIL_IT_ENDED);
    assert_eq!(server.reports(), []);
    server.office.borrow_mut().asked.clear();
}

fn asked(server: &Server) -> Vec<String> {
    server.office.borrow().asked.clone()
}

#[test]
fn an_ending_nobody_heard_is_said_at_the_next_start_before_a_newer_release_is_asked_for() {
    let mut server = Server::new();
    stopped_before_it_told(&mut server);
    server.issue(2, '2', Some(1));

    server.run(5);

    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::Healthy)]);
    assert_eq!(asked(&server), ["enroll", "report", "newest", "newest", "report"]);
}

/// The product would put it off for the customer's work, though it runs here.
#[test]
fn an_ending_nobody_heard_is_said_while_the_customer_is_at_work() {
    let mut server = Server::new();
    stopped_before_it_told(&mut server);
    server.office.borrow_mut().is_at_work = true;
    let done = server.asked_of_the_machine();

    server.run(3);

    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
    assert_eq!(asked(&server), ["enroll", "report", "newest"]);
    assert_eq!(server.asked_of_the_machine(), done);
}

#[test]
fn an_unhealthy_ending_nobody_heard_is_said_in_its_own_word() {
    let mut stuck = Server::new();
    stuck.machine.borrow_mut().sick.push(stack('1', &BOTH).leak());
    stopped_before_it_told(&mut stuck);
    stuck.run(2);
    assert_eq!(stuck.reports(), [(1, Ended::Stuck)]);

    let mut taken_back = Server::new();
    taken_back.issue(1, '1', None);
    taken_back.run(UNTIL_IT_ENDED + 1);
    taken_back.machine.borrow_mut().sick.push(stack('2', &BOTH).leak());
    taken_back.issue(2, '2', Some(1));
    // this start tells of the first once more
    taken_back.run(UNTIL_IT_ENDED + 1);
    assert_eq!(taken_back.reports(), [(1, Ended::Healthy)]);
    taken_back.run(2);
    assert_eq!(taken_back.reports(), [(1, Ended::Healthy), (2, Ended::RolledBack)]);
}

#[test]
fn an_ending_is_said_once_a_start_and_again_only_when_its_answer_was_lost() {
    let mut server = Server::new();
    stopped_before_it_told(&mut server);
    server.office.borrow_mut().lost = vec!["report"];

    server.run(5);

    assert_eq!(asked(&server), ["enroll", "report", "report", "newest", "newest"]);
}

/// A start asks for a release as soon as it has told what it had to: an operator who starts the agent again waits for
/// nothing.
#[test]
fn a_start_with_an_ending_to_tell_asks_for_the_newest_release_at_once() {
    let mut server = Server::new();
    stopped_before_it_told(&mut server);

    let mut program = server.program(io::sink());
    let waits = [(); 3].map(|()| match program.turn(|| NOW) {
        Ok(Turn::Again { wait_ms }) => wait_ms,
        other => panic!("{other:?}"),
    });

    assert_eq!(asked(&server), ["enroll", "report", "newest"]);
    assert_eq!(waits[..2], [0, 0]);
    assert!(waits[2] >= 150_000, "{waits:?}");
}

/// Nor does it say anything of that one until it ended, however its next step goes: the first word stands.
#[test]
fn a_start_with_a_release_half_applied_goes_on_with_it_and_says_nothing_of_the_one_before() {
    // how far the machine had got: its first install, after both images, and the first one on the way back
    for (is_sick, asks, ended) in [(false, 3, Ended::Healthy), (true, 8, Ended::RolledBack)] {
        let mut server = Server::new();
        server.issue(1, '1', None);
        server.run(UNTIL_IT_ENDED + 1);
        if is_sick {
            server.machine.borrow_mut().sick.push(stack('2', &BOTH).leak());
        }
        server.issue(2, '2', Some(1));
        let done = server.asked_of_the_machine() as u32;
        server.machine.borrow_mut().cuts.push(Cut::After(done + asks));
        assert!(!server.run(UNTIL_IT_ENDED + 1));
        assert_eq!(
            server.machine.borrow().asked.last().map(String::as_str),
            Some("install engine")
        );
        server.machine.borrow_mut().fails = BTreeMap::from([("install media", 1)]);
        server.office.borrow_mut().asked.clear();

        server.run(4);

        assert_eq!(asked(&server), ["enroll", "standing", "report", "newest"]);
        assert_eq!(server.reports(), [(1, Ended::Healthy), (2, ended)]);
    }
}

/// A server prepared again with no signer's key asks for no release, and tells of the one it had.
#[test]
fn a_host_with_no_signer_s_key_says_how_its_last_release_ended_and_then_only_where_it_stands() {
    let mut server = Server::new();
    stopped_before_it_told(&mut server);
    server.prepared = enrollment(None);

    server.run(4);

    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
    assert_eq!(asked(&server), ["enroll", "report", "standing", "standing"]);
    assert_eq!(server.said(r#""event":"no_signer""#), 1, "{:?}", server.said);
}
