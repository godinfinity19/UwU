//! The folders the service manager gives Root's programs, with a release in the agent's hand, and a stand-in for Docker.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use uwu_agent::{Component, Installer, NotInstalled, NotTaken, Stack, Taker};

use super::issued::Issued;
use super::machine::Disk;
use super::program::Recorded;

pub struct Root {
    pub disk: Disk,
    pub docker: Recorded,
}

impl Root {
    /// Handed `release` on a host prepared with `enrollment`.
    pub fn handed(enrollment: &str, release: &Issued) -> Self {
        let root = Root::prepared(enrollment);
        root.hand(release);
        root
    }

    pub fn prepared(enrollment: &str) -> Self {
        let disk = Disk::new();
        for folder in ["credentials", "told", "stacks", "shapes"] {
            fs::create_dir(disk.home.join(folder)).unwrap_or_else(|e| panic!("{folder}: {e}"));
        }
        let root = Root {
            docker: Recorded::new(&disk.home, "docker", "exit 0"),
            disk,
        };
        root.credential("enrollment", enrollment.as_bytes());
        root
    }

    fn credential(&self, name: &str, bytes: &[u8]) {
        fs::write(self.disk.home.join("credentials").join(name), bytes).unwrap_or_else(|e| panic!("{name}: {e}"));
    }

    pub fn hand(&self, release: &Issued) {
        self.credential("manifest", &release.manifest);
        self.credential("signature", &release.signature.0);
        self.credential("artifact", &release.artifact);
    }

    /// Handed the release the agent keeps in `folder`, as `uwu-fetch@.service` is.
    pub fn fetch_from(&self, folder: &Path, component: Component) -> io::Result<()> {
        self.hand_from(folder)?;
        self.fetch(component).map_err(as_systemd_says_it)
    }

    /// The same of `uwu-install@.service`.
    pub fn install_from(&self, folder: &Path, component: Component) -> io::Result<()> {
        self.hand_from(folder)?;
        self.install(component).map_err(as_systemd_says_it)
    }

    /// The component started anew by that release, as the agent has it done (`Systemd`): Root tells it once more where
    /// the power took what it was told of.
    pub fn start_from(&self, folder: &Path, component: Component) -> io::Result<()> {
        let stack = Stack::read(&fs::read(folder.join("artifact"))?).map_err(|_| io::Error::other("no stack"))?;
        let images = stack.file_of(component);
        let said_in = |folder: PathBuf| fs::read_to_string(folder.join(format!("{}.env", component.name()))).ok();
        if said_in(self.told()) != images && said_in(self.stacks()) != images {
            self.install_from(folder, component)?;
        }
        self.take(component).map_err(as_systemd_says_it)
    }

    fn hand_from(&self, folder: &Path) -> io::Result<()> {
        for name in ["manifest", "signature", "artifact"] {
            fs::copy(folder.join(name), self.disk.home.join("credentials").join(name))?;
        }
        Ok(())
    }

    pub fn told(&self) -> PathBuf {
        self.disk.home.join("told")
    }

    pub fn stacks(&self) -> PathBuf {
        self.disk.home.join("stacks")
    }

    pub fn shapes(&self) -> PathBuf {
        self.disk.home.join("shapes")
    }

    /// The power went: two of the folders hold what their disk kept, and the one in the host's memory nothing.
    pub fn cut(&self) {
        self.disk.platter.cut(&self.stacks());
        self.disk.platter.cut(&self.shapes());
        fs::remove_dir_all(self.told()).unwrap_or_else(|e| panic!("what was told: {e}"));
        fs::create_dir(self.told()).unwrap_or_else(|e| panic!("what was told: {e}"));
    }

    pub fn fetch(&self, component: Component) -> Result<(), NotInstalled> {
        self.started(|installer| installer.fetch(component))
    }

    pub fn install(&self, component: Component) -> Result<(), NotInstalled> {
        self.started(|installer| installer.install(component))
    }

    fn started<T>(&self, one_shot: impl FnOnce(&Installer<'_>) -> T) -> T {
        one_shot(&Installer {
            credentials: &self.disk.home.join("credentials"),
            stacks: &self.stacks(),
            told: &self.told(),
            docker: &self.docker.program,
            disk: &*self.disk.platter,
        })
    }

    /// What a component's unit does first of all, as it starts it and as it tells it to take what differs.
    pub fn take(&self, component: Component) -> Result<(), NotTaken> {
        let taker = Taker {
            told: &self.told(),
            stacks: &self.stacks(),
            shapes: &self.shapes(),
            docker: &self.docker.program,
            disk: &*self.disk.platter,
        };
        taker.take(component)
    }

    /// The release handed over installed, and the component started by it.
    pub fn install_and_start(&self, component: Component) {
        self.install(component).unwrap_or_else(|e| panic!("{e:?}"));
        self.take(component).unwrap_or_else(|e| panic!("{e:?}"));
    }

    /// The images each component runs by, as the names of the stack files with the version their digests repeat.
    pub fn files(&self) -> Vec<String> {
        versions_in(&self.stacks())
    }

    /// The same of those a component was told of and did not take yet.
    pub fn told_files(&self) -> Vec<String> {
        versions_in(&self.told())
    }
}

/// One still being written is none.
fn versions_in(folder: &Path) -> Vec<String> {
    let entries = fs::read_dir(folder).unwrap_or_else(|e| panic!("the stacks: {e}"));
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

fn as_systemd_says_it(error: impl std::fmt::Debug) -> io::Error {
    io::Error::other(format!("{error:?}"))
}
