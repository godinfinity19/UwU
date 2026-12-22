//! What the agent asks the product, and what it reads in the answer (ADR-206). An ask is a version 1 JSON body that
//! names the host's public key and is signed by it; the product's door (`app/src/lib/ops/agent-ask.ts`) reads the same
//! fixtures as this crate's tests, and an answer that is not exactly one of the door's says nothing.

use std::fmt;
use std::num::NonZeroU64;

use serde::{Deserialize, Serialize};
use uwu_protocol::{RequestKey, SignedWire};

use crate::release::{Generation, Malformed, ServerId};

/// Where an ask goes on the product's host, what it is signed for and the headers it carries.
pub const WIRE: SignedWire = SignedWire {
    path: "/api/ops/agent",
    context: "uwu-agent/v1",
    timestamp_header: "x-uwu-agent-timestamp",
    signature_header: "x-uwu-agent-signature",
};
const VERSION: u8 = 1;
const TOKEN_LEN: usize = 64;

/// The token a server was prepared with, 64 lowercase hex digits: it lets one host in, once. Its `Debug` never shows it.
pub struct EnrollmentToken(String);

impl EnrollmentToken {
    pub fn parse(text: &str) -> Result<Self, Malformed> {
        let in_alphabet = text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
        if in_alphabet && text.len() == TOKEN_LEN {
            Ok(EnrollmentToken(text.to_owned()))
        } else {
            Err(Malformed)
        }
    }
}

impl fmt::Debug for EnrollmentToken {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("EnrollmentToken(..)")
    }
}

#[derive(Clone, Copy, Debug)]
pub enum Ask<'a> {
    /// Let this host in as the server's agent.
    Enroll {
        server: &'a ServerId,
        token: &'a EnrollmentToken,
    },
    /// Whether the host's key is still in, and under which generation of its server.
    Standing,
}

/// An ask ready to be sent: its body, and the values of `WIRE`'s two headers. The body of an enrollment holds the
/// token, so this has no `Debug`.
pub struct SignedAsk {
    pub timestamp: String,
    pub signature: String,
    pub body: Vec<u8>,
}

/// An ask's body: serde writes the fields in their declared order, which is the fixtures' order.
#[derive(Serialize)]
#[serde(untagged)]
enum Body<'a> {
    Enroll {
        v: u8,
        ask: &'static str,
        server: &'a str,
        token: &'a str,
        key: String,
    },
    Standing {
        v: u8,
        ask: &'static str,
        key: String,
    },
}

impl Ask<'_> {
    /// The ask signed by the host's key at `now_ms`, which must stand within a minute of the product's clock.
    pub fn signed(&self, identity: &RequestKey, now_ms: u64) -> SignedAsk {
        let key = identity.public_base64url();
        let body = match self {
            Ask::Enroll { server, token } => Body::Enroll {
                v: VERSION,
                ask: "enroll",
                server: server.as_str(),
                token: &token.0,
                key,
            },
            Ask::Standing => Body::Standing {
                v: VERSION,
                ask: "standing",
                key,
            },
        };
        let body = serde_json::to_vec(&body).unwrap_or_default();
        let timestamp = now_ms.to_string();
        SignedAsk {
            signature: identity.sign(&WIRE, &timestamp, &body),
            timestamp,
            body,
        }
    }
}

/// What the product says to an ask.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Answer {
    /// The host is in, under this generation of its server.
    Held(Generation),
    /// Not yet, and the token is still good: ask again.
    Later,
    /// No, for good: this host is not the server's agent, or no longer is.
    Refused,
}

#[derive(Deserialize)]
#[serde(tag = "answer", rename_all = "lowercase", deny_unknown_fields)]
enum Said {
    Held { v: u8, generation: NonZeroU64 },
    Later { v: u8 },
    Refused { v: u8 },
}

/// The answer in a body, or none when it is not exactly one: whoever asked has heard nothing, and asks again.
pub fn read_answer(body: &[u8]) -> Option<Answer> {
    let (version, answer) = match serde_json::from_slice(body).ok()? {
        Said::Held { v, generation } => (v, Answer::Held(Generation(generation.get()))),
        Said::Later { v } => (v, Answer::Later),
        Said::Refused { v } => (v, Answer::Refused),
    };
    (version == VERSION).then_some(answer)
}
