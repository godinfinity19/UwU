//! A release's way through the program: heard of from the product, checked against the key the host was brought at its
//! first boot, applied on the machine, and reported. The crypto is real; the product and the machine are in memory, and
//! the machine goes down wherever a test says.

mod common;

use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;
use std::rc::Rc;
use std::time::Duration;

use common::issued::{enrollment, issue, manifest, sign, signer_hex, stack, Issued};
use common::machine::{Cut, Disk};
use common::program::{Recorded, ROOT_S_UNITS};
use common::server::{with_media, Door, Office, Server};
use common::{release, NOW};
use uwu_agent::{
    now_ms, Action, Component, Durable, Ended, Generation, Home, Manifest, Prepared, Program, Reason, ServerId,
    Systemd, Version,
};

/// The images of a server's first release are two asks of its machine, and its engine's install the third.
const ONCE_THE_ENGINE_IS_INSTALLED: Cut = Cut::After(3);

#[test]
fn a_host_that_is_let_in_applies_the_newest_release_and_reports_it_once() {
    let mut server = Server::new();
    server.issue(1, '1', None);

    server.run(6);

    assert!(server.runs('1'));
    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
    assert_eq!(
        server.office.borrow().asked,
        ["enroll", "newest", "newest", "report", "newest", "newest"]
    );
    assert_eq!(server.said(r#""event":"release","#), 1, "{:?}", server.said);

    server.issue(2, '2', Some(1));
    server.run(5);

    assert!(server.runs('2'));
    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::Healthy)]);
}

#[test]
fn an_unhealthy_release_goes_back_to_the_one_before_and_says_so() {
    let mut server = Server::new();
    server.issue(1, '1', None);
    server.run(4);
    let sick: &'static [u8] = with_media('2').leak();
    server.machine.borrow_mut().sick.push(sick);
    server.issue(2, '2', Some(1));

    server.run(5);

    assert!(server.runs('1'));
    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::RolledBack)]);
}

/// Images may take twenty minutes to come: the line a release ends in is what says when it did.
#[test]
fn a_release_is_said_to_end_when_it_did_and_not_when_it_was_offered() {
    let server = Server::new();
    server.issue(1, '1', None);
    let mut lines = Vec::new();
    // each thing asked of the machine takes a second
    let clock = || NOW + 1_000 * server.asked_of_the_machine() as u64;

    let mut program = server.program(&mut lines);
    for _ in 0..3 {
        program.turn(clock).unwrap_or_else(|e| panic!("{e}"));
    }
    drop(program);

    let said = String::from_utf8_lossy(&lines);
    assert!(clock() > NOW);
    let ended = format!(
        r#"{{"event":"release","at":{},"release":1,"ended":"healthy"}}"#,
        clock()
    );
    assert!(said.contains(&ended), "{said}");
}

#[test]
fn a_release_that_cannot_be_taken_back_is_reported_stuck() {
    let mut server = Server::new();
    server.machine.borrow_mut().sick.push(with_media('1').leak());
    server.issue(1, '1', None);

    server.run(4);

    assert_eq!(server.reports(), [(1, Ended::Stuck)]);
}

/// Every place the host can go down, before each thing asked of it and after it: the next start goes on, and the
/// server and the product end the same.
#[test]
fn a_reboot_at_every_step_ends_as_if_there_had_been_none() {
    let release_is_sick = [false, true];
    for is_sick in release_is_sick {
        let last_step = {
            let server = after_a_second_release(is_sick, &[]);
            server.asked_of_the_machine()
        };
        assert!(last_step >= 10, "{last_step}");
        for step in 1..=last_step as u32 {
            for cut in [Cut::Before(step), Cut::After(step)] {
                let server = after_a_second_release(is_sick, &[cut]);

                assert!(server.runs(if is_sick { '1' } else { '2' }), "{cut:?}");
                let second = if is_sick { Ended::RolledBack } else { Ended::Healthy };
                assert_eq!(server.reports(), [(1, Ended::Healthy), (2, second)], "{cut:?}");
            }
        }
    }
}

fn after_a_second_release(is_sick: bool, cuts: &[Cut]) -> Server {
    let mut server = Server::new();
    server.machine.borrow_mut().cuts = cuts.to_vec();
    server.issue(1, '1', None);
    server.run_until_it_stands(4);
    if is_sick {
        server.machine.borrow_mut().sick.push(with_media('2').leak());
    }
    server.issue(2, '2', Some(1));
    server.run_until_it_stands(5);
    server
}

#[test]
fn a_release_left_half_applied_is_finished_before_a_newer_one_is_begun() {
    let mut server = Server::new();
    server.machine.borrow_mut().cuts.push(ONCE_THE_ENGINE_IS_INSTALLED);
    server.issue(1, '1', None);
    assert!(!server.run(3));
    // meanwhile a newer one is issued
    server.issue(2, '2', Some(1));

    server.run(5);

    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::Healthy)]);
    assert!(server.runs('2'));
}

#[test]
fn a_release_left_half_applied_is_finished_though_the_product_has_nothing_more_to_say_of_it() {
    let mut server = Server::new();
    server.machine.borrow_mut().cuts.push(ONCE_THE_ENGINE_IS_INSTALLED);
    server.issue(1, '1', None);
    assert!(!server.run(3));
    server.office.borrow_mut().newest = None;

    server.run(2);

    assert!(server.runs('1'));
    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
}

#[test]
fn a_report_whose_answer_was_lost_is_sent_again_and_the_release_is_not_applied_twice() {
    let mut server = Server::new();
    server.office.borrow_mut().lost = vec!["report", "report"];
    server.issue(1, '1', None);
    server.run(6);
    assert_eq!(server.asked_of_the_machine(), 7);
    assert_eq!(
        server.office.borrow().asked,
        ["enroll", "newest", "newest", "report", "report", "report"]
    );
}

#[test]
fn a_step_that_fails_is_tried_again_after_a_wait() {
    let mut server = Server::new();
    server.machine.borrow_mut().fails = BTreeMap::from([("install media", 2)]);
    server.issue(1, '1', None);

    server.run(6);

    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
    assert_eq!(
        server.office.borrow().asked,
        ["enroll", "newest", "newest", "standing", "standing", "report"]
    );
    assert_eq!(server.said(r#""event":"release_halted""#), 1, "{:?}", server.said);
}

/// What is not this host's to apply. Nothing is asked of the machine and nothing is kept; the product is told why, under
/// the number it offered the release by, and the next one is taken.
#[test]
fn a_release_that_is_not_this_host_s_runs_nothing_and_the_product_is_told_why() {
    let artifact = with_media('2');
    let second = || manifest(2, Some(release("2026.12.24-1")), &artifact);
    let another_server =
        || ServerId::parse("00000000-0000-4000-8000-000000000001").unwrap_or_else(|_| panic!("not a server id"));
    let forged = |text: &str, by: &str| {
        let mut issued = issue(&second(), &artifact);
        let changed = String::from_utf8_lossy(&issued.manifest).replacen(text, by, 1);
        assert_ne!(changed.as_bytes(), issued.manifest, "{text}");
        issued.manifest = changed.into_bytes();
        issued
    };
    let mut other_signature = issue(&second(), &artifact);
    other_signature.signature.0[7] ^= 1;
    let cases: Vec<(Reason, Issued)> = vec![
        (Reason::Unsigned, other_signature),
        (Reason::Unsigned, forged("restart engine", "restart media")),
        (
            Reason::OtherArtifact,
            Issued {
                artifact: with_media('6'),
                ..issue(&second(), &artifact)
            },
        ),
        (
            Reason::OtherArtifact,
            Issued {
                artifact: Vec::new(),
                ..issue(&second(), &artifact)
            },
        ),
        (
            Reason::OtherServer,
            issue(
                &Manifest {
                    target: another_server(),
                    ..second()
                },
                &artifact,
            ),
        ),
        (
            Reason::OtherGeneration,
            issue(
                &Manifest {
                    generation: Generation(2),
                    ..second()
                },
                &artifact,
            ),
        ),
        (
            Reason::OtherGeneration,
            issue(
                &Manifest {
                    generation: Generation(4),
                    ..second()
                },
                &artifact,
            ),
        ),
        (Reason::Superseded, issue(&manifest(0, None, &artifact), &artifact)),
        (
            Reason::Expired,
            issue(
                &Manifest {
                    expires_at_ms: NOW,
                    ..second()
                },
                &artifact,
            ),
        ),
        (
            Reason::ValidTooLong,
            issue(
                &Manifest {
                    expires_at_ms: NOW + 86_400_001,
                    ..second()
                },
                &artifact,
            ),
        ),
        (
            Reason::NoWayBack,
            issue(&manifest(2, Some(release("2026.12.24-0")), &artifact), &artifact),
        ),
        (
            Reason::Incompatible,
            issue(
                &Manifest {
                    agent: uwu_agent::Compat {
                        from: Version(9, 0, 0),
                        below: None,
                    },
                    ..second()
                },
                &artifact,
            ),
        ),
    ];
    for (why, issued) in cases {
        let mut server = Server::new();
        server.issue(1, '1', None);
        server.run(4);
        let asked = server.asked_of_the_machine();
        server.office.borrow_mut().newest = Some((2, issued));

        server.run(4);

        assert_eq!(server.asked_of_the_machine(), asked, "{why:?}");
        assert!(server.runs('1'), "{why:?}");
        assert_eq!(server.disk.kept(), ["1"], "{why:?}");
        assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::Refused(why))]);
        let line = format!(
            r#"{{"event":"release","at":{NOW},"release":2,"ended":"refused","why":"{}"}}"#,
            why.word()
        );
        assert_eq!(server.said(&line), 1, "{why:?}: {:?}", server.said);

        server.issue(3, '3', Some(1));
        server.run(4);

        assert!(server.runs('3'), "{why:?}");
    }
}

/// A number the signer used twice: what ended under it is another release, and this one is not told to have ended so.
#[test]
fn another_release_under_a_number_that_ended_is_not_told_to_have_ended_as_the_first_did() {
    let server = Server::new();
    server.issue(1, '1', None);
    let mut program = server.program(io::sink());
    let mut turns = |number: usize| {
        for _ in 0..number {
            program.turn(|| NOW).unwrap_or_else(|e| panic!("{e}"));
        }
    };
    turns(4);
    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
    server.office.borrow_mut().reports.clear();
    server.issue(1, '2', None);

    turns(2);

    assert!(server.runs('1'));
    assert_eq!(server.reports(), [(1, Ended::Refused(Reason::UnexplainedJournal))]);
}

/// Its disk filled up before a word of the release was written down, so the last ending in the journal is the one's
/// before it.
#[test]
fn a_release_that_could_not_be_noted_down_is_not_told_to_have_ended_as_the_one_before_it_did() {
    let server = Server::new();
    server.issue(1, '1', None);
    let disk = Rc::new(Filling::default());
    let home = Home::open(&server.disk.home, disk.clone()).unwrap_or_else(|e| panic!("{e:?}"));
    let mut lines = Vec::new();
    let mut program = server.program_on(home, server.host(), &mut lines);
    let mut turns = |number: usize| {
        for _ in 0..number {
            program.turn(|| NOW).unwrap_or_else(|e| panic!("{e}"));
        }
    };
    turns(4);
    server.issue(2, '2', Some(1));
    turns(1);
    disk.is_full.set(true);

    turns(2);

    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
    disk.is_full.set(false);
    turns(2);
    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::Healthy)]);
    let said = String::from_utf8_lossy(&lines);
    assert_eq!(said.matches(r#""why":"disk""#).count(), 1, "{said}");
}

/// A disk that keeps nothing more while it is full.
#[derive(Debug, Default)]
struct Filling {
    is_full: Cell<bool>,
}

impl Durable for Filling {
    fn sync_file(&self, _: &fs::File) -> io::Result<()> {
        self.kept()
    }

    fn sync_folder(&self, _: &Path) -> io::Result<()> {
        self.kept()
    }
}

impl Filling {
    fn kept(&self) -> io::Result<()> {
        if self.is_full.get() {
            Err(io::ErrorKind::StorageFull.into())
        } else {
            Ok(())
        }
    }
}

/// A release this program cannot read is most of all one a newer signer issued: it has no number of its own to be told
/// by. And a journal nobody can explain keeps every release out until a person looks.
#[test]
fn a_release_that_cannot_be_read_or_begun_is_told_by_the_number_it_was_offered_by() {
    let artifact = with_media('2');
    let unreadable = sign(b"uwu-release 2\n".to_vec(), &artifact);
    let good = issue(&manifest(2, Some(release("2026.12.24-1")), &artifact), &artifact);
    for (why, journal, issued) in [
        (Reason::Malformed, "", unreadable),
        (Reason::UnexplainedJournal, "healthy r9\n", good),
    ] {
        let mut server = Server::new();
        server.issue(1, '1', None);
        server.run(4);
        let asked = server.asked_of_the_machine();
        let path = server.disk.home.join("journal");
        let kept = fs::read_to_string(&path).unwrap_or_else(|e| panic!("{e}"));
        fs::write(&path, kept + journal).unwrap_or_else(|e| panic!("{e}"));
        server.office.borrow_mut().newest = Some((2, issued));

        server.run(4);

        assert_eq!(server.asked_of_the_machine(), asked, "{why:?}");
        assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::Refused(why))]);
    }
}

#[test]
fn a_host_that_was_brought_no_signer_s_key_applies_nothing_and_says_so() {
    let mut server = Server::prepared_with(&enrollment(None));
    server.issue(1, '1', None);

    server.run(4);

    assert_eq!(server.asked_of_the_machine(), 0);
    assert_eq!(
        server.office.borrow().asked,
        ["enroll", "standing", "standing", "standing"]
    );
    assert_eq!(server.said(r#""event":"no_signer""#), 1, "{:?}", server.said);
}

#[test]
fn a_host_that_was_turned_away_applies_nothing_more_and_ends() {
    let mut server = Server::new();
    server.machine.borrow_mut().cuts.push(ONCE_THE_ENGINE_IS_INSTALLED);
    server.issue(1, '1', None);
    assert!(!server.run(3));
    let asked = server.asked_of_the_machine();
    server.office.borrow_mut().turned_away = true;

    assert!(server.run(3));

    assert_eq!(server.asked_of_the_machine(), asked);
    assert_eq!(server.reports(), []);
}

/// On a real host's service manager, stood in for by a recorded `systemctl`: whatever a release says, what is run is
/// one of twelve requests by a fixed name. A manifest that names anything else is not one, though its signer signed it.
#[test]
fn the_agent_runs_nothing_but_the_fixed_units_whatever_the_release_says() {
    let artifact = stack('1', &Component::ALL);
    let all = Component::ALL.into_iter();
    let whole = Manifest {
        actions: all.flat_map(|c| [Action::Install(c), Action::Restart(c)]).collect(),
        ..manifest(1, None, &artifact)
    };
    let with_last_line = |line: &str| {
        let text = String::from_utf8_lossy(&whole.canonical_bytes()).replace("restart vault-runtime", line);
        sign(text.into_bytes(), &artifact)
    };
    let offered = [
        with_last_line("restart ssh.service"),
        with_last_line("restart engine; reboot"),
        with_last_line("install ../../etc/cron.d/x"),
        with_last_line("run /bin/sh -c id"),
        with_last_line("restart vault-runtime\nstop engine"),
        issue(&whole, &artifact),
    ];
    let home = Disk::new();
    let systemctl = Recorded::new(&home.home, "systemctl", ROOT_S_UNITS);
    for folder in ["stacks", "told"] {
        fs::create_dir(home.home.join(folder)).unwrap_or_else(|e| panic!("{folder}: {e}"));
    }
    let office = Rc::new(RefCell::new(Office {
        generation: 3,
        ..Office::default()
    }));
    let host = Systemd {
        systemctl: systemctl.program.clone(),
        stacks: home.home.join("stacks"),
        ..Systemd::new(home.home.clone(), Duration::ZERO)
    };
    let prepared = enrollment(Some(&signer_hex()));
    let prepared = Prepared::read(prepared.as_bytes()).unwrap_or_else(|_| panic!("not prepared"));
    let mut program = Program::new(prepared, Door(office.clone()), home.open(), host, io::sink());
    let expires = now_ms() + 3_600_000;
    let mut asked = Vec::new();
    for (number, mut issued) in (1..).zip(offered) {
        // this host reads a clock of its own
        let text = String::from_utf8_lossy(&issued.manifest).replace(
            &format!("expires {}", whole.expires_at_ms),
            &format!("expires {expires}"),
        );
        issued = sign(text.into_bytes(), &issued.artifact);
        office.borrow_mut().newest = Some((number, issued));
        for _ in 0..4 {
            program.turn(|| NOW).unwrap_or_else(|e| panic!("{e}"));
        }
        let mut requests = systemctl.asked();
        // looks, which change nothing and which the host's rule says nothing of
        requests.retain(|line| !line.contains(" list-jobs ") && !line.contains(" is-active "));
        asked.push(requests);
    }

    let ran = asked.pop().unwrap_or_default();
    assert!(asked.iter().all(Vec::is_empty), "{asked:?}");
    let refused = [1, 2, 3, 4, 5].map(|number| (number, Ended::Refused(Reason::Malformed)));
    assert_eq!(office.borrow().reports, BTreeMap::from(refused));
    let ask = |verb: &str, component: Component| format!("--no-ask-password {verb}@{}.service", component.name());
    let fetches = Component::ALL.map(|component| ask("start uwu-fetch", component));
    let steps = Component::ALL
        .map(|component| {
            ["start uwu-fetch", "start uwu-install", "restart uwu-component"].map(|verb| ask(verb, component))
        })
        .concat();
    assert_eq!(ran, [&fetches[..], &steps].concat());
}
