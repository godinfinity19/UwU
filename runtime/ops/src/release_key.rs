//! The release key held by the program that issues, handed to it by its service manager for that run alone.

use std::fmt;

use ed25519_dalek::{Signer as _, SigningKey};
use uwu_protocol::base64url;

use crate::issue::{Signer, Unsigned};

/// The Ed25519 key whose public half every managed host is prepared with (`agent.signer` of the gateway's limits). Its
/// `Debug` shows that half only, and the seed is wiped when the key is dropped.
pub struct ReleaseKey(SigningKey);

impl ReleaseKey {
    /// The key whose seed is these 32 bytes (RFC 8032's private key).
    pub fn from_seed(seed: [u8; 32]) -> Self {
        ReleaseKey(SigningKey::from_bytes(&seed))
    }

    /// The public half: 32 bytes in base64url without padding.
    pub fn public_base64url(&self) -> String {
        base64url(self.0.verifying_key().as_bytes())
    }
}

impl Signer for ReleaseKey {
    fn sign(&mut self, manifest: &[u8]) -> Result<[u8; 64], Unsigned> {
        Ok(self.0.sign(manifest).to_bytes())
    }
}

impl fmt::Debug for ReleaseKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ReleaseKey")
            .field("public", &self.public_base64url())
            .finish()
    }
}
