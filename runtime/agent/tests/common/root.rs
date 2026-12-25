//! The folders the service manager gives Root's one-shots, with a release in the agent's hand, and a stand-in for Docker.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use uwu_agent::{Component, Installer, NotInstalled};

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
        for folder in ["credentials", "stacks", "shapes"] {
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
        self.take(folder)?;
        self.fetch(component).map_err(as_systemd_says_it)
    }

    /// The same of `uwu-install@.service`.
    pub fn install_from(&self, folder: &Path, component: Component) -> io::Result<()> {
        self.take(folder)?;
        self.install(component).map_err(as_systemd_says_it)
    }

    fn take(&self, folder: &Path) -> io::Result<()> {
        for name in ["manifest", "signature", "artifact"] {
            fs::copy(folder.join(name), self.disk.home.join("credentials").join(name))?;
        }
        Ok(())
    }

    pub fn stacks(&self) -> PathBuf {
        self.disk.home.join("stacks")
    }

    pub fn shapes(&self) -> PathBuf {
        self.disk.home.join("shapes")
    }

    /// The power went: both folders hold what their disk kept.
    pub fn cut(&self) {
        self.disk.platter.cut(&self.stacks());
        self.disk.platter.cut(&self.shapes());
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
            shapes: &self.shapes(),
            docker: &self.docker.program,
            disk: &*self.disk.platter,
        })
    }

    /// The stack files, by name, with the version their images' digests repeat. One still being written is none.
    pub fn files(&self) -> Vec<String> {
        let entries = fs::read_dir(self.stacks()).unwrap_or_else(|e| panic!("the stacks: {e}"));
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
}

fn as_systemd_says_it(error: NotInstalled) -> io::Error {
    io::Error::other(format!("{error:?}"))
}
