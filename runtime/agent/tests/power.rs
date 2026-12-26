//! What a host has once the power is back, wherever it went: whatever the agent told, did or was told is still on its
//! disk. The disk here keeps only what was synced (`Platter`), and of the names changed since, those a test lets it.

mod common;

use std::ffi::OsStr;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};

use common::issued::{enrollment, issue, manifest, signer_hex, stack};
use common::machine::Disk;
use common::platter::{unless_it_goes_down, Reached};
use common::root::Root;
use common::server::{with_media, Server};
use common::NOW;
use uwu_agent::{Component, Durable, Ended, Fsync, NotInstalled, NotTaken};

const BOTH: [Component; 2] = [Component::Engine, Component::Media];
const ENGINE: &str = include_str!("../deploy/stacks/engine.yaml");
const MEDIA: &str = include_str!("../deploy/stacks/media.yaml");

/// The turns of a start that ends a release, when it has one before to tell of: it brings its token, says how that one
/// ended, asks for the new one before its images are brought and after, and says how it ended.
const A_SECOND_RELEASE: usize = 5;

const NONE: Reached = |_| false;
const ALL: Reached = |_| true;

/// The one test of the real disk: it asks the kernel, which refuses what cannot be synced.
#[test]
fn a_disk_that_cannot_keep_a_file_or_a_folder_says_so() {
    let nowhere = File::open("/dev/null").unwrap_or_else(|e| panic!("{e}"));
    let of_the_kernel = Path::new("/proc/self");

    let ended = [Fsync.sync_file(&nowhere), Fsync.sync_folder(of_the_kernel)];

    let refused = ended.map(|ended| ended.map_err(|e| e.kind()));
    assert_eq!(refused, [Err(io::ErrorKind::InvalidInput); 2]);
}

fn key_of(disk: &Disk) -> String {
    let key = disk.open().identity().unwrap_or_else(|e| panic!("{e:?}"));
    key.public_base64url()
}

/// The product lets a host in by its key once: one that lost it would be turned away for good.
#[test]
fn the_key_the_product_is_told_of_outlives_the_power() {
    for reached in [NONE, ALL] {
        for syncs in 0.. {
            let disk = Disk::new();
            disk.platter.lasts.set(Some(syncs));
            disk.platter.reached.set(Some(reached));
            let told = unless_it_goes_down(|| key_of(&disk));
            disk.platter.cut(&disk.home);

            // one that nobody was told of may be gone, and is never found damaged
            let kept = key_of(&disk);
            if told.is_some() {
                assert_eq!(told, Some(kept));
                break;
            }
        }
    }
}

// ── the agent's release ─────────────────────────────────────────────────────

/// A server that runs release 1 and is offered release 2, in which no host answers when it `is_sick`.
fn offered_a_second(is_sick: bool) -> Server {
    let mut server = Server::new();
    server.issue(1, '1', None);
    assert!(server.run(4));
    if is_sick {
        server.machine.borrow_mut().sick.push(with_media('2').leak());
    }
    server.issue(2, '2', Some(1));
    server
}

/// The power lasts for this many of the agent's syncs, then the host comes back to whatever that left. False when it
/// went: it outlasts an agent that asks for fewer.
fn stands_through(server: &mut Server, syncs: u32, reached: Reached) -> bool {
    server.disk.platter.lasts.set(Some(syncs));
    server.disk.platter.reached.set(Some(reached));
    let stood = server.run(A_SECOND_RELEASE);
    server.run_until_it_stands(A_SECOND_RELEASE);
    stood
}

fn ended_as_if_it_never_went(server: &Server, is_sick: bool) {
    assert!(server.runs(if is_sick { '1' } else { '2' }), "{:?}", server.said);
    let second = if is_sick { Ended::RolledBack } else { Ended::Healthy };
    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, second)]);
}

#[test]
fn a_release_ends_the_same_wherever_the_power_goes() {
    for is_sick in [false, true] {
        for reached in [NONE, ALL] {
            for syncs in 0.. {
                let mut server = offered_a_second(is_sick);

                let stood = stands_through(&mut server, syncs, reached);

                ended_as_if_it_never_went(&server, is_sick);
                if stood {
                    assert!(syncs > 10, "{syncs}");
                    break;
                }
            }
        }
    }
}

/// The agent alone ends at a sync, after this many: all it wrote can be read, and not all of it is on the disk.
fn is_stopped_after(server: &Server, syncs: u32) -> bool {
    server.disk.platter.lasts.set(Some(syncs));
    let stood = unless_it_goes_down(|| {
        let mut program = server.program(io::sink());
        for _ in 0..A_SECOND_RELEASE {
            program.turn(|| NOW).unwrap_or_else(|e| panic!("{e}"));
        }
    });
    server.disk.platter.lasts.set(None);
    stood.is_none()
}

/// The next start finds what was being written, and does not take it for something a power cut spares.
#[test]
fn a_release_ends_the_same_when_the_agent_was_stopped_before_the_power_went() {
    for stopped in 0.. {
        // a start syncs its home, then the lines it goes on by
        for syncs in 0..4 {
            let mut server = offered_a_second(false);
            if !is_stopped_after(&server, stopped) {
                assert!(stopped > 10, "{stopped}");
                return;
            }

            stands_through(&mut server, syncs, NONE);

            ended_as_if_it_never_went(&server, false);
        }
    }
}

/// What the journal said was done it says after every power cut, so nothing is done twice: wherever the start that wrote
/// it was stopped, the next one goes by it and tells the product.
#[test]
fn a_release_that_was_reported_is_not_applied_again() {
    for stopped in 0.. {
        let mut server = Server::new();
        server.issue(1, '1', None);
        let was_stopped = is_stopped_after(&server, stopped);
        assert!(server.run(4));
        assert_eq!(server.reports(), [(1, Ended::Healthy)]);
        let asked = server.asked_of_the_machine();

        server.disk.platter.cut(&server.disk.home);
        server.office.borrow_mut().reports.clear();
        assert!(server.run(4));

        assert_eq!(server.reports(), [(1, Ended::Healthy)], "{stopped}");
        assert_eq!(server.asked_of_the_machine(), asked, "{stopped}");
        if !was_stopped {
            assert!(stopped > 10, "{stopped}");
            break;
        }
    }
}

// ── Root's install, and the start after it ──────────────────────────────────

/// A host whose Docker does whatever it is asked.
fn prepared() -> Root {
    let mut root = Root::prepared(&enrollment(Some(&signer_hex())));
    root.docker.program = PathBuf::from("/bin/true");
    root
}

/// Release `number` of the engine and the media service, which names nothing to go back to.
fn install(root: &Root, component: Component, number: u8) -> Result<(), NotInstalled> {
    install_images(root, component, number, char::from(b'0' + number))
}

fn install_images(root: &Root, component: Component, number: u8, version: char) -> Result<(), NotInstalled> {
    let artifact = stack(version, &BOTH);
    root.hand(&issue(&manifest(number.into(), None, &artifact), &artifact));
    root.install(component)
}

fn runs(component: Component, number: u8) -> Vec<String> {
    vec![format!("{}.env {number}", component.name())]
}

/// The component started on release `number`, as the agent has it done and does it again: it is told of the release
/// unless it was, or runs by it already.
fn start(root: &Root, component: Component, number: u8, at: &str) {
    if ![root.told_files(), root.files()].contains(&runs(component, number)) {
        install(root, component, number).unwrap_or_else(|e| panic!("{at}: {e:?}"));
    }
    root.take(component).unwrap_or_else(|e| panic!("{at}: {e:?}"));
}

/// The component is started on release `number` until the power goes, after `syncs`; before that it was `stopped` once,
/// after so many. Whether it stood to its end.
fn is_started(root: &Root, (component, number): (Component, u8), stopped: Option<u32>, syncs: u32) -> bool {
    let mut stood = false;
    for lasts in stopped.into_iter().chain([syncs]) {
        root.disk.platter.lasts.set(Some(lasts));
        stood = unless_it_goes_down(|| start(root, component, number, "to its end")).is_some();
    }
    root.cut();
    stood
}

/// The syncs of an install and a start of a component that was here before.
const SYNCS: u32 = 12;

/// A component that runs by release 1 is started on release 2, and the power goes at each sync of that, with each of
/// these names on the disk: it has the one or the other whole, `check` holds, and it can be started on release 2 still.
fn wherever_the_power_goes(component: Component, each: &[Reached], check: impl Fn(&Root, bool, &str)) {
    for (which, reached) in each.iter().enumerate() {
        for stopped in std::iter::once(None).chain((0..SYNCS).map(Some)) {
            for syncs in 0.. {
                let root = prepared();
                start(&root, component, 1, "the first");
                root.disk.platter.reached.set(Some(*reached));
                let is_done = is_started(&root, (component, 2), stopped, syncs);

                let at = format!("names {which}, stopped {stopped:?}, sync {syncs}");
                let found = root.files();
                let has_second = found == runs(component, 2);
                assert!(has_second || found == runs(component, 1) && !is_done, "{at}: {found:?}");
                check(&root, has_second, &at);
                start(&root, component, 2, &at);
                assert_eq!(root.files(), runs(component, 2), "{at}");
                if is_done {
                    assert!(stopped.is_some() || syncs == SYNCS, "{at}");
                    break;
                }
            }
        }
    }
}

/// The names in its folder reach the disk in no order Root could count on.
#[test]
fn a_component_is_installed_whole_or_not_at_all_and_its_number_is_never_behind_it() {
    let each: [Reached; 6] = [
        NONE,
        ALL,
        |name| name == "media.env",
        |name| name == "media.env.partial",
        |name| name == "media.newest",
        |name| name == "media.newest.partial",
    ];
    wherever_the_power_goes(Component::Media, &each, |root, has_second, at| {
        if has_second {
            let first = install(root, Component::Media, 1);
            assert!(matches!(first, Err(NotInstalled::Refused(_))), "{at}");
        }
    });
}

/// An engine with the newer images may have been started with them, so those of before are over; one without them never
/// was, and still has its own.
#[test]
fn an_engine_that_has_newer_images_has_never_forgotten_the_ones_before() {
    let each: [Reached; 6] = [
        NONE,
        ALL,
        |name| name == "engine.env",
        |name| name == "engine.env.partial",
        |name| name == "engine.ran",
        |name| name == "engine.ran.partial",
    ];
    wherever_the_power_goes(Component::Engine, &each, |root, has_second, at| {
        let again = install_images(root, Component::Engine, 2, '1');
        let is_refused = matches!(again, Err(NotInstalled::Refused(_)));
        assert!(
            is_refused == has_second && (has_second || again.is_ok()),
            "{at}: {again:?}"
        );
    });
}

/// The syncs that put a component back which Docker could not start, and those that have one leave which was not here.
const SYNCS_BACK: u32 = 4;
const SYNCS_OUT: u32 = 1;

/// Until it is back a host that goes down starts it on the newer images, as one that went down a moment later would: from
/// there nobody can say whether it did before, so it counts as an engine that ran by them.
#[test]
fn an_engine_that_is_being_put_back_runs_by_the_one_or_the_other() {
    let starts_no_second =
        r#"case "$*" in *--detach*) case "$IMAGE_N8N" in *2) exit 1;; esac;; *' ps '*) echo created;; esac"#;
    for (was_here, all) in [(true, SYNCS + SYNCS_BACK), (false, FIRST_SYNCS + SYNCS_OUT)] {
        for (reached, syncs) in [NONE, ALL]
            .into_iter()
            .flat_map(|names| (0..=all).map(move |syncs| (names, syncs)))
        {
            let root = Root::prepared(&enrollment(Some(&signer_hex())));
            if was_here {
                start(&root, Component::Engine, 1, "the first");
            }
            let before = root.files();
            root.docker.answers(starts_no_second);
            root.disk.platter.reached.set(Some(reached));
            root.disk.platter.lasts.set(Some(syncs));
            let ended = unless_it_goes_down(|| {
                install(&root, Component::Engine, 2).unwrap_or_else(|e| panic!("{e:?}"));
                root.take(Component::Engine)
            });
            root.cut();

            let at = format!("was here {was_here}, sync {syncs}: {ended:?}");
            let is_done = matches!(ended, Some(Err(NotTaken::NotStarted)));
            assert_eq!(is_done, syncs == all, "{at}");
            let found = root.files();
            let has_second = found == runs(Component::Engine, 2);
            assert!(found == before || has_second && !is_done, "{at}: {found:?}");
            let again = install_images(&root, Component::Engine, 2, '1');
            let is_refused = matches!(again, Err(NotInstalled::Refused(_)));
            assert_eq!(is_refused, was_here && has_second, "{at}");
        }
    }
}

/// The key a component starts with, once it can be started: its images are the last of what it runs by.
fn key_it_starts_with(root: &Root, component: Component, at: &str) -> Option<String> {
    if root.files().is_empty() {
        return None;
    }
    let read = |path: PathBuf| fs::read_to_string(&path).unwrap_or_else(|e| panic!("{at}: {}: {e}", path.display()));
    let name = component.name();
    let shape = read(root.shapes().join(format!("{name}.yaml")));
    let whole = if component == Component::Engine { ENGINE } else { MEDIA };
    assert_eq!(shape, whole, "{at}");
    let key = read(root.stacks().join(format!("keys/{name}.key")));
    assert_eq!(key.trim_end().len(), 64, "{at}");
    Some(key)
}

/// Whether this is what a file of that kind is called in the end.
fn is_a(name: &OsStr, kind: &str) -> bool {
    Path::new(name).extension().is_some_and(|ending| ending == kind)
}

/// The syncs of the first install and start of a component, whose key is made with it.
const FIRST_SYNCS: u32 = 11;

/// On a host the component was never on, where nothing of an older release makes up for what the power took.
#[test]
fn a_component_can_be_started_only_once_it_has_all_it_runs_by_and_its_key_is_then_for_good() {
    let each: [Reached; 6] = [
        NONE,
        ALL,
        |name| is_a(name, "env"),
        |name| is_a(name, "yaml"),
        |name| name == "keys",
        |name| is_a(name, "key"),
    ];
    for component in BOTH {
        for (which, reached) in each.into_iter().enumerate() {
            for stopped in std::iter::once(None).chain((0..FIRST_SYNCS).map(Some)) {
                for syncs in 0.. {
                    let at = format!("{component:?}, names {which}, stopped {stopped:?}, sync {syncs}");
                    if is_started_right(component, reached, stopped, syncs, &at) {
                        break;
                    }
                }
            }
        }
    }
}

/// Whether the first start of the component stood to its end.
fn is_started_right(component: Component, reached: Reached, stopped: Option<u32>, syncs: u32, at: &str) -> bool {
    let root = prepared();
    root.disk.platter.reached.set(Some(reached));
    let is_done = is_started(&root, (component, 1), stopped, syncs);

    let key = key_it_starts_with(&root, component, at);
    assert!(key.is_some() || !is_done, "{at}");
    start(&root, component, 1, at);
    let now = key_it_starts_with(&root, component, at);
    assert!(key.is_none() || key == now, "{at}: another key");
    if is_done && stopped.is_none() {
        assert_eq!(syncs, FIRST_SYNCS, "{at}");
    }
    is_done
}
