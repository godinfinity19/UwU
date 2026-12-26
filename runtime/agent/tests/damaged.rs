//! A release a power cut left half applied, whose files the disk does not give back as they were kept. Nobody would
//! bring it again, since the product is asked for no release while one is half applied: it is taken back by what the
//! journal says of it, the product hears how it ended, and the next one is taken.

mod common;

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io;
use std::path::Path;

use common::issued::manifest;
use common::machine::Cut;
use common::platter::Reached;
use common::server::{with_media, Server};
use common::{release, NOW};
use serde_json::{json, Value};
use uwu_agent::{Action, Component, Durable, Ended, Manifest};

/// What a release is kept as, in the order it is read again.
const FILES: [&str; 3] = ["manifest", "signature", "artifact"];
/// What the machine is asked for one release: the images of its two components, then two installs, two restarts and the
/// health check.
const FETCHES: u32 = 2;
const STEPS: u32 = 5;
/// The first and the last of them in the release that is left half applied, after the one before it.
const FIRST_STEP: u32 = FETCHES + STEPS + FETCHES + 1;
const HEALTH_CHECK: u32 = FIRST_STEP + STEPS - 1;
/// The turns of a start that takes a release back at once, and says so.
const ITS_END: usize = 2;
/// Those of a start that takes the next one: it brings its token, says again how the last one ended, asks for the new one
/// before its images are brought and after, and says how it ended.
const THE_NEXT_ONE: usize = 5;

const NONE: Reached = |_| false;
const ALL: Reached = |_| true;

/// What the disk has where it kept a file.
#[derive(Clone, Copy, Debug)]
enum Harm {
    Gone,
    OtherBytes,
    /// Every read of it fails, as over a bad sector.
    Unreadable,
}

const HARMS: [Harm; 3] = [Harm::Gone, Harm::OtherBytes, Harm::Unreadable];

/// A server that runs release 1, and went down at `cut` with release 2 begun, which goes back to it.
fn half_applied(cut: Cut) -> Server {
    let mut server = Server::new();
    server.issue(1, '1', None);
    assert!(server.run(4));
    server.machine.borrow_mut().cuts.push(cut);
    server.issue(2, '2', Some(1));
    assert!(!server.run(4));
    server
}

/// The same with nothing before release 2.
fn half_applied_first() -> Server {
    let mut server = Server::new();
    server.machine.borrow_mut().cuts.push(Cut::After(FETCHES + 1));
    server.issue(2, '2', None);
    assert!(!server.run(3));
    server
}

/// Harm a kept file of release 2, so that no power cut brings it back.
fn harm(server: &Server, file: &str, how: Harm) {
    let folder = server.disk.home.join("releases/2");
    let path = folder.join(file);
    let harmed = match how {
        Harm::Gone => fs::remove_file(&path),
        Harm::OtherBytes => write_and_keep(server, &path),
        Harm::Unreadable => fs::remove_file(&path).and_then(|()| fs::create_dir(&path)),
    };
    harmed
        .and_then(|()| server.disk.platter.sync_folder(&folder))
        .unwrap_or_else(|e| panic!("{file} {how:?}: {e}"));
}

fn write_and_keep(server: &Server, path: &Path) -> io::Result<()> {
    fs::write(path, b"uwu-stack 1\n")?;
    server.disk.platter.sync_file(&File::open(path)?)
}

fn went_back(server: &Server) {
    assert!(server.runs('1'), "{:?}", server.said);
    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::RolledBack)]);
}

/// Release 3 is offered, and ends as if release 2 had never been in its way.
fn the_next_one_is_taken(server: &mut Server, back: Option<u64>) {
    server.issue(3, '3', back);
    assert!(server.run(THE_NEXT_ONE));
    assert!(server.runs('3'), "{:?}", server.said);
    assert_eq!(server.reports().last(), Some(&(3, Ended::Healthy)));
}

#[test]
fn it_is_taken_back_and_the_next_one_is_taken() {
    for file in FILES {
        for how in HARMS {
            for step in FIRST_STEP..HEALTH_CHECK {
                let mut server = half_applied(Cut::After(step));
                harm(&server, file, how);

                assert!(server.run(ITS_END));

                went_back(&server);
                the_next_one_is_taken(&mut server, Some(1));
            }
        }
    }
}

#[test]
fn with_no_healthy_one_before_it_is_given_up_and_the_next_one_is_taken() {
    for file in FILES {
        for how in HARMS {
            let mut server = half_applied_first();
            harm(&server, file, how);

            assert!(server.run(ITS_END));

            assert_eq!(server.reports(), [(2, Ended::Stuck)], "{file} {how:?}");
            the_next_one_is_taken(&mut server, None);
        }
    }
}

/// The host goes down once more in the middle of that way back, whatever it asks of the machine then.
#[test]
fn a_host_that_goes_down_at_any_step_back_gets_there() {
    for file in FILES {
        for nth in 1.. {
            let mut server = half_applied(Cut::After(FIRST_STEP));
            harm(&server, file, Harm::Gone);
            let asked = server.asked_of_the_machine() as u32;
            let cuts = [Cut::Before(asked + nth), Cut::After(asked + nth + 1)];
            server.machine.borrow_mut().cuts.extend(cuts);

            let stood = server.run(ITS_END);
            server.run_until_it_stands(ITS_END);

            went_back(&server);
            if stood {
                assert!(nth >= STEPS, "{nth}");
                break;
            }
        }
    }
}

/// And at any line of its journal, whatever the kernel had written by itself of the names changed since.
#[test]
fn a_power_cut_at_any_write_on_its_way_back_changes_nothing() {
    for file in FILES {
        for reached in [NONE, ALL] {
            for syncs in 0.. {
                let mut server = half_applied(Cut::After(FIRST_STEP));
                harm(&server, file, Harm::Gone);
                server.disk.platter.lasts.set(Some(syncs));
                server.disk.platter.reached.set(Some(reached));

                let stood = server.run(ITS_END);
                server.run_until_it_stands(ITS_END);

                went_back(&server);
                if stood {
                    assert!(syncs > 2, "{syncs}");
                    break;
                }
            }
        }
    }
}

/// All its steps are done, and only the host's answer is still to come: nothing of the artifact is needed for that.
#[test]
fn an_artifact_none_of_its_steps_needs_any_more_is_not_missed() {
    for how in HARMS {
        let mut server = half_applied(Cut::Before(HEALTH_CHECK));
        harm(&server, "artifact", how);

        assert!(server.run(ITS_END));

        assert!(server.runs('2'), "{how:?}: {:?}", server.said);
        assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::Healthy)]);
    }
}

/// Nobody can say what it did to the host then: every component is installed before one of them starts.
#[test]
fn all_there_is_on_the_host_goes_back_when_its_manifest_is_lost() {
    let mut server = half_applied(Cut::After(FIRST_STEP));
    harm(&server, "manifest", Harm::Gone);
    let before = server.asked_of_the_machine();

    assert!(server.run(ITS_END));

    went_back(&server);
    let asked = server.machine.borrow().asked[before..].to_vec();
    let of_each = |what: &str| ["engine", "media", "vault-runtime"].map(|component| format!("{what} {component}"));
    let all_of_it = [&of_each("install")[..], &of_each("restart"), &["health".to_owned()]].concat();
    assert_eq!(asked, all_of_it);
}

/// While the disk has its manifest, which says what it did to the host.
#[test]
fn a_component_it_never_touched_is_left_at_its_work() {
    let mut server = Server::new();
    server.issue(1, '1', None);
    assert!(server.run(4));
    let artifact = with_media('2');
    let of_the_media_service = Manifest {
        actions: vec![Action::Install(Component::Media), Action::Restart(Component::Media)],
        ..manifest(2, Some(release("2026.12.24-1")), &artifact)
    };
    let fetched_and_installed = server.asked_of_the_machine() as u32 + 2;
    server.machine.borrow_mut().cuts.push(Cut::After(fetched_and_installed));
    server.offer(&of_the_media_service, &artifact);
    assert!(!server.run(4));
    harm(&server, "artifact", Harm::Gone);
    let before = server.asked_of_the_machine();

    assert!(server.run(ITS_END));

    went_back(&server);
    let asked = server.machine.borrow().asked[before..].to_vec();
    assert_eq!(asked, ["install media", "restart media", "health"]);
}

/// It had failed, and was being taken back when the power went.
#[test]
fn one_that_was_going_back_already_gets_there_without_its_manifest() {
    let mut server = Server::new();
    server.issue(1, '1', None);
    assert!(server.run(4));
    server.machine.borrow_mut().sick.push(with_media('2').leak());
    server.machine.borrow_mut().cuts.push(Cut::After(HEALTH_CHECK + 1));
    server.issue(2, '2', Some(1));
    assert!(!server.run(4));
    harm(&server, "manifest", Harm::Gone);

    assert!(server.run(ITS_END));

    went_back(&server);
}

#[test]
fn a_way_back_that_fails_three_times_does_not_keep_the_next_one_out() {
    let mut server = half_applied(Cut::After(FIRST_STEP));
    harm(&server, "manifest", Harm::Gone);
    server.machine.borrow_mut().fails = BTreeMap::from([("restart engine", 3)]);

    assert!(server.run(4));

    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::Stuck)]);
    the_next_one_is_taken(&mut server, Some(1));
}

/// Which of its files the disk lost, as far as the agent can tell, and the disk's own words where it had any.
#[test]
fn the_log_says_what_the_disk_did_not_give_back() {
    let gone = json!("No such file or directory (os error 2)");
    let unreadable = json!("Is a directory (os error 21)");
    let cases = [
        ("manifest", Harm::Gone, "disk", Some(&gone)),
        ("manifest", Harm::OtherBytes, "unsigned", None),
        ("manifest", Harm::Unreadable, "disk", Some(&unreadable)),
        ("signature", Harm::Gone, "disk", Some(&gone)),
        ("signature", Harm::OtherBytes, "unsigned", None),
        ("signature", Harm::Unreadable, "disk", Some(&unreadable)),
        ("artifact", Harm::Gone, "other_artifact", None),
        ("artifact", Harm::OtherBytes, "other_artifact", None),
        ("artifact", Harm::Unreadable, "disk", Some(&unreadable)),
    ];
    for (file, how, why, answer) in cases {
        let mut server = half_applied(Cut::After(FIRST_STEP));
        harm(&server, file, how);
        server.said.clear();

        assert!(server.run(ITS_END));

        let mut line = json!({
            "event": "release_taken_back", "at": NOW, "release": 2, "to": "healthy_release", "why": why
        });
        if let Some(answer) = answer {
            line["answer"] = answer.clone();
        }
        let of_a_release: Vec<Value> = server
            .said
            .iter()
            .map(|line| serde_json::from_str::<Value>(line).unwrap_or_else(|e| panic!("{line}: {e}")))
            .filter(|line| {
                line["event"]
                    .as_str()
                    .is_some_and(|event| event.starts_with("release_"))
            })
            .collect();
        assert_eq!(of_a_release, [line], "{file} {how:?}");
    }
}
