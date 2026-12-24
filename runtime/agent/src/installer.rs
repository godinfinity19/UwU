//! Root's half of an install, one run for one component (`deploy/uwu-install@.service`). The agent has no power over the
//! host's files, so it is Root that writes what a component runs, and Root takes nothing on the agent's word: the
//! release handed over is checked again here, against the signer's key the server's first boot brought to Root.
//!
//! What it holds: whatever becomes of the agent, a host runs only images its signer named for this server, and no
//! component goes back to a release before the newest it had, but the one that release itself goes back to (`Newest`).
//! What it cannot hold: whether the signer has issued a newer one since, or taken this one's authority away, which the
//! product says to the agent alone.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::crypto::Sha256Hasher;
use crate::disk::{partial_of, replace, write_whole, Durable, PRIVATE, READABLE};
use crate::newest::Newest;
use crate::release::{Component, Manifest, Signature};
use crate::releases::{ARTIFACT, MANIFEST, SIGNATURE};
use crate::stack::Stack;
use crate::start::{read_credential, read_prepared, ENROLLMENT_IS};
use crate::verify::{open, Hasher};

/// How each component's containers are run, a file of the host's own: no release writes it.
const SHAPES: &str = "/etc/uwu-stacks";

/// Why a component is as it was.
#[derive(Debug)]
pub enum NotInstalled {
    /// Something handed over that will not be installed from, and what it should be.
    Refused(&'static str),
    /// Docker did not bring the images.
    NoImages,
    Disk(io::Error),
}

impl From<io::Error> for NotInstalled {
    fn from(error: io::Error) -> Self {
        NotInstalled::Disk(error)
    }
}

/// Where Root's one-shot finds what it needs.
#[derive(Clone, Copy, Debug)]
pub struct Installer<'a> {
    /// The service manager's folder of credentials: the server's enrollment, and the release the agent hands over.
    pub credentials: &'a Path,
    /// Where the stack files are, which only Root writes.
    pub stacks: &'a Path,
    pub docker: &'a Path,
    pub disk: &'a dyn Durable,
}

impl Installer<'_> {
    /// Make the component's stack file what the release says, once its images are on the host: a component whose images
    /// cannot be brought stays as it was, and still runs. A component the release does not name leaves the host, which
    /// is how the first install of one is taken back.
    ///
    /// The release's number is kept before the component is told of its images: a host that goes down between the two
    /// goes on with that release or back from it, and never forgets that it had it.
    pub fn install(&self, component: Component) -> Result<(), NotInstalled> {
        let (manifest, stack) = self.handed()?;
        let newest = self.newest(component)?;
        if newest.as_ref().is_some_and(|newest| !newest.admits(&manifest)) {
            return Err(NotInstalled::Refused(
                "a release no older than the newest installed here, or the one that goes back to",
            ));
        }
        let file = self.file(component, "env");
        let partial = partial_of(&file);
        let images = stack.file_of(component);
        if let Some(text) = &images {
            write_whole(self.disk, &partial, text.as_bytes(), READABLE)?;
            self.bring_images(component, &partial)?;
        }
        // the same one again too: an install stopped as it was written left it for a power cut to take
        if newest.is_none_or(|newest| !newest.is_after(&manifest)) {
            let line = Newest::of(&manifest).line();
            replace(self.disk, &self.file(component, "newest"), line.as_bytes(), PRIVATE)?;
        }
        if images.is_some() {
            fs::rename(&partial, &file)?;
        } else {
            remove(&file)?;
        }
        Ok(self.disk.sync_folder(self.stacks)?)
    }

    fn file(&self, component: Component, what: &str) -> PathBuf {
        self.stacks.join(format!("{}.{what}", component.name()))
    }

    /// What the component was last installed from; none on a host it was never on.
    fn newest(&self, component: Component) -> Result<Option<Newest>, NotInstalled> {
        match fs::read_to_string(self.file(component, "newest")) {
            Ok(text) => Newest::read(&text).map(Some).ok_or(NotInstalled::Refused(
                "the newest release installed here, as Root wrote it down",
            )),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    /// The release handed over and the stack in it: signed by this host's signer, for this server, and whole.
    fn handed(&self) -> Result<(Manifest, Stack), NotInstalled> {
        let refused = NotInstalled::Refused;
        let read = |name, what| read_credential(self.credentials, name).ok_or(refused(what));
        let prepared = read_prepared(self.credentials).ok_or(refused(ENROLLMENT_IS))?;
        let signer = prepared
            .signer
            .ok_or(refused("a server prepared with its release signer's key"))?;
        let manifest = read(MANIFEST, "the manifest of a release")?;
        let signature = Signature(read(SIGNATURE, "the signature the release came with")?);
        let artifact = read(ARTIFACT, "the artifact of a release")?;
        let manifest =
            open(&manifest, &signature, &signer).map_err(|_| refused("a manifest this server's signer signed"))?;
        if manifest.target != prepared.server {
            return Err(refused("a release issued for this server"));
        }
        if Sha256Hasher.digest(&mut artifact.as_slice())? != manifest.digest {
            return Err(refused("the artifact its manifest names"));
        }
        let stack = Stack::read(&artifact).map_err(|_| refused("a stack document"))?;
        Ok((manifest, stack))
    }

    /// Every word asked of Docker is written here but the two paths, which are Root's own.
    fn bring_images(&self, component: Component, partial: &Path) -> Result<(), NotInstalled> {
        let name = component.name();
        let status = Command::new(self.docker)
            .args(["compose", "--project-name", &format!("uwu-{name}"), "--env-file"])
            .arg(partial)
            .args(["--file", &format!("{SHAPES}/{name}.yaml"), "pull", "--quiet"])
            .env_clear()
            .stdin(Stdio::null())
            .status()?;
        if status.success() {
            Ok(())
        } else {
            Err(NotInstalled::NoImages)
        }
    }
}

/// A file that may not be there.
fn remove(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}
