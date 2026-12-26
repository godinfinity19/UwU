//! n8n moves its database to its own version the first time it starts, and an older one does not come up on it any more
//! (2.47.3 after 2.48.7, on the real images). So an engine is never run again by images this host has moved it on from,
//! whoever asks: a release that failed, one whose generation is over, or a person who issues the stack of before once
//! more. Everything else of such a release goes back, and the engine runs on in what it has.

mod common;

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::time::Duration;

use common::issued::{enrollment, issue, manifest, signer_hex, stack_of, Issued};
use common::machine::{Cut, Disk};
use common::program::Recorded;
use common::root::Root;
use common::server::Server;
use common::{release, NOW};
use uwu_agent::{Action, Component, Ended, Generation, Host, Manifest, NotInstalled, NotTaken, Reason, Systemd};
use Component::{Engine, Media};

const ENGINE_STAYS: &str = "engine runs on in this release: its data is past the one before it";

/// A Docker that makes an engine's container of these images and cannot start it.
fn starts_no(engine: char) -> String {
    format!(r#"case "$*" in *--detach*) case "$IMAGE_N8N" in *{engine}) exit 1;; esac;; *' ps '*) echo created;; esac"#)
}

/// Both components, the engine of one version and the media service of another.
fn images(engine: char, media: char) -> Vec<u8> {
    stack_of(&[(Engine, engine), (Media, media)])
}

fn issued(number: u64, back: Option<u64>, artifact: &[u8]) -> (Manifest, Issued) {
    let back = back.map(|before| release(&format!("2026.12.24-{before}")));
    let manifest = manifest(number, back, artifact);
    let issued = issue(&manifest, artifact);
    (manifest, issued)
}

// ── Root's half ─────────────────────────────────────────────────────────────

/// A host whose engine was started on each of these in turn, each release naming the one before it as its way back.
fn after(engines: &[char]) -> Root {
    let root = Root::prepared(&enrollment(Some(&signer_hex())));
    for (number, engine) in (1..).zip(engines) {
        hand(&root, number, &[(Engine, *engine)]);
        root.install_and_start(Engine);
    }
    root.docker.asked();
    root
}

fn hand(root: &Root, number: u64, images: &[(Component, char)]) {
    let (_, release) = issued(
        number,
        number.checked_sub(1).filter(|before| *before > 0),
        &stack_of(images),
    );
    root.hand(&release);
}

/// Neither brought nor installed: what the host runs stays as it was, and Docker hears nothing.
fn is_refused(root: &Root, component: Component) {
    let before = root.files();
    for ended in [root.fetch(component), root.install(component)] {
        assert!(matches!(ended, Err(NotInstalled::Refused(_))), "{ended:?}");
    }
    assert_eq!(root.files(), before);
    assert_eq!(root.docker.asked(), Vec::<String>::new());
}

fn is_started_on(root: &Root, component: Component, file: &str) {
    root.fetch(component).unwrap_or_else(|e| panic!("{e:?}"));
    root.install_and_start(component);
    assert_eq!(root.files(), [file]);
}

#[test]
fn an_engine_is_not_given_the_images_it_was_moved_on_from() {
    let root = after(&['1', '2']);

    // the way back the newest release names, and the same images under a number of their own
    for number in [1, 3] {
        hand(&root, number, &[(Engine, '1')]);
        is_refused(&root, Engine);
    }

    hand(&root, 3, &[(Engine, '2')]);
    is_started_on(&root, Engine, "engine.env 2");
    hand(&root, 4, &[(Engine, '3')]);
    is_started_on(&root, Engine, "engine.env 3");
    for (number, left) in [(5, '1'), (5, '2')] {
        root.docker.asked();
        hand(&root, number, &[(Engine, left)]);
        is_refused(&root, Engine);
    }
}

/// The images are what counts: a release that changes the media service alone is taken back whole.
#[test]
fn an_engine_goes_back_to_a_release_of_the_images_it_runs() {
    let root = after(&['1', '1']);

    hand(&root, 1, &[(Engine, '1')]);

    is_started_on(&root, Engine, "engine.env 1");
}

/// What it keeps on the disk outlives a component that leaves the host.
#[test]
fn an_engine_that_left_the_host_comes_back_as_it_was_and_not_as_before() {
    for (comes_back_as, may) in [('2', true), ('1', false), ('3', true)] {
        let root = after(&['1', '2']);
        hand(&root, 3, &[(Media, '1')]);
        root.install(Engine).unwrap_or_else(|e| panic!("{e:?}"));
        assert_eq!(root.files(), Vec::<String>::new());

        hand(&root, 4, &[(Engine, comes_back_as)]);
        if may {
            is_started_on(&root, Engine, &format!("engine.env {comes_back_as}"));
        } else {
            is_refused(&root, Engine);
        }
    }
}

/// Nothing it keeps is moved by a newer version of it, so an older one is a cure like any other.
#[test]
fn the_media_service_goes_back_to_any_images() {
    let root = Root::prepared(&enrollment(Some(&signer_hex())));
    for (number, version) in [(1, '1'), (2, '2'), (3, '1')] {
        hand(&root, number, &[(Media, version)]);
        is_started_on(&root, Media, &format!("media.env {version}"));
    }
}

/// It was only told of them, and Docker could not start it on them, or was not asked to yet: nothing moved its data on.
#[test]
fn an_engine_goes_back_from_images_it_never_ran() {
    for is_tried in [true, false] {
        let root = after(&['1']);
        hand(&root, 2, &[(Engine, '2')]);
        root.install(Engine).unwrap_or_else(|e| panic!("{e:?}"));
        if is_tried {
            root.docker.answers(&starts_no('2'));
            assert!(matches!(root.take(Engine), Err(NotTaken::NotStarted)));
        }

        hand(&root, 1, &[(Engine, '1')]);

        is_started_on(&root, Engine, "engine.env 1");
    }
}

// ── a whole server ──────────────────────────────────────────────────────────

fn offer(server: &Server, number: u64, back: Option<u64>, artifact: &[u8]) {
    let (manifest, _) = issued(number, back, artifact);
    server.offer(&manifest, artifact);
}

/// What each component runs by, as Root wrote it.
fn files(server: &Server) -> Vec<String> {
    let machine = server.machine.borrow();
    machine.root.as_ref().map(Root::files).unwrap_or_default()
}

/// A server that runs release 1 and is offered release 2, which moves its engine on and beside which the media service
/// never answers.
fn offered_a_newer_engine_and_a_sick_media_service() -> Server {
    let mut server = Server::new();
    offer(&server, 1, None, &images('1', '1'));
    assert!(server.run(4));
    let second = images('2', '2');
    offer(&server, 2, Some(1), &second);
    server.machine.borrow_mut().sick.push(second.leak());
    server
}

/// The engine that works is let be, the media service of before is there again, and the next release is taken.
fn ends_in_the_newer_engine_and_goes_on(mut server: Server, at: &str) {
    server.run_until_it_stands(9);

    assert_eq!(
        files(&server),
        ["engine.env 2", "media.env 1"],
        "{at}: {:?}",
        server.said
    );
    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::Stuck)], "{at}");

    offer(&server, 3, Some(1), &images('2', '3'));
    server.run_until_it_stands(5);
    assert_eq!(files(&server), ["engine.env 2", "media.env 3"], "{at}");
    assert_eq!(server.reports().last(), Some(&(3, Ended::Healthy)), "{at}");
}

#[test]
fn a_release_that_fails_leaves_an_engine_it_moved_on_and_puts_the_rest_back() {
    let mut server = offered_a_newer_engine_and_a_sick_media_service();
    server.run(9);

    let machine = server.machine.borrow();
    let stops: Vec<&String> = machine.asked.iter().filter(|asked| asked.ends_with("engine")).collect();
    let once = ["fetch engine", "install engine", "restart engine"];
    assert_eq!(stops, [once, once].concat(), "never asked for on the way back");
    drop(machine);
    // as the way back first stopped, and as the release ended
    assert_eq!(server.said(ENGINE_STAYS), 2, "{:?}", server.said);

    ends_in_the_newer_engine_and_goes_on(server, "with no reboot");
}

/// The last way back that fails is its end. Until the product hears that, it cannot tell an engine that is down from
/// one that is at work, and would hold back the very release that mends this one.
#[test]
fn the_product_is_told_that_it_is_stuck_before_it_is_asked_for_another_and_until_it_answers() {
    let server = offered_a_newer_engine_and_a_sick_media_service();
    server.office.borrow_mut().asked.clear();
    let mut program = server.program(io::sink());
    let mut turns = |number: usize| {
        for _ in 0..number {
            program.turn(|| NOW).unwrap_or_else(|e| panic!("{e}"));
        }
    };

    turns(6);
    server.office.borrow_mut().is_at_work = true;
    server.office.borrow_mut().lost = vec!["report"];
    turns(3);

    let asked = [
        "enroll", "report", "newest", "newest", "standing", "standing", "report", "report", "newest",
    ];
    assert_eq!(server.office.borrow().asked, asked);
    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::Stuck)]);
}

/// What stopped it stands beside its end: an agent that was started anew before the last try never said it before.
#[test]
fn the_line_that_says_it_is_stuck_says_what_stopped_its_way_back() {
    let mut server = offered_a_newer_engine_and_a_sick_media_service();
    // begun and taken back once, and once at each start after
    for turns in [4, 1, 1] {
        server.run(turns);
    }

    let line = format!(r#"{{"event":"release","at":{NOW},"release":2,"ended":"stuck","answer":"{ENGINE_STAYS}"}}"#);
    assert_eq!(server.said.last(), Some(&line), "{:?}", server.said);
}

/// A server that runs release 1 and is offered release 2, whose engine and media service are both newer and both well.
fn offered_a_newer_engine() -> Server {
    let mut server = Server::new();
    offer(&server, 1, None, &images('1', '1'));
    assert!(server.run(4));
    offer(&server, 2, Some(1), &images('2', '2'));
    server
}

/// Nothing moved the engine's data on, so nothing keeps it from the images it runs: not the way back, not a release of
/// them later, and not the next boot. Nor was the engine left behind by those it never came to run.
#[test]
fn a_release_that_fails_before_its_engine_was_started_anew_goes_back_whole() {
    for step in ["install media", "restart engine"] {
        let mut server = offered_a_newer_engine();
        server.machine.borrow_mut().fails = BTreeMap::from([(step, 3)]);

        server.run(9);

        assert_eq!(files(&server), ["engine.env 1", "media.env 1"], "{step}");
        assert_eq!(server.reports().last(), Some(&(2, Ended::RolledBack)), "{step}");
        for (number, back, engine) in [(3, 1, '1'), (4, 3, '2')] {
            offer(&server, number, Some(back), &images(engine, '3'));
            server.run(5);
            assert_eq!(server.reports().last(), Some(&(number, Ended::Healthy)), "{step}");
        }
    }
}

/// The same where it is Docker that cannot start it on them, whatever the service manager says of its unit: that is up
/// again with the engine of before.
#[test]
fn a_release_whose_engine_cannot_be_started_goes_back_whole() {
    let mut server = offered_a_newer_engine();
    docker_answers(&server, &starts_no('2'));

    server.run(9);

    assert_eq!(files(&server), ["engine.env 1", "media.env 1"], "{:?}", server.said);
    assert_eq!(server.reports().last(), Some(&(2, Ended::RolledBack)));
}

fn docker_answers(server: &Server, answer: &str) {
    if let Some(root) = &server.machine.borrow().root {
        root.docker.answers(answer);
    }
}

/// Somebody starts Docker anew, and every component's unit is a part of it.
fn units_start_by_themselves(server: &Server) {
    docker_answers(server, "exit 0");
    let machine = server.machine.borrow();
    for component in [Engine, Media] {
        let taken = machine.root.as_ref().map(|root| root.take(component));
        assert!(matches!(taken, Some(Ok(()))), "{component:?}: {taken:?}");
    }
}

/// How a server comes to a release that fails for good before its engine was started on it, and to no way back from it.
type NoWayBack = (&'static str, fn() -> Server, &'static [&'static str]);

/// Whoever hears that a release is stuck finds the engine as it was, and so does whatever starts it after that: nobody
/// looks at how it does then, and its first start on newer images moves its data on.
#[test]
fn a_unit_that_starts_once_a_release_has_ended_starts_nothing_of_it() {
    let no_way_back: [NoWayBack; 3] = [
        (
            "Docker brings the images of before no more",
            || {
                let server = offered_a_newer_engine();
                docker_answers(&server, r#"case "$* $IMAGE_N8N" in *pull*1) exit 1;; esac"#);
                server
            },
            &["engine.env 1", "media.env 1"],
        ),
        (
            "the release before it is damaged on the disk",
            || {
                let server = offered_a_newer_engine();
                let before = server.disk.home.join("releases/1/artifact");
                fs::write(before, "half of it").unwrap_or_else(|e| panic!("{e}"));
                server
            },
            &["engine.env 1", "media.env 1"],
        ),
        (
            "there is none before it",
            || {
                let server = Server::new();
                offer(&server, 2, None, &images('2', '2'));
                server
            },
            &[],
        ),
    ];
    for (name, comes_to_it, runs) in no_way_back {
        let mut server = comes_to_it();
        server.machine.borrow_mut().fails = BTreeMap::from([("install media", 99)]);
        server.run(12);
        assert_eq!(server.reports().last(), Some(&(2, Ended::Stuck)), "{name}");

        units_start_by_themselves(&server);

        assert_eq!(files(&server), runs, "{name}");
    }
}

/// What a boot starts was seen well here, until the engine is to be started on the next: whoever is there to look at how
/// that one does is there only then.
#[test]
fn a_boot_starts_the_engine_of_before_until_its_restart_was_asked_for() {
    let mut whole = offered_a_newer_engine();
    let begun = whole.asked_of_the_machine() as u32;
    whole.run(6);
    assert_eq!(whole.reports(), [(1, Ended::Healthy), (2, Ended::Healthy)]);

    for step in begun + 1..=whole.asked_of_the_machine() as u32 {
        for cut in [Cut::Before(step), Cut::After(step)] {
            let mut server = offered_a_newer_engine();
            server.machine.borrow_mut().cuts.push(cut);

            assert!(!server.run(6), "{cut:?}");

            let asked = server.machine.borrow().asked[begun as usize..].to_vec();
            let was_to_start_anew = asked.iter().any(|asked| asked == "restart engine");
            assert!(
                was_to_start_anew || files(&server)[0] == "engine.env 1",
                "{cut:?}: {:?}",
                files(&server)
            );
            server.run_until_it_stands(6);
            assert_eq!(files(&server), ["engine.env 2", "media.env 2"], "{cut:?}");
            assert_eq!(server.reports().last(), Some(&(2, Ended::Healthy)), "{cut:?}");
        }
    }
}

/// It fell while it took the next release: what its unit starts by then is its stack file, and that names the images the
/// engine was moved on to.
#[test]
fn an_engine_that_falls_after_that_is_started_on_the_images_it_was_moved_on_to() {
    let mut server = offered_a_newer_engine_and_a_sick_media_service();
    server.run_until_it_stands(9);
    let stacks = server
        .machine
        .borrow()
        .root
        .as_ref()
        .map(Root::stacks)
        .unwrap_or_default();
    let asked = Disk::new();
    let next = asked.home.join("artifact");
    fs::write(&next, images('2', '3')).unwrap_or_else(|e| panic!("{e}"));
    let started = asked.home.join("started");
    let manager = Recorded::new(
        &asked.home,
        "systemctl",
        &format!(
            "case \"$*\" in *reload-or-restart*) exit 1;; *' restart uwu-component@engine.service') cp '{}' '{}';; esac",
            stacks.join("engine.env").display(),
            started.display(),
        ),
    );
    let mut host = Systemd {
        systemctl: manager.program,
        stacks,
        // nobody answers there: it is down
        doors: Vec::new(),
        ..Systemd::new(asked.home.clone(), Duration::ZERO)
    };

    host.run(Action::Restart(Engine), &next)
        .unwrap_or_else(|e| panic!("{e}"));

    let started = fs::read_to_string(&started).unwrap_or_else(|e| panic!("nothing was started: {e}"));
    assert!(started.trim_end().ends_with(&"2".repeat(64)), "{started}");
}

#[test]
fn a_reboot_at_any_step_of_it_changes_nothing() {
    let mut whole = offered_a_newer_engine_and_a_sick_media_service();
    let begun = whole.asked_of_the_machine() as u32;
    whole.run(9);
    let ended = whole.asked_of_the_machine() as u32;
    assert!(ended > begun + 10, "{:?}", whole.machine.borrow().asked);

    for step in begun + 1..=ended {
        for cut in [Cut::Before(step), Cut::After(step)] {
            let server = offered_a_newer_engine_and_a_sick_media_service();
            server.machine.borrow_mut().cuts.push(cut);

            ends_in_the_newer_engine_and_goes_on(server, &format!("{cut:?}"));
        }
    }
}

/// What a person who hears that a release is stuck does first is to issue the stack of before once more.
#[test]
fn the_stack_of_before_issued_anew_is_refused_at_once_and_nothing_is_brought_for_it() {
    let mut server = Server::new();
    offer(&server, 1, None, &images('1', '1'));
    assert!(server.run(4));
    offer(&server, 2, Some(1), &images('2', '1'));
    assert!(server.run(4));
    let asked = server.asked_of_the_machine();
    let journal = server.journal();

    offer(&server, 3, Some(2), &images('1', '1'));
    server.run(4);

    assert_eq!(server.asked_of_the_machine(), asked);
    assert_eq!(server.journal(), journal);
    assert_eq!(
        server.reports().last(),
        Some(&(3, Ended::Refused(Reason::Incompatible)))
    );

    offer(&server, 4, Some(2), &images('2', '4'));
    server.run(5);
    assert_eq!(server.reports().last(), Some(&(4, Ended::Healthy)));
}

/// Its generation is over in the middle of it: nobody will say more of it, and the engine may have been started anew.
#[test]
fn a_release_whose_generation_is_over_leaves_an_engine_it_moved_on_too() {
    let mut server = offered_a_newer_engine_and_a_sick_media_service();
    let start_of_the_engine = server.asked_of_the_machine() as u32 + 5;
    server.machine.borrow_mut().cuts.push(Cut::After(start_of_the_engine));
    assert!(!server.run(4));
    let third = images('2', '3');
    server.office.borrow_mut().generation = 4;
    let first_of_the_next = Manifest {
        generation: Generation(4),
        ..manifest(3, None, &third)
    };
    server.offer(&first_of_the_next, &third);

    server.run(9);

    let said =
        format!(r#"{{"event":"release_taken_back","at":{NOW},"release":2,"to":"stuck","why":"other_generation"}}"#);
    assert_eq!(server.said(&said), 1, "{:?}", server.said);
    assert_eq!(files(&server), ["engine.env 2", "media.env 3"]);
    assert_eq!(
        server.reports(),
        [(1, Ended::Healthy), (2, Ended::Stuck), (3, Ended::Healthy)]
    );
}
