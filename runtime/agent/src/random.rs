//! Where the secrets a host makes for itself come from.

use std::fs::File;
use std::io::{self, Read};

/// The kernel's generator, which waits until it was seeded: a host asks on its first boot.
const RANDOM: &str = "/dev/random";

pub(crate) fn secret() -> io::Result<[u8; 32]> {
    let mut bytes = [0; 32];
    File::open(RANDOM)?.read_exact(&mut bytes)?;
    Ok(bytes)
}
