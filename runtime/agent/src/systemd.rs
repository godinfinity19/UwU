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

use crate::disk::kept;
use crate::home::Host;
use crate::product::now_ms;
use crate::ran::Ran;
use crate::release::{Action, Component};
use crate::stack::Stack;

/// The folder in the agent's home that Root's one-shots are handed their release from (`LoadCredential=` in their units).
const HANDED: &str = "handed";
const PACE: Duration = Duration::from_secs(3);
/// The service manager ends one of Root's one-shots in less (`TimeoutStartSec=` in their units, and the time to stop).
const ROOT_WITHIN: Duration = Duration::from_secs(25 * 60);
/// A component on the host's own loopback that takes longer than this does not answer.
const ANSWER_WITHIN: Duration = Duration::from_secs(2);
/// The most that is kept of why the service manager did not do something, in characters. systemd's own are about 200.
const WHY_MAX: usize = 1_000;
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
    /// Where Root tells a component of the images it is to run by next (`Installer`).
    pub told: PathBuf,
    pub doors: Vec<(Component, SocketAddr)>,
    /// How long the components have to answer.
    pub patience: Duration,
    /// How long Root's one-shots have to end with the release before.
    pub root_within: Duration,
    /// How long between two looks.
    pub pace: Duration,
}

impl Systemd {
    /// This host, for an agent at home in `home`, waiting `patience` for its components.
    pub fn new(home: PathBuf, patience: Duration) -> Self {
        Systemd {
            systemctl: PathBuf::from("/usr/bin/systemctl"),
            home,
            stacks: PathBuf::from("/var/lib/uwu-stacks"),
            told: PathBuf::from("/run/uwu-stacks"),
            doors: Component::ALL.map(|component| (component, door(component))).to_vec(),
            patience,
            root_within: ROOT_WITHIN,
            pace: PACE,
        }
    }

    /// The release whose artifact this is, under the one name Root's one-shots know it by. The link takes its name
    /// whole, so what is handed over is always one release.
    ///
    /// Root ends with the one before first: an agent that was stopped leaves a one-shot at work, and asked to start it
    /// again the service manager runs nothing new and says how that one ended. The step would be done, and what it
    /// installed would be the release before.
    fn hand(&self, artifact: &Path) -> io::Result<()> {
        let release = artifact.parent().ok_or(io::ErrorKind::InvalidInput)?;
        if !self.comes_to(self.root_within, || self.is_root_at_rest())? {
            return Err(io::Error::other("Root still works on the release before"));
        }
        let partial = self.home.join("handed.partial");
        match fs::remove_file(&partial) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
            _ => {}
        }
        symlink(release, &partial)?;
        fs::rename(&partial, self.home.join(HANDED))
    }

    /// What the service manager answers once it has done what it is asked. Where it has not, the error is its own words
    /// for why, which name the unit whose journal says the rest.
    fn ask(&self, words: &[&str]) -> io::Result<Vec<u8>> {
        let answer = Command::new(&self.systemctl)
            .arg("--no-ask-password")
            .args(words)
            .env_clear()
            .stdin(Stdio::null())
            .output()?;
        if answer.status.success() {
            return Ok(answer.stdout);
        }
        let why = String::from_utf8_lossy(&answer.stderr);
        let why: String = why.trim().chars().take(WHY_MAX).collect();
        Err(io::Error::other(if why.is_empty() {
            answer.status.to_string()
        } else {
            why
        }))
    }

    /// Whether none of Root's one-shots works, or waits to: one that waits for Docker to come up is `inactive` until it
    /// does, so it is their jobs that are asked for, and none is an empty answer.
    fn is_root_at_rest(&self) -> io::Result<bool> {
        let jobs = self.ask(&["list-jobs", "--no-legend", "uwu-fetch@*", "uwu-install@*"])?;
        Ok(jobs.is_empty())
    }

    fn install(&self, component: Component, artifact: &Path) -> io::Result<()> {
        self.hand(artifact)?;
        self.ask(&["start", installer(component)]).map(drop)
    }

    /// Have the component run by what the release says. What Root told it of stands in the host's memory, so it is told
    /// once more where the power went since. Whether it took that is read from its stack file, which its unit writes
    /// only as it starts it on them (`Taker`): the unit itself is up all the same, with what the component ran before.
    fn start_anew(&self, component: Component, artifact: &Path) -> io::Result<()> {
        let images = images_in(artifact, component)?;
        let is_told = images.is_some() && said_in(&self.told, component)? == images;
        if !is_told && said_in(&self.stacks, component)? != images {
            self.install(component, artifact)?;
        }
        self.renew(component)?;
        if said_in(&self.stacks, component)? == images {
            return Ok(());
        }
        Err(io::Error::other(format!(
            "{} was not started by what the release says: see the journal of its unit",
            component.name()
        )))
    }

    /// Have the component take what Root told it of. One that is up takes only what differs from what it runs
    /// (`ExecReload=`), so a customer's work is not stopped for a release that changes nothing of it. One that did not
    /// answer before and does not after was sick and differs in nothing: it is started anew. It has the time to come up
    /// first, since one that is busy, or was only just started, does not answer either.
    ///
    /// One that could not take it and answers goes on as it was. One that answers no more fell on the way, as when
    /// somebody else has its port: it is started, once, and its unit tries that again until it holds (`Restart=`),
    /// which the service manager never does with a reload.
    fn renew(&self, component: Component) -> io::Result<()> {
        if self.is_installed(component) && self.is_up(component) {
            let was_well = self.answers(component);
            let taken = self.ask(&["reload-or-restart", unit(component)]);
            if was_well && taken.is_ok() {
                return Ok(());
            }
            if self.comes_to(self.patience, || Ok(self.is_well(component)))? {
                return taken.map(drop);
            }
        }
        self.ask(&["restart", unit(component)]).map(drop)
    }

    /// Whether it is so by then, looked for at the host's pace. One look is always taken.
    fn comes_to(&self, within: Duration, is_so: impl Fn() -> io::Result<bool>) -> io::Result<bool> {
        let began = Instant::now();
        loop {
            if is_so()? {
                return Ok(true);
            }
            if began.elapsed() >= within {
                return Ok(false);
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

    /// One the release does not name leaves the host, whatever it has run.
    fn can_take(&self, component: Component, artifact: &Path) -> io::Result<bool> {
        let Some(images) = images_in(artifact, component)? else {
            return Ok(true);
        };
        Ok(Ran::of(component, &self.stacks)?.admits(&images))
    }

    /// Every ask waits for the unit's job, so this ends once it is done or failed.
    fn bring(&mut self, component: Component, artifact: &Path) -> io::Result<()> {
        self.hand(artifact)?;
        self.ask(&["start", fetcher(component)]).map(drop)
    }

    /// As above, a step ends once it is done or failed.
    fn run(&mut self, action: Action, artifact: &Path) -> io::Result<()> {
        match action {
            Action::Install(component) => self.install(component, artifact),
            Action::Restart(component) => self.start_anew(component, artifact),
        }
    }

    fn is_healthy(&mut self) -> bool {
        self.comes_to(self.patience, || Ok(self.are_well())).unwrap_or(false)
    }
}

/// The images a release has the component run by, as its stack file would say them; none when it does not name it.
fn images_in(artifact: &Path, component: Component) -> io::Result<Option<String>> {
    let stack = Stack::read(&fs::read(artifact)?).map_err(|_| io::Error::other("no stack document"))?;
    Ok(stack.file_of(component))
}

/// The images a file of the component's in this folder of Root's says.
fn said_in(folder: &Path, component: Component) -> io::Result<Option<String>> {
    kept(&folder.join(format!("{}.env", component.name())))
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
