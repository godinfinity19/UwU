//! Root's half of an install: what it is handed it checks again by itself, and it writes one file, the stack file of the
//! one component it was started for. Docker is a recorded stand-in here; no image is brought.

mod common;

use std::fs;
use std::path::PathBuf;

use common::issued::{enrollment, issue, manifest, signer_hex, stack, Issued};
use common::machine::Disk;
use common::program::Recorded;
use uwu_agent::{Component, Installer, NotInstalled};

const BOTH: [Component; 2] = [Component::Engine, Component::Media];

/// The folders the service manager gives Root's one-shot, and a stand-in for Docker.
struct Root {
    disk: Disk,
    docker: Recorded,
}

impl Root {
    /// Handed `release` on a host prepared with `enrollment`.
    fn handed(enrollment: &str, release: &Issued) -> Self {
        let disk = Disk::new();
        for folder in ["credentials", "stacks"] {
            fs::create_dir(disk.home.join(folder)).unwrap_or_else(|e| panic!("{folder}: {e}"));
        }
        let root = Root {
            docker: Recorded::new(&disk.home, "docker", "exit 0"),
            disk,
        };
        root.credential("enrollment", enrollment.as_bytes());
        root.hand(release);
        root
    }

    fn credential(&self, name: &str, bytes: &[u8]) {
        fs::write(self.disk.home.join("credentials").join(name), bytes).unwrap_or_else(|e| panic!("{name}: {e}"));
    }

    fn hand(&self, release: &Issued) {
        self.credential("manifest", &release.manifest);
        self.credential("signature", &release.signature.0);
        self.credential("artifact", &release.artifact);
    }

    fn stacks(&self) -> PathBuf {
        self.disk.home.join("stacks")
    }

    fn install(&self, component: Component) -> Result<(), NotInstalled> {
        Installer {
            credentials: &self.disk.home.join("credentials"),
            stacks: &self.stacks(),
            docker: &self.docker.program,
        }
        .install(component)
    }

    /// The stack files, by name, with the version their images' digests repeat. One still being written is none.
    fn files(&self) -> Vec<String> {
        let entries = fs::read_dir(self.stacks()).unwrap_or_else(|e| panic!("the stacks: {e}"));
        let mut files: Vec<String> = entries
            .map(|entry| entry.unwrap_or_else(|e| panic!("a stack file: {e}")).path())
            .filter(|path| path.extension().is_some_and(|extension| extension == "env"))
            .map(|path| {
                let text = fs::read_to_string(&path).unwrap_or_else(|e| panic!("a stack file: {e}"));
                let version = text.trim_end().chars().last().unwrap_or('?');
                format!("{} {version}", path.file_name().unwrap_or_default().to_string_lossy())
            })
            .collect();
        files.sort();
        files
    }
}

fn first() -> Issued {
    let artifact = stack('1', &BOTH);
    issue(&manifest(1, None, &artifact), &artifact)
}

fn prepared() -> String {
    enrollment(Some(&signer_hex()))
}

#[test]
fn it_writes_the_stack_file_of_the_component_it_was_started_for_and_no_other() {
    let root = Root::handed(&prepared(), &first());

    root.install(Component::Media).unwrap_or_else(|e| panic!("{e:?}"));

    assert_eq!(root.files(), ["media.env 1"]);
    let written = fs::read_to_string(root.stacks().join("media.env")).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        written,
        format!("IMAGE_APP=registry.example.test/uwu/app@sha256:{}\n", "1".repeat(64))
    );
}

#[test]
fn the_images_are_on_the_host_before_the_component_is_told_of_them() {
    let root = Root::handed(&prepared(), &first());
    // what Docker sees at the moment it is asked: the images to bring, and no stack file that names them yet
    root.docker
        .answers("cat \"$5\" > \"$0.saw\"; ls \"${5%/*}\" >> \"$0.saw\"");

    root.install(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));

    let partial = root.stacks().join("engine.env.partial");
    assert_eq!(
        root.docker.asked(),
        [format!(
            "compose --project-name uwu-engine --env-file {} --file /etc/uwu-stacks/engine.yaml pull --quiet",
            partial.display()
        )]
    );
    let saw = fs::read_to_string(root.docker.program.with_extension("saw")).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        saw,
        format!(
            "IMAGE_APP=registry.example.test/uwu/app@sha256:{}\nengine.env.partial\n",
            "1".repeat(64)
        )
    );
    assert_eq!(root.files(), ["engine.env 1"]);
}

#[test]
fn images_that_cannot_be_brought_leave_the_component_as_it_was() {
    let root = Root::handed(&prepared(), &first());
    root.install(Component::Engine).unwrap_or_else(|e| panic!("{e:?}"));
    let artifact = stack('2', &BOTH);
    root.hand(&issue(&manifest(2, None, &artifact), &artifact));
    root.docker.answers("exit 1");

    assert!(matches!(root.install(Component::Engine), Err(NotInstalled::NoImages)));

    assert_eq!(root.files(), ["engine.env 1"]);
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
