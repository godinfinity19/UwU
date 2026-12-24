//! The releases kept on the host's disk, each in a directory named by its number: its artifact, and the manifest and
//! signature it came with, so a release a reboot left half applied is finished without asking anybody for it again.
//!
//! An artifact is digested as it is written, never before, so the bytes checked are the bytes kept. Its directory takes
//! its name only once every file in it is whole and on the disk, and nothing but the agent can open the agent's home
//! (`Home`), so what is installed later is what was checked.

use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::rc::Rc;

use crate::disk::{write_whole, Durable, PRIVATE};
use crate::release::{Digest, Manifest, Sequence, Signature};
use crate::verify::{Hasher, Verified};

pub(crate) const ARTIFACT: &str = "artifact";
pub(crate) const MANIFEST: &str = "manifest";
pub(crate) const SIGNATURE: &str = "signature";
/// The directory of a release still being written.
const PARTIAL: &str = "partial";

/// Why an artifact is not on the disk.
#[derive(Debug)]
pub(crate) enum NotKept {
    /// The bytes that came are not the ones the manifest names.
    OtherBytes,
    Io(io::Error),
}

impl From<io::Error> for NotKept {
    fn from(error: io::Error) -> Self {
        NotKept::Io(error)
    }
}

#[derive(Debug)]
pub(crate) struct Releases {
    dir: PathBuf,
    disk: Rc<dyn Durable>,
}

impl Releases {
    /// The folder there, or a new one, whose name whoever opened it has yet to sync.
    pub fn open(home: &Path, disk: Rc<dyn Durable>) -> io::Result<Self> {
        let dir = home.join("releases");
        match fs::create_dir(&dir) {
            Err(error) if error.kind() != io::ErrorKind::AlreadyExists => Err(error),
            _ => Ok(Releases { dir, disk }),
        }
    }

    pub fn artifact(&self, sequence: Sequence) -> PathBuf {
        self.dir_of(sequence).join(ARTIFACT)
    }

    /// The bytes a kept release came as, and its signature: checked again by whoever goes on with it.
    pub fn signed(&self, sequence: Sequence) -> io::Result<(Vec<u8>, Signature)> {
        let dir = self.dir_of(sequence);
        Ok((fs::read(dir.join(MANIFEST))?, Signature(fs::read(dir.join(SIGNATURE))?)))
    }

    /// Whether the artifact with this digest is kept under this number, read again from the disk.
    pub fn is_whole<H: Hasher>(&self, sequence: Sequence, digest: &Digest, hasher: &H) -> io::Result<bool> {
        match File::open(self.artifact(sequence)) {
            Ok(mut file) => Ok(hasher.digest(&mut file)? == *digest),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
            Err(error) => Err(error),
        }
    }

    /// Have the release's artifact on the disk, whole. `source` is read only when it is not there yet, and never past
    /// the size the manifest signs. Every release but `needed` is let go first, so the disk never holds more than two.
    pub fn keep<H: Hasher>(
        &self,
        release: &Verified<'_>,
        needed: Option<Sequence>,
        source: &mut dyn Read,
        hasher: &H,
    ) -> Result<(), NotKept> {
        let Manifest { sequence, digest, .. } = release.manifest();
        if !self.is_whole(*sequence, digest, hasher)? {
            self.let_go_of_all_but(needed)?;
            self.bring(release, source, hasher)?;
        }
        // one found here too: an agent stopped as soon as it had its name left that name for a power cut to take
        Ok(self.disk.sync_folder(&self.dir)?)
    }

    fn bring<H: Hasher>(&self, release: &Verified<'_>, source: &mut dyn Read, hasher: &H) -> Result<(), NotKept> {
        let partial = self.dir.join(PARTIAL);
        fs::create_dir(&partial)?;
        if let Err(error) = self.fill(&partial, release, source, hasher) {
            // Its room on the disk is given back now; were this to fail, the next `keep` does it or says why not.
            let _ = fs::remove_dir_all(&partial);
            return Err(error);
        }
        Ok(fs::rename(&partial, self.dir_of(release.manifest().sequence))?)
    }

    /// Write the release's three files into `partial`, whole and synced, or say why they are not.
    fn fill<H: Hasher>(
        &self,
        partial: &Path,
        release: &Verified<'_>,
        source: &mut dyn Read,
        hasher: &H,
    ) -> Result<(), NotKept> {
        let (disk, manifest) = (&*self.disk, release.manifest());
        write_whole(disk, &partial.join(MANIFEST), &manifest.canonical_bytes(), PRIVATE)?;
        write_whole(disk, &partial.join(SIGNATURE), &release.signature().0, PRIVATE)?;
        let mut file = File::create_new(partial.join(ARTIFACT))?;
        let digest = hasher.digest(&mut Copying {
            from: source.take(manifest.size),
            to: &mut file,
        })?;
        if digest != manifest.digest {
            return Err(NotKept::OtherBytes);
        }
        disk.sync_file(&file)?;
        Ok(disk.sync_folder(partial)?)
    }

    fn dir_of(&self, sequence: Sequence) -> PathBuf {
        self.dir.join(sequence.0.to_string())
    }

    fn let_go_of_all_but(&self, needed: Option<Sequence>) -> io::Result<()> {
        let needed = needed.map(|sequence| sequence.0.to_string());
        for entry in fs::read_dir(&self.dir)? {
            let entry = entry?;
            if needed.as_ref().is_none_or(|name| entry.file_name() != name.as_str()) {
                fs::remove_dir_all(entry.path())?;
            }
        }
        Ok(())
    }
}

/// Writes what passes through it, so the digest is of the very bytes on the disk.
struct Copying<'a, R> {
    from: R,
    to: &'a mut File,
}

impl<R: Read> Read for Copying<'_, R> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let count = self.from.read(buffer)?;
        let read = buffer.get(..count).ok_or(io::ErrorKind::InvalidData)?;
        self.to.write_all(read)?;
        Ok(count)
    }
}
