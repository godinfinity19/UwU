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

const BOOT: &str = "etc/systemd/system/multi-user.target.d/uwu-components.conf";
const AGENT: &str = "etc/systemd/system/uwu-agent.service";
const FETCH: &str = "etc/systemd/system/uwu-fetch@.service";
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
    assert_eq!(
        laid.keys().collect::<Vec<_>>(),
        [RULE, BOOT, AGENT, COMPONENT, FETCH, INSTALL, USER]
    );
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
    for unit in [AGENT, FETCH, INSTALL, COMPONENT] {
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
            // under the one name Docker looks for its sign-ins by, in the folder it is pointed at
            "config.json:/etc/uwu-agent/registry.json",
            "manifest:/var/lib/uwu-agent/handed/manifest",
            "signature:/var/lib/uwu-agent/handed/signature",
            "artifact:/var/lib/uwu-agent/handed/artifact",
        ]
    );
    // a host brought no sign-in still installs: systemd fails a unit whose credential is not there, unless one is set
    assert_eq!(values(install, "SetCredential"), ["config.json:{}"]);
    // of the folders a component is run from, the one that says what it is to run by next and the one of what it has run
    let folders = ["StateDirectory", "ConfigurationDirectory", "RuntimeDirectory"].map(|key| values(install, key));
    assert_eq!(folders, [vec!["uwu-stacks"], vec![], vec!["uwu-stacks"]]);
}

/// Anybody on the host may read them, the agent among them, and only Root writes there. What a component is told stands
/// in the host's memory, where it outlives the program that told it and no reboot.
#[test]
fn root_s_folders_are_the_same_for_whoever_tells_a_component_and_for_the_component() {
    let laid = laid();
    for unit in [FETCH, INSTALL, COMPONENT] {
        for key in ["StateDirectory", "RuntimeDirectory"] {
            assert_eq!(values(&laid[unit], key), ["uwu-stacks"], "{unit}");
            assert_eq!(values(&laid[unit], &format!("{key}Mode")), ["0755"], "{unit}");
        }
        assert_eq!(values(&laid[unit], "RuntimeDirectoryPreserve"), ["yes"], "{unit}");
        assert_eq!(values(&laid[unit], "UMask"), ["0022"], "{unit}");
    }
    assert_eq!(values(&laid[COMPONENT], "ConfigurationDirectory"), ["uwu-stacks"]);
    assert_eq!(values(&laid[COMPONENT], "ConfigurationDirectoryMode"), ["0755"]);
}

/// Both are Root's, and both are handed what the agent says to: a lock or a limit written into the one is not to be
/// missing from the other. They differ in the word their program is started with, and in what they say of themselves.
#[test]
fn root_s_fetch_is_handed_and_held_as_its_install_is() {
    let laid = laid();
    assert_eq!(values(&laid[FETCH], "ExecStart"), ["/usr/local/bin/uwu-agent fetch %i"]);
    let held = |unit: &str| -> Vec<String> {
        laid[unit]
            .lines()
            .filter(|line| !line.is_empty() && !line.starts_with('#') && !line.starts_with("Description="))
            .map(|line| line.replace("uwu-agent fetch %i", "uwu-agent install %i"))
            .collect()
    };
    assert_eq!(held(FETCH), held(INSTALL));
}

#[test]
fn a_component_takes_what_root_told_it_of_and_runs_by_what_its_files_say() {
    let laid = laid();
    let component = &laid[COMPONENT];
    let images = "/var/lib/uwu-stacks/%i.env";
    // either will do: on its first start it was only told
    assert_eq!(
        values(component, "ConditionPathExists"),
        [&format!("|{images}"), "|/run/uwu-stacks/%i.env"]
    );
    // before anything else, since from there on its files say what it is started on
    let take = "-/usr/local/bin/uwu-agent take %i";
    let compose = "/usr/bin/docker compose --project-name uwu-%i";
    // detached, so that no word of a customer's passes through the host's own log
    let up = format!(
        "{compose} --env-file {images} --file /etc/uwu-stacks/%i.yaml up --detach --quiet-pull --remove-orphans"
    );
    // what does not run is made anew and never started again: Docker 29 starts a container that once found its port taken
    // without that port. Nothing that runs is touched, and where this fails the line after it says why
    let anew = format!("-{compose} rm --force");
    assert_eq!(values(component, "ExecStartPre"), [take, &anew]);
    assert_eq!(values(component, "ExecStart"), [up.as_str()]);
    // told of a release while it is up, it is brought to it the same way: Compose touches only what differs
    assert_eq!(values(component, "ExecReload"), [take, &anew, &up]);
    assert_eq!(values(component, "RemainAfterExit"), ["yes"]);
    // of a Docker that is there, or Compose waits for one that waits for it; and by its name alone: a component that has
    // left the host has no files to be stopped by
    let is_there = "/usr/bin/systemctl is-active --quiet docker.service".to_owned();
    assert_eq!(values(component, "ExecStop"), [is_there, format!("{compose} stop")]);
}

/// What requires a service is given up on for good when that fails to start, and nobody is there to start it again; what
/// is a part of one is only stopped and started with it. Seen on systemd 255 (`rehearsal/run.sh`).
#[test]
fn a_component_waits_for_docker_and_does_not_fall_with_it() {
    let component = &laid()[COMPONENT];
    assert!(values(component, "Requires").is_empty());
    for key in ["Wants", "PartOf", "After"] {
        assert_eq!(values(component, key), ["docker.service"], "{key}");
    }
    assert_eq!(values(component, "Restart"), ["on-failure"]);
}

/// A server becomes its customer's own, who may take the agent away: his engine goes on after a reboot all the same.
#[test]
fn the_boot_starts_every_component_and_the_agent_starts_none() {
    let laid = laid();
    let every: Vec<String> = Component::ALL
        .map(|c| format!("uwu-component@{}.service", c.name()))
        .to_vec();
    assert_eq!(values(&laid[BOOT], "Wants"), [every.join(" ")]);
    assert_eq!(values(&laid[AGENT], "Wants"), ["network-online.target"]);
    // neither the boot nor a component counts on anything of the agent's: a line that begins with `=-` may fail, and one
    // whose program is gone does no more than that
    for unit in [BOOT, COMPONENT] {
        let mut told = laid[unit].lines().filter(|line| !line.starts_with('#'));
        assert!(
            told.all(|line| !line.contains("uwu-agent") || line.contains("=-")),
            "{unit}"
        );
    }
}

/// The document the product writes for a first boot (`tests/contract/first-boot`).
fn first_boot() -> Value {
    let fixture: Value = serde_json::from_str(include_str!("contract/first-boot/prepared.json"))
        .unwrap_or_else(|e| panic!("a fixture that is not JSON: {e}"));
    let document = fixture["document"].as_str().unwrap_or_default();
    serde_json::from_str(document.trim_start_matches("#cloud-config\n")).unwrap_or_else(|e| panic!("{e}"))
}

/// The files that boot leaves, each by its path.
fn written() -> BTreeMap<String, Value> {
    first_boot()["write_files"]
        .as_array()
        .map_or(&[][..], Vec::as_slice)
        .iter()
        .map(|file| (file["path"].as_str().unwrap_or_default().to_owned(), file.clone()))
        .collect()
}

/// What the first boot leaves among the host's settings is the one file that lets it in, Root's alone to read, and the
/// agent is handed nothing beside it. Root's two units also read a sign-in to an image registry, and go on without one
/// where it was never written, as after every first boot.
#[test]
fn the_units_are_handed_what_the_first_boot_wrote_and_a_sign_in_only_where_there_is_one() {
    let mut written = written();
    written.retain(|path, _| path.starts_with("/etc/uwu-agent/"));
    let laid = laid();
    let handed = |unit: &str| -> BTreeSet<String> {
        values(&laid[unit], "LoadCredential")
            .into_iter()
            .filter_map(|credential| Some(credential.split_once(':')?.1.to_owned()))
            .filter(|path| path.starts_with("/etc/"))
            .collect()
    };
    let lets_it_in = BTreeSet::from(["/etc/uwu-agent/enrollment.json".to_owned()]);
    assert_eq!(written.keys().cloned().collect::<BTreeSet<_>>(), lets_it_in);
    assert_eq!(handed(AGENT), lets_it_in);
    for unit in [FETCH, INSTALL] {
        let beside: Vec<String> = handed(unit).difference(&lets_it_in).cloned().collect();
        assert_eq!(beside, ["/etc/uwu-agent/registry.json"], "{unit}");
        assert_eq!(values(&laid[unit], "SetCredential"), ["config.json:{}"], "{unit}");
    }
    for (path, file) in written {
        assert_eq!(
            (&file["owner"], &file["permissions"]),
            (&"root:root".into(), &"0600".into()),
            "{path}"
        );
    }
}

/// Root's install brings only the images Docker lacks, so one that Docker says it has must be whole, whenever the power
/// was cut. containerd 2.2.1, left to itself, said so while files were still missing from the disk 15 seconds after a pull.
#[test]
fn docker_says_it_has_an_image_once_its_files_are_on_the_disk() {
    let settings = &written()["/etc/containerd/config.toml"]["content"];
    let synced = "\n[plugins.'io.containerd.service.v1.diff-service']\n  sync_fs = true\n";
    assert!(
        settings.as_str().is_some_and(|said| said.ends_with(synced)),
        "{settings}"
    );
}

/// What the first boot asks Ubuntu's archive for.
fn brought() -> Vec<String> {
    let written = written();
    let script = written["/usr/local/sbin/uwu-first-boot"]["content"]
        .as_str()
        .unwrap_or_default();
    let (_, asked) = script
        .split_once(" install ")
        .unwrap_or_else(|| panic!("a first boot that installs nothing"));
    let (packages, _) = asked.split_once(" || ").unwrap_or((asked, ""));
    packages.split(' ').map(str::to_owned).collect()
}

/// What the files name that is neither ours nor systemd's, which every host has: programs, Docker's plugins, services
/// and polkit, which reads the rule.
fn needed(laid: &BTreeMap<String, String>) -> BTreeSet<String> {
    let mut needed = BTreeSet::from(["polkit".to_owned()]);
    for unit in [BOOT, AGENT, FETCH, INSTALL, COMPONENT].map(|name| &laid[name]) {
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
    let there = [
        "/usr/local/bin/uwu-agent",
        "/usr/bin/systemctl",
        "network-online.target",
    ];
    needed.retain(|name| !name.starts_with("uwu-") && !there.contains(&name.as_str()));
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
