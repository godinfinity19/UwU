//! The files a program is handed, each read whole and once, at its start.

use std::fs::{self, File};
use std::io::{self, Read};
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::Path;

use crate::{refused, Refused};

/// A key in hex is 65 bytes, a password 1,025, a provider's sign-in a few hundred.
const SECRET_MAX: u64 = 4_096;
/// Bits of a secret file's mode that let others read it, or anyone but its owner write it. systemd hands a credential
/// over as 0400 and lets the service's user read it through an ACL entry, which shows as the group's read bit.
const SECRET_MODE_REFUSED: u32 = 0o026;
/// Bits of a file's mode that let anyone but its owner write it.
const WRITTEN_BY_OTHERS: u32 = 0o022;

/// A file the service manager hands over, none when there is no such file: a regular file of 4,096 bytes at most, that
/// others may not read and only its owner may write.
pub fn read_secret(path: &Path, what: &'static str) -> Result<Option<Vec<u8>>, Refused> {
    let rule =
        "a secret is a regular file of 4,096 bytes at most, others may not read it and only its owner may write it";
    let Some(file) = open_regular(path).map_err(|_| refused(what, rule))? else {
        return Ok(None);
    };
    // the mode of the file opened, which a rename after the path was looked up cannot change
    let mode = file.metadata().map_err(|_| refused(what, rule))?.permissions().mode();
    if mode & SECRET_MODE_REFUSED != 0 {
        return Err(refused(what, rule));
    }
    read_at_most(file, SECRET_MAX)
        .ok()
        .flatten()
        .map(Some)
        .ok_or(refused(what, rule))
}

/// The whole of a file of rules, none when it is missing, holds more than `max` bytes, or could have been written by
/// anyone but the user `owner`. A program is held to rules it cannot change itself.
pub fn read_rules(path: &Path, max: u64, owner: u32) -> io::Result<Option<Vec<u8>>> {
    let Some(file) = open_regular(path)? else {
        return Ok(None);
    };
    let metadata = file.metadata()?;
    if metadata.uid() != owner || metadata.permissions().mode() & WRITTEN_BY_OTHERS != 0 {
        return Ok(None);
    }
    read_at_most(file, max)
}

/// The whole of the regular file at `path`, none when there is none or it holds more than `max` bytes.
pub fn read_regular(path: &Path, max: u64) -> io::Result<Option<Vec<u8>>> {
    match open_regular(path)? {
        Some(file) => read_at_most(file, max),
        None => Ok(None),
    }
}

/// The file at `path` opened for reading, none when there is none. Anything but a regular file is refused before it
/// is opened, since opening a FIFO waits for a writer that never comes.
fn open_regular(path: &Path) -> io::Result<Option<File>> {
    match fs::metadata(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
        Ok(metadata) if metadata.is_file() => File::open(path).map(Some),
        Ok(_) => Err(io::Error::from(io::ErrorKind::InvalidInput)),
    }
}

/// The whole of `file`, none when it holds more than `max` bytes.
fn read_at_most(file: File, max: u64) -> io::Result<Option<Vec<u8>>> {
    let mut bytes = Vec::new();
    file.take(max.saturating_add(1)).read_to_end(&mut bytes)?;
    Ok(u64::try_from(bytes.len())
        .is_ok_and(|length| length <= max)
        .then_some(bytes))
}
