//! How a component comes to run by what Root told it of: in its own unit, once its new containers are made and before one
//! of them is started. What its files say is what its host starts after a power cut, so they say it from then on and not
//! before, and one that could not be started on it runs by what it did. Docker is a recorded stand-in here.

mod common;

use std::collections::BTreeSet;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;

use common::issued::{enrollment, issue, manifest, signer_hex, stack};
use common::root::Root;
use uwu_agent::{Component, NotTaken};
use Component::{Engine, Media};

const ENGINE: &str = include_str!("../deploy/stacks/engine.yaml");
const MAKE: &str = "compose --project-name uwu-engine --file - up --no-start --pull never --remove-orphans";
const START: &str = "compose --project-name uwu-engine --file - up --detach --pull never --remove-orphans";
const LOOK: &str = "compose --project-name uwu-engine ps --all --format {{.State}}";
const NOTHING: [&str; 0] = [];

/// A host whose engine was started on each of these versions in turn, and was told of the last one and no more.
fn told_of(versions: &[u8]) -> Root {
    let root = Root::prepared(&enrollment(Some(&signer_hex())));
    for (at, version) in versions.iter().enumerate() {
        let artifact = stack(char::from(b'0' + version), &[Engine, Media]);
        let number = at as u64 + 1;
        root.hand(&issue(&manifest(number, None, &artifact), &artifact));
        root.install(Engine).unwrap_or_else(|e| panic!("{e:?}"));
        if at + 1 < versions.len() {
            root.take(Engine).unwrap_or_else(|e| panic!("{e:?}"));
        }
    }
    root.docker.asked();
    root
}

/// Docker makes the containers it is asked for, does not start them, and says of each that it stands like this.
fn cannot_start(root: &Root, states: &str) {
    root.docker.answers(&format!(
        "case \"$*\" in *--detach*) exit 1;; *' ps '*) printf '{states}';; esac"
    ));
}

fn read(path: &Path) -> String {
    fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

/// The component's file of what it ran before what it runs by now, as the versions its digests repeat.
fn ran(root: &Root) -> Vec<String> {
    let text = fs::read_to_string(root.stacks().join("engine.ran")).unwrap_or_default();
    text.lines().map(|line| line[line.len() - 1..].to_owned()).collect()
}

/// The files say what the host starts by itself, so of the two asks the first changes nothing in them and the second
/// finds them changed: before the engine is started once, which moves its data on.
#[test]
fn the_files_change_between_the_making_of_the_new_containers_and_their_first_start() {
    let root = told_of(&[1, 2]);
    root.docker.answers(&format!(
        "tail -c 2 '{0}/engine.env' >> \"$0.ran_by\"; cat '{0}/engine.ran' 2>/dev/null | wc -l >> \"$0.ran_by\"",
        root.stacks().display()
    ));

    root.take(Engine).unwrap_or_else(|e| panic!("{e:?}"));

    assert_eq!(root.docker.asked(), [MAKE, START]);
    assert_eq!(read(&root.docker.program.with_extension("ran_by")), "1\n0\n2\n1\n");
    assert_eq!(root.files(), ["engine.env 2"]);
    assert_eq!(ran(&root), ["1"]);
    assert_eq!(read(&root.shapes().join("engine.yaml")), ENGINE);
    // the agent asks both, by its own user, before it has an image brought
    for asked in ["engine.env", "engine.ran"] {
        let found = fs::metadata(root.stacks().join(asked)).unwrap_or_else(|e| panic!("{asked}: {e}"));
        assert_eq!(found.permissions().mode() & 0o777, 0o644, "{asked}");
    }
}

/// Compose reads how the containers are run from its standard input, since no file says it yet, and is told the images
/// and nothing else: no sign-in, for nothing is brought here.
#[test]
fn docker_is_told_what_the_component_was_told_of_and_nothing_else() {
    let root = told_of(&[1]);
    root.docker.answers("cat >> \"$0.read\"; env >> \"$0.env\"");

    root.take(Engine).unwrap_or_else(|e| panic!("{e:?}"));

    assert_eq!(read(&root.docker.program.with_extension("read")), ENGINE.repeat(2));
    // what the stand-in's own shell adds
    let own = ["PWD=", "OLDPWD=", "SHLVL=", "_="];
    let env = read(&root.docker.program.with_extension("env"));
    let told: BTreeSet<&str> = env
        .lines()
        .filter(|line| !own.iter().any(|own| line.starts_with(own)))
        .collect();
    let image = format!("IMAGE_N8N=registry.example.test/uwu/n8n@sha256:{}", "1".repeat(64));
    assert_eq!(told, BTreeSet::from([image.as_str()]));
}

/// A unit starts for many reasons, and most releases change one component: Docker is not asked for a word, and whatever
/// the unit does next is done to an engine nobody stopped.
#[test]
fn a_component_told_of_nothing_new_is_let_be() {
    let root = told_of(&[1, 1]);
    root.take(Engine).unwrap_or_else(|e| panic!("{e:?}"));
    // it was told once, and there is nothing to take now
    root.take(Engine).unwrap_or_else(|e| panic!("{e:?}"));
    // never on this host, and never told of
    root.take(Media).unwrap_or_else(|e| panic!("{e:?}"));

    assert_eq!(root.docker.asked(), NOTHING);
    assert_eq!(root.files(), ["engine.env 1"]);
    assert_eq!(root.told_files(), NOTHING);
}

/// The shape is the program's, so another program may bring another beside the same images.
#[test]
fn a_component_that_is_to_be_run_in_another_way_takes_that_too() {
    let root = told_of(&[1, 1]);
    fs::write(root.shapes().join("engine.yaml"), "an older program's").unwrap_or_else(|e| panic!("{e}"));

    root.take(Engine).unwrap_or_else(|e| panic!("{e:?}"));

    assert_eq!(root.docker.asked(), [MAKE, START]);
    assert_eq!(read(&root.shapes().join("engine.yaml")), ENGINE);
}

/// Compose stops the container of before only once the new one is made: an image that is not here, or a disk that is
/// full, leaves the engine at its work.
#[test]
fn a_component_whose_new_containers_cannot_be_made_runs_by_what_it_did() {
    let root = told_of(&[1, 2]);
    let shape = root.shapes().join("engine.yaml");
    fs::write(&shape, "an older program's").unwrap_or_else(|e| panic!("{e}"));
    root.docker.answers("exit 1");

    assert!(matches!(root.take(Engine), Err(NotTaken::NotStarted)));

    assert_eq!(root.docker.asked(), [MAKE]);
    assert_eq!(root.files(), ["engine.env 1"]);
    assert_eq!(read(&shape), "an older program's");
    assert_eq!(ran(&root), NOTHING);
}

/// A disk that is full takes the one file and not the other, and images under the shape of another program may not start.
#[test]
fn a_component_whose_files_cannot_both_be_written_keeps_both() {
    let root = told_of(&[1, 2]);
    let shape = root.shapes().join("engine.yaml");
    fs::write(&shape, "an older program's").unwrap_or_else(|e| panic!("{e}"));
    // no file is written where a folder stands
    fs::create_dir(root.stacks().join("engine.env.partial")).unwrap_or_else(|e| panic!("{e}"));

    assert!(matches!(root.take(Engine), Err(NotTaken::Disk(_))));

    assert_eq!(root.docker.asked(), [MAKE]);
    assert_eq!(root.files(), ["engine.env 1"]);
    assert_eq!(read(&shape), "an older program's");
}

/// Nothing ran by them, so nothing of the engine was moved on: it runs by what it did, and by nothing where it was never
/// on the host. What failed is not tried again by a unit that starts later for another reason.
#[test]
fn a_component_docker_could_not_start_once_runs_by_what_it_did() {
    for (versions, runs_by) in [(&[1, 2][..], &["engine.env 1"][..]), (&[2], &[])] {
        let root = told_of(versions);
        let shape = root.shapes().join("engine.yaml");
        if versions.len() > 1 {
            fs::write(&shape, "an older program's").unwrap_or_else(|e| panic!("{e}"));
        }
        cannot_start(&root, "created\\n");

        assert!(matches!(root.take(Engine), Err(NotTaken::NotStarted)));

        assert_eq!(root.docker.asked(), [MAKE, START, LOOK]);
        assert_eq!(root.files(), runs_by);
        assert_eq!(root.told_files(), NOTHING);
        if versions.len() > 1 {
            assert_eq!(read(&shape), "an older program's");
        }
        root.take(Engine).unwrap_or_else(|e| panic!("{e:?}"));
        assert_eq!(root.docker.asked(), NOTHING);
        // the same release once more, as the agent tries a step again
        root.docker.answers("exit 0");
        root.install(Engine).unwrap_or_else(|e| panic!("{e:?}"));
        root.take(Engine).unwrap_or_else(|e| panic!("{e:?}"));
        assert_eq!(root.files(), ["engine.env 2"]);
    }
}

/// Its first start may have moved its data on, and whether it did nobody can see from here: it is not run again by the
/// images of before.
#[test]
fn a_component_that_may_have_been_started_once_is_not_put_back() {
    let once = ["running\\n", "restarting\\n", "exited\\n", "created\\nrunning\\n", ""];
    let mut dockers: Vec<String> = once
        .map(|states| format!("case \"$*\" in *--detach*) exit 1;; *' ps '*) printf '{states}';; esac"))
        .to_vec();
    dockers.push("case \"$*\" in *--detach*) exit 1;; *' ps '*) echo created; exit 1;; esac".to_owned());
    for docker in dockers {
        let root = told_of(&[1, 2]);
        root.docker.answers(&docker);

        root.take(Engine).unwrap_or_else(|e| panic!("{docker}: {e:?}"));

        assert_eq!(root.files(), ["engine.env 2"], "{docker}");
        assert_eq!(ran(&root), ["1"], "{docker}");
    }
}

/// The unit of a component that fell starts by itself, so what it runs by may change between the look at what it has run,
/// as it is told, and its start.
#[test]
fn images_its_data_was_moved_on_from_are_not_taken_whenever_it_was_told_of_them() {
    let root = told_of(&[1, 2]);
    let of_two = read(&root.told().join("engine.env"));
    root.take(Engine).unwrap_or_else(|e| panic!("{e:?}"));
    root.docker.asked();
    let of_one = of_two.replace(&"2".repeat(64), &"1".repeat(64));
    fs::write(root.told().join("engine.env"), of_one).unwrap_or_else(|e| panic!("{e}"));

    let ended = root.take(Engine);

    assert!(
        matches!(ended, Err(NotTaken::Refused("images its data was not moved on from"))),
        "{ended:?}"
    );
    assert_eq!(root.docker.asked(), NOTHING);
    assert_eq!(root.files(), ["engine.env 2"]);
}
