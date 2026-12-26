//! Root's half of an install, one run for one component: its images are brought first (`deploy/uwu-fetch@.service`), and
//! later, when no work of the customer's is under way, it is told of them right before its unit is asked to start it by
//! them (`deploy/uwu-install@.service`). It runs by what it did until then (`Taker`). The agent has no power over the
//! host's files or its Docker, so it is Root that brings the images and tells of them, and Root takes nothing on the
//! agent's word: the release handed over is checked again here at each, against the signer's key the server's first boot
//! brought to Root.
//!
//! What it holds: whatever becomes of the agent, a host runs only images its signer named for this server, no component
//! goes back to a release before the newest it had, but the one that release itself goes back to (`Newest`), and an
//! engine is never run again by images it was moved on from (`Ran`).
//! What it cannot hold: whether the signer has issued a newer one since, or taken this one's authority away, which the
//! product says to the agent alone.

use std::collections::BTreeMap;
use std::fs::DirBuilder;
use std::io;
use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};

use crate::compose::Compose;
use crate::crypto::Sha256Hasher;
use crate::disk::{kept, remove, replace, Durable, PRIVATE, READABLE};
use crate::newest::Newest;
use crate::ran::{Ran, NOT_LEFT_BEHIND};
use crate::random::secret;
use crate::release::{Component, Manifest, Signature};
use crate::releases::{ARTIFACT, MANIFEST, SIGNATURE};
use crate::shape::Run;
use crate::stack::Stack;
use crate::start::{read_credential, read_prepared, ENROLLMENT_IS};
use crate::verify::{open, Hasher};

/// The folder of the keys this host made for its components, beside their stack files.
const KEYS: &str = "keys";
/// An image is named by its digest, so one that is here already is the right one, and going back to it needs no registry,
/// which may be what failed.
const PULL: [&str; 4] = ["pull", "--policy", "missing", "--quiet"];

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
    /// Where a component is told of the images it is to run by next, in the host's memory. Only Root writes there too.
    pub told: &'a Path,
    pub docker: &'a Path,
    pub disk: &'a dyn Durable,
}

impl Installer<'_> {
    /// Have the images on the host that an install of the component would run, and change nothing of what it runs.
    /// Docker is asked for nothing an install would refuse, so no image comes here that the signer did not name for this
    /// server, however often this is started.
    pub fn fetch(&self, component: Component) -> Result<(), NotInstalled> {
        self.take_back_the_word(component)?;
        let (_, _, run) = self.admitted(component)?;
        run.map_or(Ok(()), |run| self.bring_images(component, &run))
    }

    /// Have the component run by what the release says from its next start on, once its images are on the host: one whose
    /// images cannot be brought is told nothing. A component the release does not name leaves the host at once, which is
    /// how the first install of one is taken back.
    ///
    /// The release's number is kept before the component is told of its images: a host that goes down between the two
    /// goes on with that release or back from it, and never forgets that it had it.
    pub fn install(&self, component: Component) -> Result<(), NotInstalled> {
        self.take_back_the_word(component)?;
        let (manifest, newest, run) = self.admitted(component)?;
        if let Some(run) = &run {
            self.bring_images(component, run)?;
            self.keep_key(component)?;
        }
        // the same one again too: an install stopped as it was written left it for a power cut to take
        if newest.is_none_or(|newest| !newest.is_after(&manifest)) {
            let line = Newest::of(&manifest).line();
            replace(self.disk, &self.file(component, "newest"), line.as_bytes(), PRIVATE)?;
        }
        let Some(run) = &run else {
            return self.leave(component);
        };
        replace(self.disk, &self.word(component), run.images.as_bytes(), READABLE)?;
        Ok(())
    }

    /// What the component was told of and never took is over, before anything here can fail. Its start never came, and the
    /// release it was told of may have ended since: its unit starts for reasons of its own too, and would find that word.
    fn take_back_the_word(&self, component: Component) -> io::Result<()> {
        remove(&self.word(component))
    }

    fn word(&self, component: Component) -> PathBuf {
        self.told.join(format!("{}.env", component.name()))
    }

    /// Its data stays on the disk, and so does the word of what it has run.
    fn leave(&self, component: Component) -> Result<(), NotInstalled> {
        Ran::of(component, self.stacks)?.keep(self.disk, self.stacks)?;
        remove(&self.file(component, "env"))?;
        Ok(self.disk.sync_folder(self.stacks)?)
    }

    fn file(&self, component: Component, what: &str) -> PathBuf {
        self.stacks.join(format!("{}.{what}", component.name()))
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
        let Some(line) = kept(&self.file(component, "newest"))? else {
            return Ok(None);
        };
        Newest::read(&line).map(Some).ok_or(NotInstalled::Refused(
            "the newest release installed here, as Root wrote it down",
        ))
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
                return Err(NotInstalled::Refused(NOT_LEFT_BEHIND));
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

    fn bring_images(&self, component: Component, run: &Run) -> Result<(), NotInstalled> {
        let compose = Compose {
            docker: self.docker,
            component,
        };
        if compose.does(&PULL, run, Some(self.credentials))? {
            Ok(())
        } else {
            Err(NotInstalled::NoImages)
        }
    }
}
