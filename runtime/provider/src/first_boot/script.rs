//! What the host itself runs until it is ready.

use crate::limits::Agent;

/// Cloudflare's ceiling for one static file, 25 MiB (its Workers limits page, read 2026-12-22); the program is 2 MB.
const PROGRAM_BYTES_MAX: u32 = 25 * 1024 * 1024;
/// Where the program is brought before it is known to be ours, in memory; only Root writes there.
const BROUGHT: &str = "/run/uwu-agent.new";
/// The path the agent's units name.
const PROGRAM: &str = "/usr/local/bin/uwu-agent";
/// There once all the host runs its agent by is on its disk: the first boot is over, and no later one does it again.
const READY: &str = "/etc/uwu-agent/ready";

/// What prepares the host, from its beginning each time: every step of it may be taken again.
pub(super) const FILE: &str = "/usr/local/sbin/uwu-first-boot";
/// The unit the host is prepared by.
pub(super) const UNIT: &str = "uwu-first-boot.service";
/// Where systemd reads that unit.
pub(super) const UNIT_FILE: &str = "/etc/systemd/system/uwu-first-boot.service";
/// What makes every later boot start it as well, until the host is ready.
pub(super) const BOOT_FILE: &str = "/etc/systemd/system/multi-user.target.d/uwu-first-boot.conf";

/// What a host is brought from Ubuntu's own archive, whether or not the provider's image holds it: Docker with Compose,
/// which run its components, and AppArmor, which Docker confines them with and only recommends; polkit, which reads the
/// agent's one rule; curl and the roots it and the agent know the product's address by.
const PACKAGES: &str = "apparmor ca-certificates curl docker-compose-v2 docker.io polkitd";

/// Said to the host at every boot, before cloud-init writes a file and before a socket is opened: until the host is
/// ready its disk is waited for, and SSH, which nobody of ours signs in by, is kept from starting for good.
///
/// cloud-init notes that it has written its files, and never writes them again, up to half a minute before their words
/// are on the disk: a power cut in that time leaves each of them there and empty. `FILE` ends the waiting, since the
/// packages would take several times as long.
pub(super) fn first_of_all() -> String {
    format!("[ -e {READY} ] || {{ mount -o remount,sync /; systemctl mask --now ssh.socket ssh.service; }}")
}

/// `UNIT`. A try that fails is followed by another, a second later at first and ten minutes later at the most, for as
/// long as it takes: Ubuntu's archive or the product may be down, or dpkg's lock another's. What it says is in the
/// journal under its name, and on the console, which a provider shows where nobody can sign in. It waits for the stage
/// of cloud-init that hands out passwords, so that `FILE` finds each of them.
pub(super) fn until_ready() -> String {
    format!(
        "[Unit]
Description=UwUMat9 first boot
ConditionPathExists=!{READY}
Wants=network-online.target
After=network-online.target cloud-config.service
StartLimitIntervalSec=0

[Service]
Type=exec
ExecStart=/bin/sh {FILE}
StandardOutput=journal+console
Restart=on-failure
RestartSec=1
RestartSteps=10
RestartMaxDelaySec=600
"
    )
}

/// Has every boot start the unit from the moment it is written: an enabled one would first wait for the one command.
pub(super) fn at_every_boot() -> String {
    format!("[Unit]\nWants={UNIT}\n")
}

/// `FILE`, for `sh`: each step is taken only if the one before it worked, so a host Docker did not come to is left with
/// no agent. It says each step as it takes it. `runtime/agent/tests/first-boot.sh` runs it.
pub(super) fn prepares_host(agent: &Agent) -> String {
    let Agent { door, program, .. } = agent;
    let once =
        format!("--fail --silent --show-error --proto '=https' --max-filesize {PROGRAM_BYTES_MAX} --max-time 300");
    let mut steps = vec!["set -ex".to_owned(), "mount -o remount,async /".to_owned()];
    steps.extend(bring_packages());
    steps.extend([
        // a Docker that does not start is an error of its own: its package says nothing of it
        "systemctl enable --now docker.service".to_owned(),
        format!("curl {once} --output {BROUGHT} '{door}/agent/uwu-agent-{program}'"),
        format!("echo '{program}  {BROUGHT}' | sha256sum --check --strict --quiet"),
        format!("install -m 0755 {BROUGHT} {PROGRAM}"),
        // the units, the user they run as and the one rule that user is under, all held in the program
        // (`runtime/agent/src/host_files.rs`)
        format!("{PROGRAM} setup"),
        "systemd-sysusers /etc/sysusers.d/uwu-agent.conf".to_owned(),
        "systemctl daemon-reload".to_owned(),
        "systemctl enable uwu-agent.service".to_owned(),
        lock_passwords(),
        // the product lets a host in by its key once, so all it runs the agent by outlives a power cut from here on
        "sync".to_owned(),
        format!("touch {READY}"),
        "systemctl start uwu-agent.service".to_owned(),
    ]);
    steps.iter().map(|step| format!("{step}\n")).collect()
}

/// No password on the host works, an empty one included. An account that has none to lock is passed over.
fn lock_passwords() -> String {
    let with_one = r"sed -n 's/^\([^:]*\):[^!*].*/\1/p' /etc/shadow";
    format!(r#"for who in $({with_one}); do passwd --lock "$who"; done"#)
}

/// The packages, nobody asked anything, and a file the host has its own way stays its own.
///
/// A power cut leaves some of them half done. dpkg ends what it can by itself and answers 1 for a package it cannot,
/// which apt then does: it brings what a package was unpacked ahead of, and unpacks again the one the cut fell in, which
/// has to be named, since apt takes it for installed. `runtime/agent/tests/rehearsal/packages.sh` makes each of these.
/// dpkg's other answers are no work for apt: 2 is a lock that another program holds, as Ubuntu's own upgrade does in a
/// server's first minutes, and going on would take away what that one is unpacking.
///
/// A download that a cut spoiled, which apt would find bad at every try and never bring again, goes with the try that
/// failed: an update that is told of no source keeps no list. apt does it behind its own lock, so the lists that another
/// is fetching just then, as Ubuntu's own update does in those minutes too, are let be.
fn bring_packages() -> [String; 4] {
    let install = "apt-get --quiet --yes --option Dpkg::Options::=--force-confold --no-install-recommends install";
    let no_source = "--option Dir::Etc::SourceList=/dev/null --option Dir::Etc::SourceParts=/dev/null";
    let flagged = r"dpkg-query --show --showformat '${db:Status-Eflag} ${binary:Package}\n'";
    [
        "export DEBIAN_FRONTEND=noninteractive".to_owned(),
        "dpkg --force-confold --configure -a || [ $? -eq 1 ]".to_owned(),
        format!("again=$({flagged} | sed -n 's/^reinstreq /--reinstall /p')"),
        format!(
            "apt-get --quiet update && ( {install} --fix-broken; {install} $again {PACKAGES} ) || {{ apt-get --quiet {no_source} update && apt-get clean; exit 1; }}"
        ),
    ]
}
