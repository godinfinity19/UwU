//! The names a request to the provider is known by: UUIDs of version 4, the only ones its reference takes.

use std::fs::File;
use std::io::{self, Read};

/// Sixteen bytes as a UUID of version 4, with that version's own bits set over them.
pub fn uuid(mut bytes: [u8; 16]) -> String {
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let mut name = String::with_capacity(36);
    for (at, byte) in bytes.iter().enumerate() {
        if matches!(at, 4 | 6 | 8 | 10) {
            name.push('-');
        }
        name.push_str(&format!("{byte:02x}"));
    }
    name
}

/// A name no request had before, from the system's own randomness.
pub fn fresh() -> io::Result<String> {
    let mut bytes = [0; 16];
    File::open("/dev/urandom")?.read_exact(&mut bytes)?;
    Ok(uuid(bytes))
}
