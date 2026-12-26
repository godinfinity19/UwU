//! What is still there after the power went. A file's bytes are on the disk once the file is synced, and its name once
//! the folder it is in is: until then a new name may be there without the bytes it stands for, or not be there at all.

use std::fmt::Debug;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};

/// A file nobody but its owner reads.
pub(crate) const PRIVATE: u32 = 0o600;
/// A file anybody on the host may read.
pub(crate) const READABLE: u32 = 0o644;

/// The disk, for whoever must know that what it wrote outlives a power cut.
pub trait Durable: Debug {
    /// Return once the file's bytes are on the disk.
    fn sync_file(&self, file: &File) -> io::Result<()>;

    /// Return once every name made, changed and removed in the folder is.
    fn sync_folder(&self, folder: &Path) -> io::Result<()>;
}

/// The host's own disk.
#[derive(Clone, Copy, Debug)]
pub struct Fsync;

impl Durable for Fsync {
    fn sync_file(&self, file: &File) -> io::Result<()> {
        file.sync_all()
    }

    fn sync_folder(&self, folder: &Path) -> io::Result<()> {
        File::open(folder)?.sync_all()
    }
}

/// Write a file nobody reads by this name yet, over whatever a write cut short left there.
pub(crate) fn write_whole(disk: &dyn Durable, path: &Path, bytes: &[u8], mode: u32) -> io::Result<()> {
    let mut file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(mode)
        .open(path)?;
    file.write_all(bytes)?;
    disk.sync_file(&file)
}

/// Have the file hold these bytes: they are on the disk once this returns, and until then it holds what it did.
pub(crate) fn replace(disk: &dyn Durable, path: &Path, bytes: &[u8], mode: u32) -> io::Result<()> {
    let folder = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let partial = partial_of(path);
    write_whole(disk, &partial, bytes, mode)?;
    fs::rename(&partial, path)?;
    disk.sync_folder(folder)
}

/// What a file says; none where there is no such file.
pub(crate) fn kept(path: &Path) -> io::Result<Option<String>> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

/// Take away a file that may not be there.
pub(crate) fn remove(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// The name a file is written under before it takes its own.
fn partial_of(path: &Path) -> PathBuf {
    let mut partial = path.as_os_str().to_owned();
    partial.push(".partial");
    partial.into()
}
