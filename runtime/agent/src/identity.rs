//! Who this host is to the product: a key it made itself, kept in the agent's home and sent nowhere (ADR-206). A clean
//! host has none and makes one; a reinstall takes it away with the disk, and nothing brings an old one back.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

use uwu_protocol::RequestKey;

use crate::releases::sync_dir;

const IDENTITY: &str = "identity";
/// The key while it is being written: whoever finds it finds a key nobody was ever told of.
const PARTIAL: &str = "identity.partial";
/// The kernel's generator, which waits until it was seeded: a host asks on its first boot.
const RANDOM: &str = "/dev/random";
const SEED_LEN: usize = 32;

/// Why a host has no key to speak with. Nothing is repaired here: a new key would be a host the product never let in.
#[derive(Debug)]
pub enum IdentityError {
    /// The file is there and is not a key.
    Damaged,
    Io(io::Error),
}

impl From<io::Error> for IdentityError {
    fn from(error: io::Error) -> Self {
        IdentityError::Io(error)
    }
}

/// The host's key, made and on the disk before this returns when there was none, so a key the product was told of is
/// never lost to a power cut.
pub(crate) fn kept_or_made(home: &Path) -> Result<RequestKey, IdentityError> {
    match File::open(home.join(IDENTITY)) {
        Ok(file) => kept(file),
        Err(error) if error.kind() == io::ErrorKind::NotFound => made(home),
        Err(error) => Err(error.into()),
    }
}

fn kept(file: File) -> Result<RequestKey, IdentityError> {
    let mut bytes = Vec::with_capacity(SEED_LEN + 1);
    file.take(SEED_LEN as u64 + 1).read_to_end(&mut bytes)?;
    let seed = bytes.try_into().map_err(|_| IdentityError::Damaged)?;
    Ok(RequestKey::from_seed(seed))
}

fn made(home: &Path) -> Result<RequestKey, IdentityError> {
    let mut seed = [0; SEED_LEN];
    File::open(RANDOM)?.read_exact(&mut seed)?;
    let partial = home.join(PARTIAL);
    match fs::remove_file(&partial) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error.into()),
        _ => {}
    }
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&partial)?;
    file.write_all(&seed)?;
    file.sync_all()?;
    fs::rename(&partial, home.join(IDENTITY))?;
    sync_dir(home)?;
    Ok(RequestKey::from_seed(seed))
}
