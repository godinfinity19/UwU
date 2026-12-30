//! What our programs and the doors they knock on agree on: a request signed with Ed25519 over what it is for, its moment
//! and its bytes. The product's doors read it with `app/src/lib/ops/signature.ts` (ADR-206) and the hosting door with
//! `PublicKey` here (ADR-249), and both sides of a door are held to one set of fixtures
//! (`runtime/ops/tests/contract/hosting`, `runtime/agent/tests/contract/enrollment`).

mod base64url;
#[cfg(feature = "client")]
mod client;
mod endpoint;
mod verify;

use std::fmt;

use ed25519_dalek::{Signer, SigningKey};

pub use base64url::{base64url, from_base64url};
#[cfg(feature = "client")]
pub use client::{agent, agent_through, never_left, DoorClient, Proxy, Reply};
pub use endpoint::{BadEndpoint, Endpoint};
pub use verify::{NotSigned, PublicKey, MOMENT_WINDOW_MS};

/// Where a door is on its host, what its requests are signed for, and the headers they carry it in. A
/// signature made for one door opens no other, so each names its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SignedWire {
    pub path: &'static str,
    /// The purpose the signature covers, ahead of the moment and the body.
    pub context: &'static str,
    pub timestamp_header: &'static str,
    pub signature_header: &'static str,
}

/// The hosting door: Rust Ops asks it to order, end, wipe or look up a server, and the program that holds the
/// provider's keys answers (`uwu-provider`, ADR-249).
pub const HOSTING: SignedWire = SignedWire {
    path: "/api/ops/hosting",
    context: "uwu-ops-hosting/v1",
    timestamp_header: "x-uwu-ops-timestamp",
    signature_header: "x-uwu-ops-signature",
};

/// The bytes a request's signature covers: what it is for, its moment as sent and its body as sent.
fn signed_bytes(wire: &SignedWire, timestamp: &str, body: &[u8]) -> Vec<u8> {
    let mut signed = Vec::with_capacity(wire.context.len() + timestamp.len() + 2 + body.len());
    signed.extend_from_slice(wire.context.as_bytes());
    signed.push(b'\n');
    signed.extend_from_slice(timestamp.as_bytes());
    signed.push(b'\n');
    signed.extend_from_slice(body);
    signed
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
        base64url(&self.0.sign(&signed_bytes(wire, timestamp, body)).to_bytes())
    }
}

impl fmt::Debug for RequestKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("RequestKey")
            .field("public", &self.public_base64url())
            .finish()
    }
}
