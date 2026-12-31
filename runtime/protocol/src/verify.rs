//! The door's half of a signed request. A request is read when Ed25519 verifies its signature over what it is for, its
//! moment and its bytes, and its moment stands within a minute of the door's clock. A replay inside that minute is the
//! door's own to answer: an order's receipt is taken once.

use ed25519_dalek::{Signature, VerifyingKey};

use crate::{from_base64url, signed_bytes, SignedWire};

/// How far a request's moment may stand from the door's clock, either way.
pub const MOMENT_WINDOW_MS: u64 = 60_000;
/// Milliseconds since the epoch in no more digits than every reader of the wire holds exactly.
const MOST_DIGITS: usize = 15;

/// Why a request is not one the program signed for this door.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NotSigned {
    /// No moment or no signature to read.
    Unsigned,
    /// Another key's, or for another door, another moment or other bytes.
    Signature,
    /// Signed more than a minute from the door's clock.
    Moment,
}

/// The key a door knows a program by. There is none for bytes that are no point on the curve, nor for a point of small
/// order, under which a signature can be written without any secret (libsodium's `has_small_order`).
#[derive(Clone, Debug)]
pub struct PublicKey(VerifyingKey);

impl PublicKey {
    /// The key as the program writes its own: 32 bytes in base64url without padding.
    pub fn from_base64url(text: &str) -> Option<Self> {
        let bytes = <[u8; 32]>::try_from(from_base64url(text)?).ok()?;
        let key = VerifyingKey::from_bytes(&bytes).ok()?;
        (!key.is_weak()).then_some(PublicKey(key))
    }

    /// Whether `body` came signed by this key for `wire`, with the moment and the signature its headers carry (`header`
    /// answers one by its name), within a minute of `now_ms`.
    pub fn check<'a>(
        &self,
        wire: &SignedWire,
        header: impl Fn(&str) -> Option<&'a str>,
        body: &[u8],
        now_ms: u64,
    ) -> Result<(), NotSigned> {
        let timestamp = header(wire.timestamp_header).ok_or(NotSigned::Unsigned)?;
        let moment = moment(timestamp).ok_or(NotSigned::Unsigned)?;
        let signature = header(wire.signature_header)
            .and_then(from_base64url)
            .and_then(|bytes| Signature::from_slice(&bytes).ok())
            .ok_or(NotSigned::Unsigned)?;
        // strictly (RFC 8032 §5.1.7), so that a request has one valid signature
        self.0
            .verify_strict(&signed_bytes(wire, timestamp, body), &signature)
            .map_err(|_| NotSigned::Signature)?;
        if now_ms.abs_diff(moment) <= MOMENT_WINDOW_MS {
            Ok(())
        } else {
            Err(NotSigned::Moment)
        }
    }
}

fn moment(timestamp: &str) -> Option<u64> {
    let digits = (1..=MOST_DIGITS).contains(&timestamp.len()) && timestamp.bytes().all(|byte| byte.is_ascii_digit());
    digits.then(|| timestamp.parse().ok()).flatten()
}
