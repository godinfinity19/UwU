//! Root's half of an install, one run for one component: its images are brought first (`deploy/uwu-fetch@.service`), and
//! later, when no work of the customer's is under way, it is told of them (`deploy/uwu-install@.service`). The agent has
//! no power over the host's files or its Docker, so it is Root that brings and writes what a component runs, and Root
//! takes nothing on the agent's word: the release handed over is checked again here at each, against the signer's key
//! the server's first boot brought to Root.
//!
//! What it holds: whatever becomes of the agent, a host runs only images its signer named for this server, no component
//! goes back to a release before the newest it had, but the one that release itself goes back to (`Newest`), and an
//! engine is never run again by images it was moved on from (`Ran`).
//! What it cannot hold: whether the signer has issued a newer one since, or taken this one's authority away, which the
//! product says to the agent alone.

use std::collections::BTreeMap;
use std::fs::{self, DirBuilder};
use std::io::{self, Write};
use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::crypto::Sha256Hasher;
use crate::disk::{partial_of, replace, write_whole, Durable, PRIVATE, READABLE};
use crate::newest::Newest;
use crate::ran::Ran;
use crate::random::secret;
use crate::release::{Component, Manifest, Signature};
use crate::releases::{ARTIFACT, MANIFEST, SIGNATURE};
use crate::shape::Run;
use crate::stack::Stack;
use crate::start::{read_credential, read_prepared, ENROLLMENT_IS};
use crate::verify::{open, Hasher};

/// The folder of the keys this host made for its components, beside their stack files.
const KEYS: &str = "keys";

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
    /// The service manager's folder of credentials: the server's enrollment, the sign-in to the company's registry as
    /// Docker's own `config.json`, and the release the agent hands over.
    pub credentials: &'a Path,
    /// Where the stack files are, which say what images each component runs. Only Root writes there.
    pub stacks: &'a Path,
    /// Where the files are that say how each component runs them (`Run`). Only Root writes there too.
    pub shapes: &'a Path,
    pub docker: &'a Path,
    pub disk: &'a dyn Durable,
}

impl Installer<'_> {
    /// Have the images on the host that an install of the component would run, and change nothing of what it runs.
    /// Docker is asked for nothing an install would refuse, so no image comes here that the signer did not name for this
    /// server, however often this is started.
    pub fn fetch(&self, component: Component) -> Result<(), NotInstalled> {
        let (_, _, run) = self.admitted(component)?;
        run.map_or(Ok(()), |run| self.bring_images(component, &run))
    }

    /// Make what the component is run by what the release says, once its images are on the host: a component whose images
    /// cannot be brought stays as it was, and still runs. A component the release does not name leaves the host, which
    /// is how the first install of one is taken back.
    ///
    /// The release's number is kept before the component is told of its images: a host that goes down between the two
    /// goes on with that release or back from it, and never forgets that it had it. It is told of them last of all, since
    /// a component with images is one its host starts.
    pub fn install(&self, component: Component) -> Result<(), NotInstalled> {
        let (manifest, newest, run) = self.admitted(component)?;
        if let Some(run) = &run {
            self.prepare(component, run)?;
        }
        // the same one again too: an install stopped as it was written left it for a power cut to take
        if newest.is_none_or(|newest| !newest.is_after(&manifest)) {
            let line = Newest::of(&manifest).line();
            replace(self.disk, &self.file(component, "newest"), line.as_bytes(), PRIVATE)?;
        }
        let images = self.file(component, "env");
        if run.is_some() {
            let shape = self.shape(component);
            fs::rename(partial_of(&shape), &shape)?;
            self.disk.sync_folder(self.shapes)?;
            fs::rename(partial_of(&images), &images)?;
        } else {
            remove(&images)?;
        }
        Ok(self.disk.sync_folder(self.stacks)?)
    }

    fn file(&self, component: Component, what: &str) -> PathBuf {
        self.stacks.join(format!("{}.{what}", component.name()))
    }

    fn shape(&self, component: Component) -> PathBuf {
        self.shapes.join(format!("{}.yaml", component.name()))
    }

    /// Have on the host what the component will run by: its images, or nothing at all is written, then its key, the word
    /// that it has run by them, and its two files, each under a name nothing reads yet. The word comes before it can be
    /// true, and a component that never came to run by them still has the images it runs.
    fn prepare(&self, component: Component, run: &Run) -> Result<(), NotInstalled> {
        self.bring_images(component, run)?;
        self.keep_key(component)?;
        let ran = Ran::of(component, self.stacks)?.with(&run.images);
        replace(self.disk, &self.file(component, "ran"), ran.as_bytes(), READABLE)?;
        let shape = partial_of(&self.shape(component));
        write_whole(self.disk, &shape, run.shape.as_bytes(), READABLE)?;
        let images = partial_of(&self.file(component, "env"));
        Ok(write_whole(self.disk, &images, run.images.as_bytes(), READABLE)?)
    }

    /// Have a component's key on the disk: what n8n seals its credentials with, and what the media service is spoken to
    /// with. It is made once, since another would lose a customer what the first sealed, or shut out whoever was given
    /// it. The component's own user is none of this host's, so the file is anybody's to read, in a folder that is Root's.
    fn keep_key(&self, component: Component) -> io::Result<()> {
        let keys = self.stacks.join(KEYS);
        match DirBuilder::new().mode(0o700).create(&keys) {
            Err(error) if error.kind() != io::ErrorKind::AlreadyExists => return Err(error),
            _ => {}
        }
        let key = keys.join(format!("{}.key", component.name()));
        if key.try_exists()? {
            // an install stopped as it was made left its name for a power cut to take
            return self.disk.sync_folder(&keys);
        }
        let made: String = secret()?.iter().map(|byte| format!("{byte:02x}")).collect();
        replace(self.disk, &key, made.as_bytes(), READABLE)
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

    /// The release handed over, the newest this component was installed from, and what the component would run by the one
    /// handed over: none when that does not name it.
    fn admitted(&self, component: Component) -> Result<(Manifest, Option<Newest>, Option<Run>), NotInstalled> {
        let (manifest, mut runs) = self.handed()?;
        let newest = self.newest(component)?;
        if newest.as_ref().is_some_and(|newest| !newest.admits(&manifest)) {
            return Err(NotInstalled::Refused(
                "a release no older than the newest installed here, or the one that goes back to",
            ));
        }
        let run = runs.remove(&component);
        if let Some(run) = &run {
            if !Ran::of(component, self.stacks)?.admits(&run.images) {
                return Err(NotInstalled::Refused("images its data was not moved on from"));
            }
        }
        Ok((manifest, newest, run))
    }

    /// The release handed over and what it runs: signed by this host's signer, for this server, and whole.
    fn handed(&self) -> Result<(Manifest, BTreeMap<Component, Run>), NotInstalled> {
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
        Ok((manifest, stack.runs().map_err(refused)?))
    }

    /// Every word asked of Docker is written here. Compose reads what the component runs by from this process, so nothing
    /// stands on the disk for a component that may never be told of it. An image is named by its digest, so one that is
    /// here already is the right one, and going back to it needs no registry, which may be what failed.
    fn bring_images(&self, component: Component, run: &Run) -> Result<(), NotInstalled> {
        let mut docker = Command::new(self.docker)
            .args(["compose", "--project-name", &format!("uwu-{}", component.name())])
            .args(["--file", "-", "pull", "--policy", "missing", "--quiet"])
            .env_clear()
            .env("DOCKER_CONFIG", self.credentials)
            .envs(run.images.lines().filter_map(|image| image.split_once('=')))
            .stdin(Stdio::piped())
            .spawn()?;
        if let Some(mut shape) = docker.stdin.take() {
            // one that ends before it has read it all says why by how it ends
            let _ = shape.write_all(run.shape.as_bytes());
        }
        if docker.wait()?.success() {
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
