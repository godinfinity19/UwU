//! Root's half of an install: what it is handed it checks again by itself, before it brings an image and before it tells
//! the one component it was started for of it, and no other. What that one runs by changes as it is started (`take.rs`).
//! Docker is a recorded stand-in here; no image is brought.

mod common;

use std::collections::BTreeSet;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;

use common::issued::{enrollment, issue, manifest, signer_hex, stack, Issued};
use common::root::Root;
use uwu_agent::{Component, NotInstalled};

const BOTH: [Component; 2] = [Component::Engine, Component::Media];
const ENGINE: &str = include_str!("../deploy/stacks/engine.yaml");

fn first() -> Issued {
    let artifact = stack('1', &BOTH);
    issue(&manifest(1, None, &artifact), &artifact)
}

fn prepared() -> String {
    enrollment(Some(&signer_hex()))
}

fn read(path: &Path) -> String {
    fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn names_in(folder: &Path) -> Vec<String> {
    let entries = fs::read_dir(folder).unwrap_or_else(|e| panic!("{}: {e}", folder.display()));
    let mut names: Vec<String> = entries
        .map(|entry| entry.unwrap_or_else(|e| panic!("{e}")).file_name())
        .map(|name| name.to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

fn mode_of(path: &Path) -> u32 {
    let found = path.metadata().unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    found.permissions().mode() & 0o777
}

#[test]
fn it_tells_the_component_it_was_started_for_of_its_images_and_no_other() {
    let root = Root::handed(&prepared(), &first());

    root.install(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));

    assert_eq!(names_in(&root.told()), ["engine.env"]);
    let told = root.told().join("engine.env");
    assert_eq!(
        read(&told),
        format!("IMAGE_N8N=registry.example.test/uwu/n8n@sha256:{}\n", "1".repeat(64))
    );
    // the agent asks it, by its own user, whether the component is still told
    assert_eq!(mode_of(&told), 0o644);

    root.install(Component::Media).unwrap_or_else(|e| panic!("{e:?}"));

    assert_eq!(root.told_files(), ["engine.env 1", "media.env 1"]);
}

/// What the host starts after a power cut is what it ran: the component is not named by the images of a release yet, on
/// a host that has it and on one that never had.
#[test]
fn a_component_that_was_told_of_a_release_still_runs_by_the_one_before() {
    let root = Root::handed(&prepared(), &first());
    root.install(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));
    assert_eq!(names_in(&root.stacks()), ["engine.newest", "keys"]);
    root.take(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));
    let shape = root.shapes().join("engine.yaml");
    fs::write(&shape, "an older program's").unwrap_or_else(|e| panic!("{e}"));
    let artifact = stack('2', &BOTH);
    root.hand(&issue(&manifest(2, None, &artifact), &artifact));

    root.install(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));

    assert_eq!(names_in(&root.stacks()), ["engine.env", "engine.newest", "keys"]);
    assert_eq!(root.files(), ["engine.env 1"]);
    assert_eq!(read(&shape), "an older program's");
    root.cut();
    assert_eq!(root.told_files(), Vec::<String>::new());
}

/// What Root is started for, by the agent's word: `uwu-fetch@.service` and `uwu-install@.service`.
type OneShot = fn(&Root, Component) -> Result<(), NotInstalled>;
const FETCH_AND_INSTALL: [OneShot; 2] = [Root::fetch, Root::install];

/// Docker reads what the component will run by from its standard input: at that moment nothing of it stands on the host.
#[test]
fn the_images_are_on_the_host_before_a_word_of_the_component_is() {
    for one_shot in FETCH_AND_INSTALL {
        let root = Root::handed(&prepared(), &first());
        let folders = [root.stacks(), root.shapes(), root.told()].map(|folder| folder.display().to_string());
        let folders = folders.join(" ");
        root.docker
            .answers(&format!("cat > \"$0.read\"; find {folders} -mindepth 1 > \"$0.stood\""));

        one_shot(&root, Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));

        assert_eq!(
            root.docker.asked(),
            ["compose --project-name uwu-engine --file - pull --policy missing --quiet"]
        );
        assert_eq!(read(&root.docker.program.with_extension("read")), ENGINE);
        assert_eq!(read(&root.docker.program.with_extension("stood")), "");
    }
}

/// The company's own images are private: Docker reads them by the sign-in the first boot left to Root, and by nothing
/// that happens to stand in this process's environment.
#[test]
fn docker_is_pointed_at_the_sign_in_root_was_handed_and_told_nothing_but_the_images() {
    for one_shot in FETCH_AND_INSTALL {
        let root = Root::handed(&prepared(), &first());
        root.docker.answers("env > \"$0.env\"");

        one_shot(&root, Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));

        let told = read(&root.docker.program.with_extension("env"));
        // what the stand-in's own shell adds
        let own = ["PWD=", "OLDPWD=", "SHLVL=", "_="];
        let told: BTreeSet<&str> = told
            .lines()
            .filter(|line| !own.iter().any(|own| line.starts_with(own)))
            .collect();
        let sign_in = format!("DOCKER_CONFIG={}", root.disk.home.join("credentials").display());
        let image = format!("IMAGE_N8N=registry.example.test/uwu/n8n@sha256:{}", "1".repeat(64));
        assert_eq!(told, BTreeSet::from([sign_in.as_str(), &image]));
    }
}

/// It is asked for while work of the customer's is under way, and again for as long as the images do not come.
#[test]
fn a_fetch_leaves_the_host_as_it_was_whether_the_images_came_or_not() {
    let root = Root::handed(&prepared(), &first());
    root.install_and_start(Component::Engine);
    let as_it_was = || {
        ["engine.env", "engine.newest", "keys/engine.key"]
            .map(|name| read(&root.stacks().join(name)))
            .to_vec()
    };
    let before = as_it_was();
    let artifact = stack('2', &BOTH);
    root.hand(&issue(&manifest(2, None, &artifact), &artifact));

    for (answer, came) in [("exit 1", false), ("exit 0", true)] {
        root.docker.answers(answer);
        for component in Component::ALL {
            let ended = root.fetch(component);
            // no release names the third, which nothing runs yet
            let is_well = came || component == Component::VaultRuntime;
            assert!(
                matches!((&ended, is_well), (Ok(()), true) | (Err(NotInstalled::NoImages), false)),
                "{component:?}: {ended:?}"
            );
        }
        assert_eq!(names_in(&root.stacks()), ["engine.env", "engine.newest", "keys"]);
        assert_eq!(names_in(&root.shapes()), ["engine.yaml"]);
        assert_eq!(names_in(&root.told()), Vec::<String>::new());
        assert_eq!(as_it_was(), before);
    }
}

#[test]
fn a_component_is_told_nothing_of_images_that_cannot_be_brought() {
    let root = Root::handed(&prepared(), &first());
    root.docker.answers("exit 1");

    assert!(matches!(root.install(Component::Engine), Err(NotInstalled::NoImages)));

    assert_eq!(root.told_files(), Vec::<String>::new());
    root.docker.answers("exit 0");
    root.install(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));
    assert_eq!(root.told_files(), ["engine.env 1"]);
}

/// It never took what it was told of, as where the agent was stopped before it asked for its start. Nobody asks for that
/// one any more, and its unit starts for other reasons too: whatever Root is asked of the component next takes the word
/// back, and whether anything comes of what it was asked.
#[test]
fn a_word_nobody_took_is_over_with_the_next_thing_root_is_asked_of_the_component() {
    let artifact = stack('2', &BOTH);
    let second = manifest(2, None, &artifact);
    let not_its_signer_s = Issued {
        signature: first().signature,
        ..issue(&second, &artifact)
    };
    for one_shot in FETCH_AND_INSTALL {
        for (next, is_refused) in [(&issue(&second, &artifact), false), (&not_its_signer_s, true)] {
            let root = Root::handed(&prepared(), &first());
            for component in BOTH {
                root.install(component).unwrap_or_else(|e| panic!("{e:?}"));
            }
            root.hand(next);
            root.docker.answers("exit 1");

            let ended = one_shot(&root, Component::Engine);

            assert!(
                matches!(
                    (&ended, is_refused),
                    (Err(NotInstalled::Refused(_)), true) | (Err(NotInstalled::NoImages), false)
                ),
                "{ended:?}"
            );
            assert_eq!(root.told_files(), ["media.env 1"]);
        }
    }
}

/// The media service is spoken to with its key, and n8n seals what a customer saved with its own: another would shut out
/// whoever holds the first, and lose the customer all of the second.
#[test]
fn a_component_s_key_is_made_here_once_and_kept() {
    for component in BOTH {
        let file = format!("{}.key", component.name());
        let root = Root::handed(&prepared(), &first());

        root.install(component).unwrap_or_else(|e| panic!("{e:?}"));

        let folder = root.stacks().join("keys");
        assert_eq!(names_in(&folder), [file.as_str()]);
        // a container's user is none of this host's, so the file says anybody; the folder lets nobody but Root get there
        assert_eq!((mode_of(&folder), mode_of(&folder.join(&file))), (0o700, 0o644));
        let key = read(&folder.join(&file));
        let is_hex = key.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
        assert!(key.len() == 64 && is_hex, "{} bytes", key.len());

        let artifact = stack('2', &BOTH);
        root.hand(&issue(&manifest(2, None, &artifact), &artifact));
        root.install(component).unwrap_or_else(|e| panic!("{e:?}"));
        assert_eq!(root.told_files(), [format!("{}.env 2", component.name())]);
        assert!(read(&folder.join(&file)) == key, "another key");

        let another = Root::handed(&prepared(), &first());
        another.install(component).unwrap_or_else(|e| panic!("{e:?}"));
        let theirs = read(&another.stacks().join("keys").join(&file));
        assert!(theirs != key, "two hosts, one key");
    }
}

/// Checked for every component before the first of them is touched, so no host is left with half of such a release.
#[test]
fn a_stack_nothing_here_runs_whole_is_refused_before_anything_changes() {
    let image = |line: &str| format!("{line} registry.example.test/uwu/x@sha256:{}\n", "1".repeat(64));
    let whole = "a stack with the images its components run, each of them and no other";
    let cases = [
        (
            ["engine n8n", "engine postgres", "media media"].map(image).concat(),
            whole,
        ),
        (["engine app", "media media"].map(image).concat(), whole),
        (["engine n8n", "media app"].map(image).concat(), whole),
        (
            ["engine n8n", "media media", "vault-runtime vault"].map(image).concat(),
            "a stack of components this program can run, which vault-runtime is not yet",
        ),
    ];
    for (images, should_be) in cases {
        let artifact = format!("uwu-stack 1\n{images}").into_bytes();
        let root = Root::handed(&prepared(), &issue(&manifest(1, None, &artifact), &artifact));

        for component in Component::ALL {
            for one_shot in FETCH_AND_INSTALL {
                let ended = one_shot(&root, component);
                assert!(
                    matches!(ended, Err(NotInstalled::Refused(why)) if why == should_be),
                    "{component:?} of {images}: {ended:?}"
                );
            }
        }

        assert_eq!(names_in(&root.stacks()), Vec::<String>::new());
        assert_eq!(names_in(&root.told()), Vec::<String>::new());
        assert_eq!(root.docker.asked(), Vec::<String>::new());
    }
}

/// What it was told of and never took goes too, or its next start would bring it back.
#[test]
fn a_component_the_release_does_not_name_leaves_the_host() {
    let root = Root::handed(&prepared(), &first());
    root.install_and_start(Component::Engine);
    root.install_and_start(Component::Media);
    root.install(Component::Media).unwrap_or_else(|e| panic!("{e:?}"));
    root.docker.asked();
    let artifact = stack('2', &[Component::Engine]);
    root.hand(&issue(&manifest(2, None, &artifact), &artifact));

    // twice, since a step a reboot cut short is run again whole
    root.install(Component::Media).unwrap_or_else(|e| panic!("{e:?}"));
    root.install(Component::Media).unwrap_or_else(|e| panic!("{e:?}"));
    // every release installs every component there is, those nothing runs yet among them
    root.install(Component::VaultRuntime)
        .unwrap_or_else(|e| panic!("{e:?}"));

    assert_eq!(root.files(), ["engine.env 1"]);
    assert_eq!(root.told_files(), Vec::<String>::new());
    assert_eq!(root.docker.asked(), Vec::<String>::new());
}

/// Whoever holds the agent can start both as often as it likes, with whatever it likes in the folder it hands over.
#[test]
fn what_the_agent_hands_it_is_checked_again_and_nothing_is_brought_or_told_from_anything_else() {
    let good = first();
    let other = stack('6', &BOTH);
    let forged = {
        let mut manifest = manifest(1, None, &good.artifact);
        manifest.sequence.0 = 9;
        manifest.canonical_bytes()
    };
    let elsewhere = {
        let mut manifest = manifest(1, None, &good.artifact);
        manifest.target = uwu_agent::ServerId::parse("00000000-0000-4000-8000-000000000001")
            .unwrap_or_else(|_| panic!("not a server id"));
        issue(&manifest, &good.artifact)
    };
    let not_a_stack = b"#!/bin/sh\nexit 0\n".to_vec();
    let cases = [
        (
            "a changed artifact",
            Issued {
                artifact: other,
                ..first()
            },
        ),
        (
            "a changed manifest",
            Issued {
                manifest: forged,
                ..first()
            },
        ),
        ("another server's release", elsewhere),
        (
            "a signed artifact that is no stack",
            issue(&manifest(1, None, &not_a_stack), &not_a_stack),
        ),
    ];
    for (name, release) in cases {
        let root = Root::handed(&prepared(), &release);

        for one_shot in FETCH_AND_INSTALL {
            let ended = one_shot(&root, Component::Engine);
            assert!(matches!(ended, Err(NotInstalled::Refused(_))), "{name}: {ended:?}");
        }

        assert_eq!(root.told_files(), Vec::<String>::new(), "{name}");
        assert_eq!(root.docker.asked(), Vec::<String>::new(), "{name}");
    }
}

#[test]
fn a_host_that_was_brought_no_signer_s_key_brings_and_installs_nothing() {
    let another = "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c";
    let weak = format!("01{}", "00".repeat(31));
    for enrollment in [
        enrollment(None),
        enrollment(Some(another)),
        enrollment(Some(&weak)),
        "{}".to_owned(),
    ] {
        let root = Root::handed(&enrollment, &first());

        for one_shot in FETCH_AND_INSTALL {
            let ended = one_shot(&root, Component::Engine);
            assert!(
                matches!(ended, Err(NotInstalled::Refused(_))),
                "{enrollment}: {ended:?}"
            );
        }

        assert_eq!(root.told_files(), Vec::<String>::new());
        assert_eq!(root.docker.asked(), Vec::<String>::new());
    }
}

#[test]
fn something_not_handed_to_it_is_said_by_its_name() {
    let root = Root::handed(&prepared(), &first());
    fs::remove_file(root.disk.home.join("credentials/signature")).unwrap_or_else(|e| panic!("{e}"));

    assert!(matches!(
        root.install(Component::Engine),
        Err(NotInstalled::Refused("the signature the release came with"))
    ));
}
