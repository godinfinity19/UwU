//! What a server is prepared with at its first boot: which server it is, the token that lets its host in, where the
//! product answers (ADR-206), and whose releases it applies. The provider gateway writes it into the order of the
//! server (`runtime/provider/src/first_boot.rs`) and the provider's first boot leaves it in a file only Root reads.
//!
//! The release signer's public key comes here and nowhere else: whoever answers the host later, with a release or
//! anything, cannot also say whose signature makes it good.

use serde::Deserialize;
use uwu_protocol::Endpoint;

use crate::ask::EnrollmentToken;
use crate::crypto::Ed25519Verifier;
use crate::release::{bytes_of, Malformed, ServerId};

const VERSION: u8 = 1;

/// Everything a new host knows before it asks for anything. The token is spent by the first key it lets in.
#[derive(Debug)]
pub struct Prepared {
    pub server: ServerId,
    pub token: EnrollmentToken,
    pub door: Endpoint,
    /// Checks the releases of the one signer this host obeys. A host brought none applies no release.
    pub signer: Option<Ed25519Verifier>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Written {
    v: u8,
    server: String,
    token: String,
    door: String,
    signer: Option<String>,
}

impl Prepared {
    /// Read the file's bytes: exactly the fields the product writes, or nothing.
    pub fn read(file: &[u8]) -> Result<Self, Malformed> {
        let written: Written = serde_json::from_slice(file).map_err(|_| Malformed)?;
        if written.v != VERSION {
            return Err(Malformed);
        }
        Ok(Prepared {
            server: ServerId::parse(&written.server)?,
            token: EnrollmentToken::parse(&written.token)?,
            door: Endpoint::parse(&written.door).map_err(|_| Malformed)?,
            signer: written.signer.as_deref().map(signer).transpose()?,
        })
    }
}

fn signer(hex: &str) -> Result<Ed25519Verifier, Malformed> {
    Ed25519Verifier::from_public_key(&bytes_of(hex)?).map_err(|_| Malformed)
}
