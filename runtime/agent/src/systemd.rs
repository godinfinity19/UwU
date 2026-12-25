//! The machine as systemd runs it: `Host` on a real server.
//!
//! The agent has no power there of its own. It asks the service manager for units that were on the host before any
//! release, by names that stand in this file, and one rule of the host's lets it ask for those and nothing else
//! (`deploy/50-uwu-agent.rules`). So a release never puts a word into a command: it chooses which of twelve fixed requests
//! are made, and Root's own one-shots read the rest from the files the agent kept (`Installer`).
//!
//! It never holds Docker's socket, which is Root's power under another name, and starts no shell.

use std::fs;
use std::io::{self, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use crate::home::Host;
use crate::product::now_ms;
use crate::release::{Action, Component};

/// The folder in the agent's home that Root's one-shots are handed their release from (`LoadCredential=` in their units).
const HANDED: &str = "handed";
const PACE: Duration = Duration::from_secs(3);
/// A component on the host's own loopback that takes longer than this does not answer.
const ANSWER_WITHIN: Duration = Duration::from_secs(2);
/// The start of every answer that says a component is well.
const WELL: [&[u8]; 2] = [b"HTTP/1.1 200", b"HTTP/1.0 200"];

/// The host's service manager, and where its components answer.
#[derive(Clone, Debug)]
pub struct Systemd {
    pub systemctl: PathBuf,
    /// The agent's home.
    pub home: PathBuf,
    /// Where Root keeps the stack file of each installed component.
    pub stacks: PathBuf,
    pub doors: Vec<(Component, SocketAddr)>,
    /// How long the components have to answer, and how long between two looks.
    pub patience: Duration,
    pub pace: Duration,
}

impl Systemd {
    /// This host, for an agent at home in `home`, waiting `patience` for its components.
    pub fn new(home: PathBuf, patience: Duration) -> Self {
        Systemd {
            systemctl: PathBuf::from("/usr/bin/systemctl"),
            home,
            stacks: PathBuf::from("/var/lib/uwu-stacks"),
            doors: Component::ALL.map(|component| (component, door(component))).to_vec(),
            patience,
            pace: PACE,
        }
    }

    /// The release whose artifact this is, under the one name Root's one-shots know it by. The link takes its name
    /// whole, so what is handed over is always one release.
    fn hand(&self, artifact: &Path) -> io::Result<()> {
        let release = artifact.parent().ok_or(io::ErrorKind::InvalidInput)?;
        let partial = self.home.join("handed.partial");
        match fs::remove_file(&partial) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
            _ => {}
        }
        symlink(release, &partial)?;
        fs::rename(&partial, self.home.join(HANDED))
    }

    fn ask(&self, words: &[&str]) -> io::Result<()> {
        let status = Command::new(&self.systemctl)
            .arg("--no-ask-password")
            .args(words)
            .env_clear()
            .stdin(Stdio::null())
            .status()?;
        if status.success() {
            Ok(())
        } else {
            Err(io::Error::other("the service manager did not do it"))
        }
    }

    /// Have the component run what Root's one-shot wrote. One that is up takes only what differs from what it runs
    /// (`ExecReload=`), so a customer's work is not stopped for a release that changes nothing of it. One that did not
    /// answer before and does not after was sick and differs in nothing: it is started anew. It has the time to come up
    /// first, since one that is busy, or was only just started, does not answer either.
    fn renew(&self, component: Component) -> io::Result<()> {
        if self.is_installed(component) && self.is_up(component) {
            let was_well = self.answers(component);
            self.ask(&["reload-or-restart", unit(component)])?;
            if was_well || self.comes_to(|| self.is_well(component)) {
                return Ok(());
            }
        }
        self.ask(&["restart", unit(component)])
    }

    /// Whether it is so within the components' time to come up.
    fn comes_to(&self, is_so: impl Fn() -> bool) -> bool {
        let began = Instant::now();
        loop {
            if is_so() {
                return true;
            }
            if began.elapsed() >= self.patience {
                return false;
            }
            thread::sleep(self.pace);
        }
    }

    fn are_well(&self) -> bool {
        let mut installed = Component::ALL
            .into_iter()
            .filter(|component| self.is_installed(*component))
            .peekable();
        installed.peek().is_some() && installed.all(|component| self.is_well(component))
    }

    fn is_well(&self, component: Component) -> bool {
        self.is_up(component) && self.answers(component)
    }

    fn is_installed(&self, component: Component) -> bool {
        self.stacks.join(format!("{}.env", component.name())).is_file()
    }

    fn is_up(&self, component: Component) -> bool {
        self.ask(&["is-active", "--quiet", unit(component)]).is_ok()
    }

    fn answers(&self, component: Component) -> bool {
        let door = self.doors.iter().find(|(named, _)| *named == component);
        door.is_some_and(|(_, address)| answers(*address, question(component)).unwrap_or(false))
    }
}

impl Host for Systemd {
    fn now_ms(&self) -> u64 {
        now_ms()
    }

    /// Every ask waits for the unit's job, so this ends once it is done or failed.
    fn bring(&mut self, component: Component, artifact: &Path) -> io::Result<()> {
        self.hand(artifact)?;
        self.ask(&["start", fetcher(component)])
    }

    /// As above, a step ends once it is done or failed.
    fn run(&mut self, action: Action, artifact: &Path) -> io::Result<()> {
        match action {
            Action::Install(component) => {
                self.hand(artifact)?;
                self.ask(&["start", installer(component)])
            }
            Action::Restart(component) => self.renew(component),
        }
    }

    fn is_healthy(&mut self) -> bool {
        self.comes_to(|| self.are_well())
    }
}

/// The unit a component runs as.
fn unit(component: Component) -> &'static str {
    match component {
        Component::Engine => "uwu-component@engine.service",
        Component::Media => "uwu-component@media.service",
        Component::VaultRuntime => "uwu-component@vault-runtime.service",
    }
}

/// Root's one-shot that brings a component's images.
fn fetcher(component: Component) -> &'static str {
    match component {
        Component::Engine => "uwu-fetch@engine.service",
        Component::Media => "uwu-fetch@media.service",
        Component::VaultRuntime => "uwu-fetch@vault-runtime.service",
    }
}

/// Root's one-shot that installs a component.
fn installer(component: Component) -> &'static str {
    match component {
        Component::Engine => "uwu-install@engine.service",
        Component::Media => "uwu-install@media.service",
        Component::VaultRuntime => "uwu-install@vault-runtime.service",
    }
}

/// Where a component answers: on the host's loopback, where its shape publishes it and nothing outside can reach.
fn door(component: Component) -> SocketAddr {
    let port = match component {
        Component::Engine => 5678,
        Component::Media => 8080,
        Component::VaultRuntime => 8090,
    };
    SocketAddr::from(([127, 0, 0, 1], port))
}

/// What a component is asked there. The engine listens before its database is where its version needs it, and says on
/// `/healthz` that it is well all the while.
fn question(component: Component) -> &'static str {
    match component {
        Component::Engine => "/healthz/readiness",
        Component::Media | Component::VaultRuntime => "/healthz",
    }
}

/// Whether what listens there says it is well. A connection alone says nothing: Docker takes it for a container that is
/// not up.
fn answers(address: SocketAddr, question: &str) -> io::Result<bool> {
    let mut stream = TcpStream::connect_timeout(&address, ANSWER_WITHIN)?;
    stream.set_read_timeout(Some(ANSWER_WITHIN))?;
    stream.set_write_timeout(Some(ANSWER_WITHIN))?;
    stream.write_all(format!("GET {question} HTTP/1.0\r\nHost: localhost\r\n\r\n").as_bytes())?;
    let mut start = [0; WELL[0].len()];
    stream.read_exact(&mut start)?;
    Ok(WELL.contains(&&start[..]))
}
