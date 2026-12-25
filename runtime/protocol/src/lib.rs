//! What our programs and the product's doors agree on: a request signed with Ed25519 over what it is for, its moment
//! and its bytes. The doors' half is `app/src/lib/ops/signature.ts`, and both halves are held to one set of fixtures a
//! door (`runtime/ops/tests/contract/hosting`, ADR-190; `runtime/agent/tests/contract/enrollment`, ADR-206).

#[cfg(feature = "client")]
mod client;
mod endpoint;

use std::fmt;

use ed25519_dalek::{Signer, SigningKey};

#[cfg(feature = "client")]
pub use client::{agent, DoorClient, Reply};
pub use endpoint::{BadEndpoint, Endpoint};

const BASE64URL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// Where a door is on the product's host, what its requests are signed for, and the headers they carry it in. A
/// signature made for one door opens no other, so each names its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SignedWire {
    pub path: &'static str,
    /// The purpose the signature covers, ahead of the moment and the body.
    pub context: &'static str,
    pub timestamp_header: &'static str,
    pub signature_header: &'static str,
}

/// A program's own signing key: the 32-byte Ed25519 seed whose public half the product knows it by. Its `Debug` shows
/// the public half only, and the seed is wiped when the key is dropped.
pub struct RequestKey(SigningKey);

impl RequestKey {
    /// The key whose seed is these 32 bytes (RFC 8032's private key).
    pub fn from_seed(seed: [u8; 32]) -> Self {
        RequestKey(SigningKey::from_bytes(&seed))
    }

    /// The public half: 32 bytes in base64url without padding.
    pub fn public_base64url(&self) -> String {
        base64url(self.0.verifying_key().as_bytes())
    }

    /// The signature header's value for a request sent on `wire` at `timestamp` with `body`.
    pub fn sign(&self, wire: &SignedWire, timestamp: &str, body: &[u8]) -> String {
        let mut signed = Vec::with_capacity(wire.context.len() + timestamp.len() + 2 + body.len());
        signed.extend_from_slice(wire.context.as_bytes());
        signed.push(b'\n');
        signed.extend_from_slice(timestamp.as_bytes());
        signed.push(b'\n');
        signed.extend_from_slice(body);
        base64url(&self.0.sign(&signed).to_bytes())
    }
}

impl fmt::Debug for RequestKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("RequestKey")
            .field("public", &self.public_base64url())
            .finish()
    }
}

/// Base64url without padding (RFC 4648 §5): how a public key or a signature is written for the product.
pub fn base64url(bytes: &[u8]) -> String {
    let mut text = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let group = chunk
            .iter()
            .enumerate()
            .fold(0u32, |group, (at, byte)| group | u32::from(*byte) << (16 - 8 * at));
        for digit in 0..=chunk.len() {
            let index = (group >> (18 - 6 * digit)) & 0x3f;
            text.push(char::from(BASE64URL[index as usize]));
        }
    }
    text
}
