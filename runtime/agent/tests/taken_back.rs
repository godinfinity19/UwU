//! A release left half applied under a generation that is over (ISSUES `W-323`): its authority is gone, so it is not
//! gone on with, and it does not stand in the way of the releases of the generation the host is under now. It is taken
//! back to the healthy release before it first, or, with none, left as it is and said.

mod common;

use std::collections::BTreeMap;
use std::fs;

use common::issued::{issue, manifest};
use common::machine::Cut;
use common::release;
use common::server::{with_media, Server};
use uwu_agent::{Ended, Generation, Manifest};

/// What the machine is asked before a release is begun: the images of its two components.
const FETCHES: u32 = 2;
/// What it is asked of one in full: two installs, two restarts and the health check.
const STEPS: u32 = 5;

/// A server that runs release 1, and goes down at `cut` (counted from the first step) with release 2 begun; then its
/// generation goes from 3 to 4, whose first release is number 3.
fn half_way(cut: fn(u32) -> Cut, step: u32) -> Server {
    let mut server = Server::new();
    server.issue(1, '1', None);
    assert!(server.run(4));
    let before = FETCHES + STEPS + FETCHES;
    server.machine.borrow_mut().cuts.push(cut(before + step));
    server.issue(2, '2', Some(1));
    assert!(!server.run(4));
    moved(&server, 3);
    server
}

/// The server is under generation 4 now, and its newest release is this one, which names no way back: the releases of
/// the generation before are not its own.
fn moved(server: &Server, sequence: u64) {
    let artifact = with_media('3');
    server.office.borrow_mut().generation = 4;
    let first = Manifest {
        generation: Generation(4),
        ..manifest(sequence, None, &artifact)
    };
    server.offer(&first, &artifact);
}

/// The whole line: the disk gave back all of it, so there is no answer of its to say.
fn taken_back(server: &Server, release: u64, to: &str) -> usize {
    server.said(&format!(
        r#"{{"event":"release_taken_back","at":{},"release":{release},"to":"{to}","why":"other_generation"}}"#,
        common::NOW
    ))
}

/// The whole line: nothing on this host was asked for, so nothing answered.
fn halted(server: &Server, why: &str) -> usize {
    server.said(&format!(
        r#"{{"event":"release_halted","at":{},"why":"{why}"}}"#,
        common::NOW
    ))
}

#[test]
fn it_goes_back_to_the_healthy_one_before_then_the_new_one_is_taken() {
    for step in 1..=STEPS {
        for cut in [Cut::Before as fn(u32) -> Cut, Cut::After] {
            let mut server = half_way(cut, step);

            assert!(server.run(1));
            assert!(server.runs('1'), "{:?}", cut(step));
            assert_eq!(taken_back(&server, 2, "healthy_release"), 1, "{:?}", server.said);

            assert!(server.run(5));
            assert!(server.runs('3'), "{:?}", cut(step));
            assert_eq!(
                server.reports(),
                [(1, Ended::Healthy), (2, Ended::RolledBack), (3, Ended::Healthy)]
            );
        }
    }
}

/// It is an end like any other, and the product keeps how every release it gave this server ended, whatever generation
/// is under way: it hears of this one before it is asked for those of the new generation.
#[test]
fn the_product_is_told_of_it_at_once() {
    let mut server = half_way(Cut::After, 2);
    server.office.borrow_mut().asked.clear();

    server.run(5);

    let asked = ["enroll", "report", "newest", "newest", "report"];
    assert_eq!(server.office.borrow().asked, asked);
    assert_eq!(
        server.reports(),
        [(1, Ended::Healthy), (2, Ended::RolledBack), (3, Ended::Healthy)]
    );
}

#[test]
fn it_goes_back_though_not_one_step_of_it_was_tried() {
    let mut server = half_way(Cut::Before, 1);
    let journal = server.disk.home.join("journal");
    let written = fs::read_to_string(&journal).unwrap_or_else(|e| panic!("{e}"));
    let begun = written.trim_end().rsplit_once('\n').map_or("", |(before, _)| before);
    assert!(
        begun.ends_with(&format!(" {}", release("2026.12.24-1").as_str())),
        "{written}"
    );
    fs::write(&journal, format!("{begun}\n")).unwrap_or_else(|e| panic!("{e}"));

    server.run(5);

    assert_eq!(taken_back(&server, 2, "healthy_release"), 1, "{:?}", server.said);
    assert_eq!(
        server.reports(),
        [(1, Ended::Healthy), (2, Ended::RolledBack), (3, Ended::Healthy)]
    );
}

#[test]
fn with_no_healthy_one_before_it_is_given_up_and_the_new_one_is_taken() {
    for step in 1..=STEPS {
        let mut server = Server::new();
        server.machine.borrow_mut().cuts.push(Cut::After(FETCHES + step));
        server.issue(1, '1', None);
        assert!(!server.run(3));
        moved(&server, 2);

        server.run(5);

        assert_eq!(taken_back(&server, 1, "nothing"), 1, "{:?}", server.said);
        assert!(server.runs('3'));
        assert_eq!(server.reports(), [(1, Ended::Stuck), (2, Ended::Healthy)]);
    }
}

/// The host goes down again on its way back, at every place it can.
#[test]
fn a_reboot_on_the_way_back_changes_nothing() {
    for step in 1..=STEPS {
        for cut in [Cut::Before as fn(u32) -> Cut, Cut::After] {
            let mut server = half_way(Cut::After, 2);
            let asked = server.asked_of_the_machine() as u32;
            server.machine.borrow_mut().cuts.push(cut(asked + step));

            server.run_until_it_stands(6);

            assert!(server.runs('3'), "{:?}", cut(step));
            assert_eq!(
                server.reports(),
                [(1, Ended::Healthy), (2, Ended::RolledBack), (3, Ended::Healthy)]
            );
            assert_eq!(server.disk.kept(), ["1", "3"]);
        }
    }
}

#[test]
fn a_way_back_that_fails_three_times_does_not_keep_the_new_one_out() {
    let mut server = half_way(Cut::After, 2);
    server.machine.borrow_mut().fails = BTreeMap::from([("restart engine", 3)]);

    server.run(8);

    assert_eq!(taken_back(&server, 2, "stuck"), 1, "{:?}", server.said);
    assert!(server.runs('3'));
    assert_eq!(
        server.reports(),
        [(1, Ended::Healthy), (2, Ended::Stuck), (3, Ended::Healthy)]
    );
}

/// A generation only goes up. One below the release's own is an answer to doubt, and nothing is undone on it.
#[test]
fn it_is_left_alone_while_the_product_names_an_older_generation() {
    let mut server = half_way(Cut::After, 2);
    server.office.borrow_mut().generation = 2;
    let asked = server.asked_of_the_machine();

    server.run(4);

    assert_eq!(server.asked_of_the_machine(), asked);
    assert_eq!(halted(&server, "other_generation"), 1, "{:?}", server.said);
    // it was begun, so it is not said to have been refused: it may still end
    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
}

/// What is kept on the disk under its number is not the release the journal says was begun: a person looks, and
/// nothing is undone by a release nobody began.
#[test]
fn it_is_taken_back_only_by_the_manifest_that_began_it() {
    let mut server = half_way(Cut::After, 2);
    let artifact = with_media('6');
    let other = issue(&manifest(2, Some(release("2026.12.24-1")), &artifact), &artifact);
    let kept = server.disk.home.join("releases/2");
    fs::write(kept.join("manifest"), &other.manifest).unwrap_or_else(|e| panic!("{e}"));
    fs::write(kept.join("signature"), &other.signature.0).unwrap_or_else(|e| panic!("{e}"));
    let asked = server.asked_of_the_machine();

    server.run(4);

    assert_eq!(server.asked_of_the_machine(), asked);
    assert_eq!(halted(&server, "unexplained_journal"), 1, "{:?}", server.said);
    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
}
