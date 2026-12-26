//! How each component's containers are run (`deploy/stacks/`): what every one of them is held to, where it answers, and
//! that the media service runs as its add-on runs it. The files are read here as lines, in the plain form they keep to;
//! that they are Compose files at all is what the rehearsal finds out, with Docker (`tests/rehearsal/`).

mod common;

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use common::machine::Disk;
use uwu_agent::{Component, Systemd};

const ENGINE: &str = include_str!("../deploy/stacks/engine.yaml");
const MEDIA: &str = include_str!("../deploy/stacks/media.yaml");
const ADD_ON: &str = include_str!("../../../addons/media/compose.yaml");
const INSTALL: &str = include_str!("../deploy/uwu-install@.service");
const COMPONENT: &str = include_str!("../deploy/uwu-component@.service");

/// The lines of a file that say something: no comment, no blank one.
fn lines(text: &str) -> Vec<&str> {
    text.lines()
        .map(|line| line.split_once(" #").map_or(line, |(said, _)| said).trim_end())
        .filter(|line| !line.is_empty() && !line.trim_start().starts_with('#'))
        .collect()
}

/// Each container of a file by its name, as the lines that say how it is run.
fn containers(text: &'static str) -> BTreeMap<&'static str, Vec<&'static str>> {
    let mut containers = BTreeMap::new();
    let mut name = "";
    let after = lines(text).into_iter().skip_while(|line| *line != "services:").skip(1);
    for line in after.take_while(|line| line.starts_with(' ')) {
        match line.strip_prefix("    ") {
            Some(said) => containers.entry(name).or_insert_with(Vec::new).push(said),
            None => name = line.trim().trim_end_matches(':'),
        }
    }
    containers
}

fn every_container() -> Vec<(&'static str, Vec<&'static str>)> {
    let found: Vec<_> = [ENGINE, MEDIA].into_iter().flat_map(containers).collect();
    let names: Vec<&str> = found.iter().map(|(name, _)| *name).collect();
    assert_eq!(names, ["n8n", "cleaner", "media"]);
    found
}

/// What is under a key, or on its line.
fn under<'t>(container: &[&'t str], key: &str) -> Vec<&'t str> {
    let Some(at) = container.iter().position(|line| line.split(':').next() == Some(key)) else {
        return Vec::new();
    };
    let here = container[at][key.len() + 1..].trim();
    let below = container[at + 1..].iter().take_while(|line| line.starts_with(' '));
    std::iter::once(here)
        .chain(below.map(|line| line.trim()))
        .filter(|said| !said.is_empty())
        .collect()
}

/// A customer's server carries all of them at once, and whatever gets into one of them gets into nothing else.
#[test]
fn every_container_is_held_to_its_share_and_has_no_power_over_its_host() {
    for (name, container) in every_container() {
        for (key, held_to) in [
            ("restart", "unless-stopped"),
            ("read_only", "true"),
            ("cap_drop", "[ALL]"),
            ("security_opt", "['no-new-privileges:true']"),
        ] {
            assert_eq!(under(&container, key), [held_to], "{name} {key}");
        }
        assert_eq!(
            under(&container, "logging"),
            ["driver: local", "options: { max-size: 10m, max-file: '3' }"],
            "{name}"
        );
        for key in ["pids_limit", "mem_limit", "cpu_shares"] {
            let said = under(&container, key).concat();
            let most = said.trim_end_matches(['m', 'g']).parse::<u32>();
            assert!(most.is_ok_and(|most| most > 0), "{name} {key}: {said}");
        }
        assert!(
            under(&container, "tmpfs").iter().all(|said| said.contains(":size=")),
            "{name}"
        );
        // the images are the release's, each by its digest
        let [image] = under(&container, "image")[..] else {
            panic!("{name} runs no one image");
        };
        assert!(image.starts_with("${IMAGE_") && image.contains(":?"), "{name}: {image}");
    }
}

/// A key that is not here gives a container something none of them has: it is added with its reason, or not at all.
#[test]
fn a_container_is_given_nothing_of_its_host_but_its_own_volumes_and_the_loopback() {
    let known = BTreeSet::from([
        "cap_drop",
        "command",
        "cpu_shares",
        "entrypoint",
        "environment",
        "extra_hosts",
        "healthcheck",
        "image",
        // a small first process that hands a stop on; it reaches nothing of the host
        "init",
        "logging",
        "mem_limit",
        "network_mode",
        "networks",
        "pids_limit",
        "ports",
        "read_only",
        "restart",
        "secrets",
        "security_opt",
        "stop_grace_period",
        "tmpfs",
        "volumes",
    ]);
    for (name, container) in every_container() {
        let keys: BTreeSet<&str> = container
            .iter()
            .filter(|line| !line.starts_with(' '))
            .filter_map(|line| line.split(':').next())
            .collect();
        assert_eq!(
            keys.difference(&known).collect::<Vec<_>>(),
            Vec::<&&str>::new(),
            "{name}"
        );
        assert!(
            ["", "none"].contains(&under(&container, "network_mode").concat().as_str()),
            "{name}"
        );
        for port in under(&container, "ports") {
            assert!(port.starts_with("- '127.0.0.1:"), "{name} {port}");
        }
        for volume in under(&container, "volumes") {
            let is_named = volume
                .trim_start_matches("- ")
                .starts_with(|c: char| c.is_ascii_lowercase());
            assert!(is_named, "{name} {volume}");
        }
    }
}

/// How long a file says, as systemd or as Compose writes it.
fn seconds(said: &str) -> u32 {
    let digits = said.trim_end_matches(|c: char| c.is_ascii_alphabetic());
    let number: u32 = digits.parse().unwrap_or_else(|_| panic!("{said} is no time"));
    match &said[digits.len()..] {
        "s" => number,
        "min" => number * 60,
        unit => panic!("{said}: {unit}"),
    }
}

/// Told to stop, or to give way to another image, a container has the whole of its grace: a service manager that waited
/// less would leave it half stopped.
#[test]
fn a_component_s_unit_waits_longer_than_its_containers_may_take_to_end() {
    for limit in ["TimeoutStopSec=", "TimeoutStartSec="] {
        let said = COMPONENT.lines().find_map(|line| line.strip_prefix(limit));
        let waits = seconds(said.unwrap_or_else(|| panic!("no {limit}")));
        for (name, container) in every_container() {
            let grace = under(&container, "stop_grace_period").concat();
            // Docker's own, where the file says nothing
            let grace = if grace.is_empty() { 10 } else { seconds(&grace) };
            assert!(waits > grace, "{limit}{waits}: {name} has {grace}");
        }
    }
}

/// n8n waits for the runs it is in the middle of as long as this setting says, then goes: a container killed before that
/// would take them with it, and n8n would not have closed its database.
#[test]
fn the_engine_ends_by_itself_before_docker_ends_it() {
    let n8n = &containers(ENGINE)["n8n"];
    let waits = under(n8n, "environment")
        .into_iter()
        .find_map(|said| said.strip_prefix("N8N_GRACEFUL_SHUTDOWN_TIMEOUT: "))
        .and_then(|said| said.trim_matches('\'').parse::<u32>().ok());
    let grace = seconds(&under(n8n, "stop_grace_period").concat());
    assert!(waits.is_some_and(|waits| waits < grace), "{waits:?} of {grace} s");
}

/// A run that passed leaves nothing in n8n, but n8n only marks it, and takes the run and the pieces of the customer's
/// file it held at its pruner's next look, which is each quarter of an hour unless said. The pruner's buffer is left as
/// n8n has it: the mark is dated back by it (2.47.3), so it holds nothing back. A failed run is not marked, and stays
/// its fourteen days.
#[test]
fn a_passed_run_leaves_the_engine_within_a_minute() {
    let n8n = &containers(ENGINE)["n8n"];
    let environment = under(n8n, "environment");
    let said = "EXECUTIONS_DATA_PRUNE_HARD_DELETE_INTERVAL: '1'";
    assert!(environment.contains(&said), "{said} is not in {environment:?}");
    assert!(
        !environment.iter().any(|line| line.contains("HARD_DELETE_BUFFER")),
        "{environment:?}"
    );
}

/// The agent asks each component how it is on the loopback (`Systemd`), where its file has it answer.
#[test]
fn a_component_answers_where_the_agent_asks_it() {
    let doors = Systemd::new(PathBuf::from("/var/lib/uwu-agent"), Duration::ZERO).doors;
    let answers: Vec<(Component, Vec<&str>)> = [(Component::Engine, ENGINE), (Component::Media, MEDIA)]
        .into_iter()
        .map(|(component, file)| {
            let ports = containers(file).into_values().flat_map(|c| under(&c, "ports"));
            (component, ports.collect())
        })
        .collect();
    for (component, ports) in answers {
        let door = doors.iter().find(|(named, _)| *named == component);
        let (_, door) = door.unwrap_or_else(|| panic!("{component:?} is asked nowhere"));
        assert_eq!(ports, [format!("- '{door}:{}'", door.port())]);
    }
}

/// What a managed host's file leaves out of the add-on's, where its installer writes it beside the file, and what it
/// has of its own.
const NOT_HERE: [&str; 10] = [
    "    build: .",
    "      UWU_ENGINE_URL: ${UWU_ENGINE_URL:?the engine's address on the shared network}",
    "      UWU_REPORT_URL: ${UWU_REPORT_URL:-}",
    "      UWU_REPORT_SECRET_FILE: ${UWU_REPORT_SECRET_FILE:-}",
    "      UWU_EGRESS_PROXY: ${UWU_EGRESS_PROXY:-}",
    "      UWU_KEPT_RUNS_MAX_GB: ${UWU_KEPT_RUNS_MAX_GB:-}",
    "      UWU_KEPT_RUNS_MIN_DAYS: ${UWU_KEPT_RUNS_MIN_DAYS:-}",
    "      - ${UWU_SECRETS_DIR:?a folder holding media.key}:/run/uwu:ro",
    "    depends_on: [media]",
    "    name: ${UWU_ENGINE_NETWORK:?the engine's Docker network}",
];
const ONLY_HERE: [&str; 16] = [
    "    logging:",
    "      driver: local",
    "      options: { max-size: 10m, max-file: '3' }",
    "    ports:",
    "      - '127.0.0.1:8080:8080'",
    "      UWU_ENGINE_URL: http://n8n:5678",
    "    secrets:",
    "      - source: media-key",
    "        target: /run/uwu/media.key",
    "    logging:",
    "      driver: local",
    "      options: { max-size: 10m, max-file: '3' }",
    "secrets:",
    "  media-key:",
    "    file: /var/lib/uwu-stacks/keys/media.key",
    "    name: n8n_default",
];

/// The lines of a file without these, each taken out once, in this order. The images are each file's own.
fn without(text: &'static str, some: &[&str]) -> Vec<&'static str> {
    let mut some = some.iter().peekable();
    let left = lines(text)
        .into_iter()
        .filter(|line| !line.trim_start().starts_with("image:"))
        .filter(|line| some.next_if(|next| *next == line).is_none())
        .collect();
    assert_eq!(some.next(), None, "a line that is not there");
    left
}

/// One service in two places: on a server its add-on's installer set up, and on one the agent runs. A limit or a lock
/// written into the first is not to be missing from the second.
#[test]
fn the_media_service_is_run_as_its_add_on_runs_it() {
    assert_eq!(without(MEDIA, &ONLY_HERE), without(ADD_ON, &NOT_HERE));
}

/// The names one file has for what the other makes.
#[test]
fn the_media_service_finds_the_engine_where_it_is() {
    assert!(ENGINE.contains("\nnetworks:\n  default:\n    name: n8n_default\n"));
    assert!(lines(MEDIA).ends_with(&["networks:", "  engine:", "    external: true", "    name: n8n_default"]));
    assert!(containers(ENGINE).contains_key("n8n"));
}

/// Root makes each component's key before the component is ever started, and keeps it under this name (`Installer`).
#[test]
fn each_component_is_handed_the_key_root_made_for_it() {
    assert!(INSTALL.contains("\nStateDirectory=uwu-stacks\n"));
    for (name, file, container, setting) in [
        ("engine", ENGINE, "n8n", "N8N_ENCRYPTION_KEY_FILE"),
        ("media", MEDIA, "media", "UWU_MEDIA_KEY_FILE"),
    ] {
        let kept = format!("\nsecrets:\n  {name}-key:\n    file: /var/lib/uwu-stacks/keys/{name}.key\n");
        assert!(file.contains(&kept), "{name}");
        let container = &containers(file)[container];
        let at = format!("/run/uwu/{name}.key");
        assert_eq!(
            under(container, "secrets"),
            [format!("- source: {name}-key"), format!("target: {at}")]
        );
        let settings = under(container, "environment");
        assert!(settings.contains(&format!("{setting}: {at}").as_str()), "{settings:?}");
    }
}

/// n8n writes its settings on its first start and does not see them to the disk. A power cut soon after leaves them empty,
/// or as long as they were and all zeros, and it never starts from either (2.47.3); with none it makes them again.
#[test]
fn settings_the_power_took_from_the_engine_are_made_again() {
    let n8n = &containers(ENGINE)["n8n"];
    let [tini, end, sh, c, look] = under(n8n, "entrypoint")[..] else {
        panic!("another way to start: {:?}", under(n8n, "entrypoint"));
    };
    assert_eq!([tini, end, sh, c], ["- tini", "- '--'", "- sh", "- '-c'"]);
    let disk = Disk::new();
    let home = &disk.home;
    let n8n_itself = home.join("start");
    fs::write(&n8n_itself, format!("cat {}/config || echo none\n", home.display())).unwrap_or_else(|e| panic!("{e}"));
    let look = look
        .trim_start_matches("- '")
        .trim_end_matches('\'')
        .replace("/home/node/.n8n", &home.display().to_string())
        .replace("/docker-entrypoint.sh", &format!("sh {}", n8n_itself.display()));
    for (settings, found) in [
        (None, "none\n"),
        (Some(""), "none\n"),
        (Some("\0\0\0\0"), "none\n"),
        (Some(r#"{ "encryptionKey": "its" }"#), r#"{ "encryptionKey": "its" }"#),
    ] {
        if let Some(settings) = settings {
            fs::write(home.join("config"), settings).unwrap_or_else(|e| panic!("{e}"));
        }
        let started = Command::new("sh")
            .args(["-c", &look])
            .output()
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(String::from_utf8_lossy(&started.stdout), found, "{settings:?}");
    }
}
