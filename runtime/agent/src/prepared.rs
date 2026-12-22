//! What a server is prepared with at its first boot: which server it is, the token that lets its host in, and where
//! the product answers (ADR-206). The product writes it into the order of the server (`app/src/lib/ops/first-boot.ts`)
//! and the provider's first boot leaves it in a file only Root reads.

use serde::Deserialize;
use uwu_protocol::Endpoint;

use crate::ask::EnrollmentToken;
use crate::release::{Malformed, ServerId};

const VERSION: u8 = 1;

/// Everything a new host knows before it asks for anything. The token is spent by the first key it lets in.
#[derive(Debug)]
pub struct Prepared {
    pub server: ServerId,
    pub token: EnrollmentToken,
    pub door: Endpoint,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Written {
    v: u8,
    server: String,
    token: String,
    door: String,
}

impl Prepared {
    /// Read the file's bytes: exactly the four fields the product writes, or nothing.
    pub fn read(file: &[u8]) -> Result<Self, Malformed> {
        let written: Written = serde_json::from_slice(file).map_err(|_| Malformed)?;
        if written.v != VERSION {
            return Err(Malformed);
        }
        Ok(Prepared {
            server: ServerId::parse(&written.server)?,
            token: EnrollmentToken::parse(&written.token)?,
            door: Endpoint::parse(&written.door).map_err(|_| Malformed)?,
        })
    }
}
