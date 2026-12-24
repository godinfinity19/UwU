//! Who this host is to the product: a key it made itself, kept in the agent's home and sent nowhere (ADR-206). A clean
//! host has none and makes one; a reinstall takes it away with the disk, and nothing brings an old one back.

use std::fs::File;
use std::io::{self, Read};
use std::path::Path;

use uwu_protocol::RequestKey;

use crate::disk::{replace, Durable, PRIVATE};

const IDENTITY: &str = "identity";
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
pub(crate) fn kept_or_made(home: &Path, disk: &dyn Durable) -> Result<RequestKey, IdentityError> {
    match File::open(home.join(IDENTITY)) {
        Ok(file) => kept(file),
        Err(error) if error.kind() == io::ErrorKind::NotFound => made(home, disk),
        Err(error) => Err(error.into()),
    }
}

fn kept(file: File) -> Result<RequestKey, IdentityError> {
    let mut bytes = Vec::with_capacity(SEED_LEN + 1);
    file.take(SEED_LEN as u64 + 1).read_to_end(&mut bytes)?;
    let seed = bytes.try_into().map_err(|_| IdentityError::Damaged)?;
    Ok(RequestKey::from_seed(seed))
}

fn made(home: &Path, disk: &dyn Durable) -> Result<RequestKey, IdentityError> {
    let mut seed = [0; SEED_LEN];
    File::open(RANDOM)?.read_exact(&mut seed)?;
    replace(disk, &home.join(IDENTITY), &seed, PRIVATE)?;
    Ok(RequestKey::from_seed(seed))
}
