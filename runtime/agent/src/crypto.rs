//! The real adapters of the two crypto ports (ADR-186): Ed25519 for the release signer's signature and SHA-256 for the
//! artifact's digest, from reviewed crates, never written here.

use std::io::{self, Read, Write};

use ed25519_dalek::{Signature as EdSignature, VerifyingKey, PUBLIC_KEY_LENGTH};
use sha2::{Digest as _, Sha256};

use crate::release::{Digest, Signature};
use crate::verify::{Hasher, Verifier};

/// A public key that cannot verify a release: not a point on the curve, or a weak one that a forged signature could
/// satisfy for any message.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct KeyRejected;

/// Verifies the release signer's signatures with its public key, the only key a host ever holds.
#[derive(Clone, Debug)]
pub struct Ed25519Verifier {
    key: VerifyingKey,
}

impl Ed25519Verifier {
    pub fn from_public_key(bytes: &[u8; PUBLIC_KEY_LENGTH]) -> Result<Self, KeyRejected> {
        let key = VerifyingKey::from_bytes(bytes).map_err(|_| KeyRejected)?;
        if key.is_weak() {
            return Err(KeyRejected);
        }
        Ok(Ed25519Verifier { key })
    }
}

impl Verifier for Ed25519Verifier {
    /// Strict verification (RFC 8032 §5.1.7 with canonical `S` and no small-order `R`), so one release has one valid
    /// signature and a signature of any other length holds for nothing.
    fn holds(&self, message: &[u8], signature: &Signature) -> bool {
        EdSignature::from_slice(&signature.0).is_ok_and(|signature| self.key.verify_strict(message, &signature).is_ok())
    }
}

/// SHA-256 over the artifact as it streams, a block at a time; an interrupted read is retried by `io::copy`.
#[derive(Clone, Copy, Debug, Default)]
pub struct Sha256Hasher;

impl Hasher for Sha256Hasher {
    fn digest(&self, artifact: &mut dyn Read) -> io::Result<Digest> {
        let mut sink = Sha256Sink(Sha256::new());
        io::copy(artifact, &mut sink)?;
        let hex: String = sink.0.finalize().iter().map(|byte| format!("{byte:02x}")).collect();
        Digest::from_hex(&hex).map_err(|_| io::Error::other("a SHA-256 digest is 64 hex digits"))
    }
}

/// `io::copy` needs a writer; the crate's own `Write` would pull in more than its `std` feature.
struct Sha256Sink(Sha256);

impl Write for Sha256Sink {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.update(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
