//! Root's half of an install: what it is handed it checks again by itself, and it writes what the one component it was
//! started for runs by, and nothing of another's. Docker is a recorded stand-in here; no image is brought.

mod common;

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;

use common::issued::{enrollment, issue, manifest, signer_hex, stack, Issued};
use common::root::Root;
use uwu_agent::{Component, NotInstalled};

const BOTH: [Component; 2] = [Component::Engine, Component::Media];
const ENGINE: &str = include_str!("../deploy/stacks/engine.yaml");
const MEDIA: &str = include_str!("../deploy/stacks/media.yaml");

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
fn it_writes_what_the_component_it_was_started_for_runs_by_and_nothing_of_another() {
    let root = Root::handed(&prepared(), &first());

    root.install(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));

    assert_eq!(names_in(&root.stacks()), ["engine.env", "engine.newest", "keys"]);
    assert_eq!(
        read(&root.stacks().join("engine.env")),
        format!("IMAGE_N8N=registry.example.test/uwu/n8n@sha256:{}\n", "1".repeat(64))
    );
    assert_eq!(names_in(&root.shapes()), ["engine.yaml"]);
    assert_eq!(read(&root.shapes().join("engine.yaml")), ENGINE);

    root.install(Component::Media).unwrap_or_else(|e| panic!("{e:?}"));

    assert_eq!(root.files(), ["engine.env 1", "media.env 1"]);
    assert_eq!(read(&root.shapes().join("media.yaml")), MEDIA);
}

#[test]
fn the_images_are_on_the_host_before_the_component_is_told_of_them() {
    let root = Root::handed(&prepared(), &first());
    // what Docker sees at the moment it is asked: the whole of what the component will run by, only its key in its place
    root.docker
        .answers("for file in \"$5\" \"$7\"; do cat \"$file\"; ls \"${file%/*}\"; done > \"$0.saw\"");

    root.install(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));

    let images = root.stacks().join("engine.env.partial");
    let shape = root.shapes().join("engine.yaml.partial");
    assert_eq!(
        root.docker.asked(),
        [format!(
            "compose --project-name uwu-engine --env-file {} --file {} pull --policy missing --quiet",
            images.display(),
            shape.display()
        )]
    );
    assert_eq!(
        read(&root.docker.program.with_extension("saw")),
        format!(
            "IMAGE_N8N=registry.example.test/uwu/n8n@sha256:{}\nengine.env.partial\nkeys\n{ENGINE}engine.yaml.partial\n",
            "1".repeat(64)
        )
    );
    assert_eq!(root.files(), ["engine.env 1"]);
}

/// The company's own images are private: Docker reads them by the sign-in the first boot left to Root, and by nothing
/// that happens to stand in this process's environment.
#[test]
fn docker_is_pointed_at_the_sign_in_root_was_handed_and_told_nothing_else() {
    let root = Root::handed(&prepared(), &first());
    root.docker.answers("env > \"$0.env\"");

    root.install(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));

    let told = read(&root.docker.program.with_extension("env"));
    // what the stand-in's own shell adds
    let told: Vec<&str> = told
        .lines()
        .filter(|line| {
            !["PWD=", "OLDPWD=", "SHLVL=", "_="]
                .iter()
                .any(|own| line.starts_with(own))
        })
        .collect();
    let credentials = root.disk.home.join("credentials");
    assert_eq!(told, [format!("DOCKER_CONFIG={}", credentials.display())]);
}

/// The shape is the program's, so another program may bring another, and a component told of one and not the other may
/// not start at the next boot.
#[test]
fn images_that_cannot_be_brought_leave_the_component_as_it_was() {
    let root = Root::handed(&prepared(), &first());
    root.install(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));
    let shape = root.shapes().join("engine.yaml");
    fs::write(&shape, "an older program's").unwrap_or_else(|e| panic!("{e}"));
    let artifact = stack('2', &BOTH);
    root.hand(&issue(&manifest(2, None, &artifact), &artifact));
    root.docker.answers("exit 1");

    assert!(matches!(root.install(Component::Engine), Err(NotInstalled::NoImages)));

    assert_eq!(root.files(), ["engine.env 1"]);
    assert_eq!(read(&shape), "an older program's");
    root.docker.answers("exit 0");
    root.install(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));
    assert_eq!(root.files(), ["engine.env 2"]);
    assert_eq!(read(&shape), ENGINE);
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
        assert_eq!(root.files(), [format!("{}.env 2", component.name())]);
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
            let ended = root.install(component);
            assert!(
                matches!(ended, Err(NotInstalled::Refused(why)) if why == should_be),
                "{component:?} of {images}: {ended:?}"
            );
        }

        assert_eq!(names_in(&root.stacks()), Vec::<String>::new());
        assert_eq!(names_in(&root.shapes()), Vec::<String>::new());
        assert_eq!(root.docker.asked(), Vec::<String>::new());
    }
}

#[test]
fn a_component_the_release_does_not_name_leaves_the_host() {
    let root = Root::handed(&prepared(), &first());
    root.install(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));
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
    assert_eq!(root.docker.asked(), Vec::<String>::new());
}

#[test]
fn what_the_agent_hands_it_is_checked_again_and_nothing_is_written_from_anything_else() {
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

        assert!(
            matches!(root.install(Component::Engine), Err(NotInstalled::Refused(_))),
            "{name}"
        );

        assert_eq!(root.files(), Vec::<String>::new(), "{name}");
        assert_eq!(root.docker.asked(), Vec::<String>::new(), "{name}");
    }
}

#[test]
fn a_host_that_was_brought_no_signer_s_key_installs_nothing() {
    let another = "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c";
    let weak = format!("01{}", "00".repeat(31));
    for enrollment in [
        enrollment(None),
        enrollment(Some(another)),
        enrollment(Some(&weak)),
        "{}".to_owned(),
    ] {
        let root = Root::handed(&enrollment, &first());

        assert!(
            matches!(root.install(Component::Engine), Err(NotInstalled::Refused(_))),
            "{enrollment}"
        );

        assert_eq!(root.files(), Vec::<String>::new());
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
