//! No component of a host goes back to an older release than it had, whatever the agent hands over: an image whose hole
//! was closed since is signed too. Root keeps the newest number itself, and the one way back is the one that newest
//! release names. The media service shows it here, since an engine that was moved on does not go back whatever the number
//! (`moved_on.rs`).

mod common;

use std::fs;

use common::issued::{enrollment, issue, manifest, signer_hex, stack, Issued};
use common::root::Root;
use uwu_agent::{Component, NotInstalled};
use Component::{Engine, Media};

/// Release `number` naming `components`, each image's digest the number repeated, and the release it goes back to.
fn naming(components: &[Component], number: u8, rollback: Option<u8>) -> Issued {
    let artifact = stack(char::from(b'0' + number), components);
    let rollback = rollback.map(|before| common::release(&format!("2026.12.24-{before}")));
    issue(&manifest(number.into(), rollback, &artifact), &artifact)
}

fn release(number: u8, rollback: Option<u8>) -> Issued {
    naming(&[Engine, Media], number, rollback)
}

/// A host whose media service was installed from each of these in turn.
fn after(releases: &[Issued]) -> Root {
    let root = Root::handed(&enrollment(Some(&signer_hex())), &releases[0]);
    for release in releases {
        installs(&root, release, Media);
    }
    root.docker.asked();
    root
}

fn installs(root: &Root, release: &Issued, component: Component) {
    root.hand(release);
    root.install(component).unwrap_or_else(|e| panic!("{e:?}"));
}

/// Neither brought nor installed: nothing of the host changes, and Docker hears nothing.
fn refuses(root: &Root, release: &Issued, component: Component) {
    let before = root.files();
    root.hand(release);
    for ended in [root.fetch(component), root.install(component)] {
        assert!(matches!(ended, Err(NotInstalled::Refused(_))), "{ended:?}");
    }
    assert_eq!(root.files(), before);
    assert_eq!(root.docker.asked(), Vec::<String>::new());
}

#[test]
fn a_release_before_the_newest_installed_is_refused() {
    let root = after(&[release(1, None), release(2, Some(1)), release(3, Some(2))]);

    refuses(&root, &release(1, None), Media);
}

#[test]
fn the_release_the_newest_one_goes_back_to_is_installed_again_and_none_before_it() {
    let root = after(&[release(1, None), release(2, Some(1)), release(3, Some(2))]);

    installs(&root, &release(2, Some(1)), Media);
    assert_eq!(root.files(), ["media.env 2"]);

    root.docker.asked();
    // the way back the release put back names is not one of the newest
    refuses(&root, &release(1, None), Media);
    installs(&root, &release(4, Some(2)), Media);
    assert_eq!(root.files(), ["media.env 4"]);
}

#[test]
fn a_newest_release_that_names_no_way_back_has_none() {
    let root = after(&[release(1, None), release(2, None)]);

    refuses(&root, &release(1, None), Media);
}

#[test]
fn a_component_that_left_the_host_comes_back_by_the_same_rule() {
    for (rollback, comes_back) in [(None, false), (Some(1), true)] {
        let root = after(&[release(1, None)]);
        installs(&root, &naming(&[Engine], 2, rollback), Media);
        assert_eq!(root.files(), Vec::<String>::new());
        root.docker.asked();

        if comes_back {
            installs(&root, &release(1, None), Media);
            assert_eq!(root.files(), ["media.env 1"]);
        } else {
            refuses(&root, &release(1, None), Media);
        }
    }
}

/// The service manager runs one install of a component at a time, and two components' side by side.
#[test]
fn what_one_component_was_installed_from_says_nothing_of_another() {
    let root = after(&[release(1, None), release(2, None)]);

    installs(&root, &release(1, None), Engine);

    assert_eq!(root.files(), ["engine.env 1", "media.env 2"]);
}

/// A host that goes down between the two has the number and not the component: it goes on with that release, or back.
#[test]
fn the_number_is_kept_before_the_component_is_told_of_its_images() {
    let root = after(&[release(1, None)]);
    let shape = root.shapes().join("media.yaml");
    // no file takes the place of a folder, so what comes after the number fails
    fs::remove_file(&shape).unwrap_or_else(|e| panic!("{e}"));
    fs::create_dir(&shape).unwrap_or_else(|e| panic!("{e}"));
    root.hand(&release(2, None));
    assert!(matches!(root.install(Media), Err(NotInstalled::Disk(_))));
    assert_eq!(root.files(), ["media.env 1"]);
    fs::remove_dir(&shape).unwrap_or_else(|e| panic!("{e}"));
    root.docker.asked();

    refuses(&root, &release(1, None), Media);
    installs(&root, &release(2, None), Media);
}

#[test]
fn a_release_whose_images_never_came_is_not_the_newest_installed() {
    let root = after(&[release(1, None)]);
    root.docker.answers("exit 1");
    root.hand(&release(2, None));
    assert!(matches!(root.install(Media), Err(NotInstalled::NoImages)));
    root.docker.answers("exit 0");

    installs(&root, &release(1, None), Media);
}

/// Only Root writes there, so whatever else is found says that something is wrong with the host.
#[test]
fn a_number_that_does_not_read_stops_the_install() {
    let damaged = [
        "",
        "1",
        "1 -",
        "one -\n",
        "+1 -\n",
        "1 -\n2 -\n",
        "1 - -\n",
        "1 Release\n",
    ];
    for text in damaged {
        let root = after(&[release(1, None)]);
        fs::write(root.stacks().join("media.newest"), text).unwrap_or_else(|e| panic!("{e}"));

        refuses(&root, &release(2, Some(1)), Media);
    }
}
