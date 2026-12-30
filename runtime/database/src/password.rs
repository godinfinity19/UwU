//! The password a program's role signs in with (ADR-188's amendment of 2026-12-21): a value of its own, so that nothing
//! carries it in the settings, which a unit file, an environment or a log may show.

use std::fmt;

use crate::Fault;

/// The longest password a role takes here.
const PASSWORD_MAX: usize = 1024;

/// The role's password, handed over apart from the settings: a program reads it from a file its service manager gives
/// it. Its `Debug` shows nothing of it.
pub struct Password(Vec<u8>);

impl Password {
    /// Refused when empty, longer than 1,024 bytes or holding a NUL, where the protocol's message would end it.
    pub fn new(bytes: Vec<u8>) -> Result<Self, Fault> {
        if bytes.is_empty() || bytes.len() > PASSWORD_MAX || bytes.contains(&0) {
            return Err(Fault::Refused("a password is 1 to 1,024 bytes, none of them NUL"));
        }
        Ok(Password(bytes))
    }

    /// The bytes, for the one connection that signs in with them.
    #[cfg_attr(not(feature = "client"), allow(dead_code, reason = "only a connection signs in"))]
    pub(crate) fn into_bytes(self) -> Vec<u8> {
        self.0
    }
}

impl fmt::Debug for Password {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Password(..)")
    }
}
