//! The journal role's password (ADR-188's amendment of 2026-12-21): a value of its own, so that nothing carries it in
//! the settings, which a unit file, an environment or a log may show.

use std::fmt;

use crate::journal::JournalFault;

/// The longest password the journal takes.
const PASSWORD_MAX: usize = 1024;

/// The journal role's password, handed over apart from the settings: Rust Ops reads it from a file its service manager
/// gives it. Its `Debug` shows nothing of it.
pub struct JournalPassword(Vec<u8>);

impl JournalPassword {
    /// Refused when empty, longer than 1,024 bytes or holding a NUL, where the protocol's message would end it.
    pub fn new(bytes: Vec<u8>) -> Result<Self, JournalFault> {
        if bytes.is_empty() || bytes.len() > PASSWORD_MAX || bytes.contains(&0) {
            return Err(JournalFault::Refused(
                "a password is 1 to 1,024 bytes, none of them NUL",
            ));
        }
        Ok(JournalPassword(bytes))
    }

    /// The bytes, for the one connection that signs in with them.
    #[cfg_attr(
        not(feature = "postgres"),
        allow(dead_code, reason = "only the Postgres journal signs in")
    )]
    pub(crate) fn into_bytes(self) -> Vec<u8> {
        self.0
    }
}

impl fmt::Debug for JournalPassword {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("JournalPassword(..)")
    }
}
