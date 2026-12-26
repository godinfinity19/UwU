//! A host in memory, and a home on the disk under the temporary directory: what an agent is run on in these tests. The
//! machine keeps what was installed and restarted across the agent's reboots, and can go down in the middle of a step.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use uwu_agent::{Action, Component, Halt, Home, Host, Systemd, Verdict};

use super::platter::{go_down, unless_it_goes_down, Platter};
use super::root::Root;
use super::{Fnv, Signed, NOW};

/// When the power goes, counted in what the agent asks of the machine.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cut {
    /// Asked, and not begun.
    Before(u32),
    /// Done, and the agent never heard.
    After(u32),
}

pub struct Machine {
    pub now_ms: u64,
    /// What each component was last started by, as the bytes of that release.
    pub started: BTreeMap<&'static str, Vec<u8>>,
    /// What was asked of it, in order; a health check is "health".
    pub asked: Vec<String>,
    /// The artifacts whose components never answer.
    pub sick: Vec<&'static [u8]>,
    /// The steps that fail, by what was asked, and how often.
    pub fails: BTreeMap<&'static str, u32>,
    /// Asked of the machine, it takes the whole host down, every time.
    pub deadly: Option<&'static str>,
    pub cuts: Vec<Cut>,
    /// Root's half of each step, as `Systemd` has it done, where the releases are really signed.
    pub root: Option<Root>,
}

impl Machine {
    pub fn new() -> Self {
        Machine {
            now_ms: NOW,
            started: BTreeMap::new(),
            asked: Vec::new(),
            sick: Vec::new(),
            fails: BTreeMap::new(),
            deadly: None,
            cuts: Vec::new(),
            root: None,
        }
    }

    pub fn runs(&self, component: Component) -> Option<&[u8]> {
        self.started.get(component.name()).map(Vec::as_slice)
    }

    fn asked_for(&mut self, what: String) -> u32 {
        self.asked.push(what);
        self.asked.len() as u32
    }

    fn cut(&self, at: Cut) {
        if self.cuts.contains(&at) {
            go_down();
        }
    }

    /// Asked for `what`, it does it, unless it fails or the host goes down under it. The number of the ask.
    fn begun(&mut self, what: &str) -> io::Result<u32> {
        let nth = self.asked_for(what.to_owned());
        self.cut(Cut::Before(nth));
        if self.deadly == Some(what) {
            go_down();
        }
        if let Some(left) = self.fails.get_mut(what).filter(|left| **left > 0) {
            *left -= 1;
            return Err(io::Error::other(format!("{what} failed")));
        }
        Ok(nth)
    }
}

impl Host for Machine {
    fn now_ms(&self) -> u64 {
        self.now_ms
    }

    /// As a real host tells, from what Root wrote there; one without Root can take anything.
    fn can_take(&self, component: Component, artifact: &Path) -> io::Result<bool> {
        let Some(root) = &self.root else {
            return Ok(true);
        };
        let host = Systemd {
            stacks: root.stacks(),
            ..Systemd::new(PathBuf::new(), Duration::ZERO)
        };
        host.can_take(component, artifact)
    }

    fn bring(&mut self, component: Component, artifact: &Path) -> io::Result<()> {
        let nth = self.begun(&format!("fetch {}", component.name()))?;
        if let (Some(root), Some(folder)) = (&self.root, artifact.parent()) {
            root.fetch_from(folder, component)?;
        }
        self.cut(Cut::After(nth));
        Ok(())
    }

    fn run(&mut self, action: Action, artifact: &Path) -> io::Result<()> {
        let (what, component) = match action {
            Action::Install(c) => (format!("install {}", c.name()), c),
            Action::Restart(c) => (format!("restart {}", c.name()), c),
        };
        let nth = self.begun(&what)?;
        let is_start = matches!(action, Action::Restart(_));
        if let (Some(root), Some(folder)) = (&self.root, artifact.parent()) {
            let step = if is_start { Root::start_from } else { Root::fetch_from };
            step(root, folder, component)?;
        }
        if is_start {
            self.started.insert(component.name(), fs::read(artifact)?);
        }
        self.cut(Cut::After(nth));
        Ok(())
    }

    fn is_healthy(&mut self) -> bool {
        let nth = self.asked_for("health".to_owned());
        self.cut(Cut::Before(nth));
        if self.deadly == Some("health") {
            go_down();
        }
        let answers = !self.started.values().any(|bytes| self.sick.contains(&bytes.as_slice()));
        self.cut(Cut::After(nth));
        answers
    }
}

/// The agent's home, private to it, gone with the test.
pub struct Disk {
    pub home: PathBuf,
    pub platter: Rc<Platter>,
}

static DISKS: AtomicU32 = AtomicU32::new(0);

impl Disk {
    pub fn new() -> Self {
        let nth = DISKS.fetch_add(1, Ordering::Relaxed);
        let home = std::env::temp_dir().join(format!("uwu-agent-{}-{nth}", std::process::id()));
        fs::DirBuilder::new()
            .mode(0o700)
            .create(&home)
            .unwrap_or_else(|e| panic!("a home: {e}"));
        Disk {
            home,
            platter: Rc::default(),
        }
    }

    pub fn open(&self) -> Home {
        Home::open(&self.home, self.platter.clone()).unwrap_or_else(|e| panic!("open the home: {e:?}"))
    }

    /// The releases kept, by their numbers.
    pub fn kept(&self) -> Vec<String> {
        let entries = fs::read_dir(self.home.join("releases")).unwrap_or_else(|e| panic!("the releases: {e}"));
        let mut names: Vec<String> = entries
            .map(|entry| entry.unwrap_or_else(|e| panic!("a release: {e}")).file_name())
            .map(|name| name.to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    /// What `run` came to; none when the host went down under it, and it is up again with only what was synced.
    pub fn power<T>(&self, run: impl FnOnce() -> T) -> Option<T> {
        let came_to = unless_it_goes_down(run);
        if came_to.is_none() {
            self.platter.cut(&self.home);
        }
        came_to
    }

    /// One run of the agent from its start: `None` when the host went down under it.
    pub fn boot(&self, machine: &mut Machine, release: &Signed, artifact: &[u8]) -> Option<Result<Verdict, Halt>> {
        let mut source = artifact;
        self.power(|| self.open().apply(&release.verified(), &mut source, &Fnv, machine))
    }

    /// The agent started again, as systemd does, until it comes to rest.
    pub fn boot_until_rest(&self, machine: &mut Machine, release: &Signed, artifact: &[u8]) -> Verdict {
        for _ in 0..40 {
            if let Some(Ok(verdict)) = self.boot(machine, release, artifact) {
                return verdict;
            }
        }
        panic!("the agent never came to rest: {:?}", machine.asked);
    }
}

impl Drop for Disk {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.home);
    }
}
