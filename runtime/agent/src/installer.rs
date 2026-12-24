//! Root's half of an install, one run for one component (`deploy/uwu-install@.service`). The agent has no power over the
//! host's files, so it is Root that writes what a component runs, and Root takes nothing on the agent's word: the
//! release handed over is checked again here, against the signer's key the server's first boot brought to Root.
//!
//! What it holds: whatever becomes of the agent, a host runs only images its signer named for this server. What it
//! cannot hold: which of that signer's releases is the newest, since the agent's journal is what knows it.

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;
use std::process::{Command, Stdio};

use crate::crypto::Sha256Hasher;
use crate::release::{Component, Signature};
use crate::releases::{sync_dir, ARTIFACT, MANIFEST, SIGNATURE};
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
}

impl Installer<'_> {
    /// Make the component's stack file what the release says, once its images are on the host: a component whose images
    /// cannot be brought stays as it was, and still runs. A component the release does not name leaves the host, which
    /// is how the first install of one is taken back.
    pub fn install(&self, component: Component) -> Result<(), NotInstalled> {
        let file = self.stacks.join(format!("{}.env", component.name()));
        match self.handed()?.file_of(component) {
            Some(text) => {
                let partial = file.with_extension("env.partial");
                write_whole(&partial, &text)?;
                self.bring_images(component, &partial)?;
                fs::rename(&partial, &file)?;
            }
            None => match fs::remove_file(&file) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error.into()),
                _ => {}
            },
        }
        Ok(sync_dir(self.stacks)?)
    }

    /// The stack in the release handed over: signed by this host's signer, for this server, and whole.
    fn handed(&self) -> Result<Stack, NotInstalled> {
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
        Stack::read(&artifact).map_err(|_| refused("a stack document"))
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

/// Over whatever an install cut short left there.
fn write_whole(path: &Path, text: &str) -> io::Result<()> {
    let mut file = File::create(path)?;
    file.write_all(text.as_bytes())?;
    file.sync_all()
}
