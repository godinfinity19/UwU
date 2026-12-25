//! The files the program lays on a managed host at its first boot (`uwu-agent setup`), and what each of them counts on:
//! in the others, and in the packages that boot brings. No systemd and no polkit runs here, so what is held is that they
//! name the same things.

mod common;

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;

use common::machine::Disk;
use serde_json::Value;
use uwu_agent::{lay_host_files, Component};

const AGENT: &str = "etc/systemd/system/uwu-agent.service";
const INSTALL: &str = "etc/systemd/system/uwu-install@.service";
const COMPONENT: &str = "etc/systemd/system/uwu-component@.service";
const RULE: &str = "etc/polkit-1/rules.d/50-uwu-agent.rules";
const USER: &str = "etc/sysusers.d/uwu-agent.conf";

/// Every file under `dir`, by its path from there.
fn files(dir: &Path, root: &Path, found: &mut BTreeMap<String, String>) {
    for entry in fs::read_dir(dir).unwrap_or_else(|e| panic!("{}: {e}", dir.display())) {
        let path = entry.unwrap_or_else(|e| panic!("{e}")).path();
        if path.is_dir() {
            files(&path, root, found);
            continue;
        }
        let mode = fs::metadata(&path)
            .unwrap_or_else(|e| panic!("{e}"))
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o644, "{}", path.display());
        let name = path.strip_prefix(root).unwrap_or(&path).to_string_lossy().into_owned();
        found.insert(name, fs::read_to_string(&path).unwrap_or_else(|e| panic!("{e}")));
    }
}

fn laid() -> BTreeMap<String, String> {
    let disk = Disk::new();
    // a first boot that was cut short begins again
    for _ in 0..2 {
        lay_host_files(&disk.home).unwrap_or_else(|e| panic!("{e}"));
    }
    let mut found = BTreeMap::new();
    files(&disk.home, &disk.home, &mut found);
    found
}

fn values<'t>(unit: &'t str, key: &str) -> Vec<&'t str> {
    unit.lines()
        .filter_map(|line| line.strip_prefix(key)?.strip_prefix('='))
        .collect()
}

#[test]
fn lays_the_units_the_rule_and_the_user_and_nothing_else() {
    let laid = laid();
    assert_eq!(laid.keys().collect::<Vec<_>>(), [RULE, AGENT, COMPONENT, INSTALL, USER]);
    assert_eq!(laid[AGENT], include_str!("../deploy/uwu-agent.service"));
}

#[test]
fn a_disk_that_takes_no_file_says_so() {
    assert!(lay_host_files(Path::new("/dev/null")).is_err());
}

#[test]
fn the_agent_runs_as_the_one_user_the_rule_knows_with_no_other_power() {
    let laid = laid();
    let agent = &laid[AGENT];
    assert_eq!(values(agent, "User"), ["uwu-agent"]);
    assert_eq!(values(agent, "Group"), ["uwu-agent"]);
    assert!(laid[USER].contains("\nu uwu-agent "));
    assert!(laid[RULE].contains(r#"subject.user !== "uwu-agent""#));
    assert_eq!(values(agent, "CapabilityBoundingSet"), [""]);
    assert_eq!(values(agent, "NoNewPrivileges"), ["yes"]);
    // Docker's socket is Root's power, whoever holds it
    for unit in [AGENT, INSTALL, COMPONENT] {
        for key in [
            "SupplementaryGroups",
            "ReadWritePaths",
            "BindPaths",
            "AmbientCapabilities",
        ] {
            let given: Vec<&str> = values(&laid[unit], key).into_iter().filter(|v| !v.is_empty()).collect();
            assert_eq!(given, Vec::<&str>::new(), "{unit} {key}");
        }
    }
}

#[test]
fn root_s_one_shot_is_handed_what_the_agent_keeps_and_what_the_first_boot_left() {
    let laid = laid();
    let install = &laid[INSTALL];
    assert_eq!(values(install, "ExecStart"), ["/usr/local/bin/uwu-agent install %i"]);
    assert_eq!(
        values(install, "LoadCredential"),
        [
            values(&laid[AGENT], "LoadCredential")[0],
            "manifest:/var/lib/uwu-agent/handed/manifest",
            "signature:/var/lib/uwu-agent/handed/signature",
            "artifact:/var/lib/uwu-agent/handed/artifact",
        ]
    );
    // the two folders a component is run from, each the one its unit reads
    for key in ["StateDirectory", "ConfigurationDirectory"] {
        assert_eq!(values(install, key), ["uwu-stacks"]);
        assert_eq!(values(install, &format!("{key}Mode")), ["0755"]);
    }
}

#[test]
fn an_installed_component_runs_by_what_root_wrote_and_after_every_boot() {
    let laid = laid();
    let component = &laid[COMPONENT];
    let images = "/var/lib/uwu-stacks/%i.env";
    assert_eq!(values(component, "ConditionPathExists"), [images]);
    let compose = "/usr/bin/docker compose --project-name uwu-%i";
    // detached, so that no word of a customer's passes through the host's own log
    let up = format!(
        "{compose} --env-file {images} --file /etc/uwu-stacks/%i.yaml up --detach --quiet-pull --remove-orphans"
    );
    assert_eq!(values(component, "ExecStart"), [up]);
    assert_eq!(values(component, "RemainAfterExit"), ["yes"]);
    // by its name alone: a component that has left the host has no files to be stopped by
    assert_eq!(values(component, "ExecStop"), [format!("{compose} stop")]);
    let every: Vec<String> = Component::ALL
        .map(|c| format!("uwu-component@{}.service", c.name()))
        .to_vec();
    assert_eq!(
        values(&laid[AGENT], "Wants"),
        ["network-online.target", &every.join(" ")]
    );
}

/// What the first boot asks Ubuntu's archive for, in the document the product writes (`tests/contract/first-boot`).
fn brought() -> Vec<String> {
    let fixture: Value = serde_json::from_str(include_str!("contract/first-boot/prepared.json"))
        .unwrap_or_else(|e| panic!("a fixture that is not JSON: {e}"));
    let document = fixture["document"].as_str().unwrap_or_default();
    let (_, asked) = document
        .split_once(" install ")
        .unwrap_or_else(|| panic!("a first boot that installs nothing"));
    let (packages, _) = asked.split_once(" && ").unwrap_or((asked, ""));
    packages.split(' ').map(str::to_owned).collect()
}

/// What the files name that is neither ours nor systemd's, which every host has: programs, Docker's plugins, services
/// and polkit, which reads the rule.
fn needed(laid: &BTreeMap<String, String>) -> BTreeSet<String> {
    let mut needed = BTreeSet::from(["polkit".to_owned()]);
    for unit in [AGENT, INSTALL, COMPONENT].map(|name| &laid[name]) {
        for command in unit
            .lines()
            .filter(|line| line.starts_with("Exec"))
            .filter_map(|line| Some(line.split_once('=')?.1))
        {
            let mut words = command.trim_start_matches(['-', '+', '!', '@', ':']).split(' ');
            let program = words.next().unwrap_or_default();
            if program == "/usr/bin/docker" {
                needed.insert(format!("docker {}", words.next().unwrap_or_default()));
            }
            needed.insert(program.to_owned());
        }
        for key in ["Requires", "Requisite", "BindsTo", "Wants"] {
            needed.extend(values(unit, key).join(" ").split_whitespace().map(str::to_owned));
        }
    }
    needed.retain(|name| {
        !name.starts_with("uwu-") && !["/usr/local/bin/uwu-agent", "network-online.target"].contains(&name.as_str())
    });
    needed
}

/// A host counts on nothing the provider's image may lack: on the first one that ran, no step of ours had brought Docker.
#[test]
fn the_first_boot_brings_whatever_the_files_need_beyond_systemd() {
    // each in the package of Ubuntu 24.04 that holds it, read from the packages themselves
    let held_by = BTreeMap::from([
        ("/usr/bin/docker", "docker.io"),
        ("docker compose", "docker-compose-v2"),
        ("docker.service", "docker.io"),
        ("polkit", "polkitd"),
    ]);
    let needed = needed(&laid());
    assert_eq!(
        needed.iter().map(String::as_str).collect::<Vec<_>>(),
        held_by.keys().copied().collect::<Vec<_>>()
    );
    let brought = brought();
    for (need, package) in held_by {
        assert!(
            brought.iter().any(|name| name == package),
            "nobody brings {need}: {brought:?}"
        );
    }
}
