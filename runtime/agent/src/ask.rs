//! What the agent asks and tells the product, and what it reads in the answer (ADR-206). An ask is a version 1 JSON body that
//! names the host's public key and is signed by it; the product's door (`app/src/lib/ops/agent-ask.ts`) reads the same
//! fixtures as this crate's tests, and an answer that is not exactly one of the door's says nothing.

use std::fmt;
use std::num::NonZeroU64;

use serde::{Deserialize, Serialize};

use crate::release::{bytes_of, Generation, Malformed, Sequence, ServerId, Signature, MANIFEST_MAX};
use crate::stack::STACK_MAX;

const VERSION: u8 = 1;
const TOKEN_LEN: usize = 64;
const SIGNATURE_LEN: usize = 64;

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
    /// The same, and the newest release of that generation while the product was not told how it ended here.
    Newest,
    /// How a release ended on this host.
    Report { release: Sequence, ended: Ended },
}

/// How a release ended on its host. The product hears nothing of one that has not ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Ended {
    Healthy,
    /// It was unhealthy, and the healthy one before it was put back.
    RolledBack,
    /// It was unhealthy, and nothing could be put back.
    Stuck,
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
        key: &'a str,
    },
    Standing {
        v: u8,
        ask: &'static str,
        key: &'a str,
    },
    Report {
        v: u8,
        ask: &'static str,
        release: u64,
        ended: Ended,
        key: &'a str,
    },
}

impl Ask<'_> {
    /// The ask's body, from the host whose public key this is. An enrollment's holds the token.
    pub(crate) fn body(&self, key: &str) -> Vec<u8> {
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
            Ask::Newest => Body::Standing {
                v: VERSION,
                ask: "newest",
                key,
            },
            Ask::Report {
                release: Sequence(release),
                ended,
            } => Body::Report {
                v: VERSION,
                ask: "report",
                release: *release,
                ended: *ended,
                key,
            },
        };
        serde_json::to_vec(&body).unwrap_or_default()
    }
}

/// What the product says to an ask.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Answer {
    /// The host is in, under this generation of its server.
    Held(Generation),
    /// It is in, and this release waits for it. Nothing in it is believed for having come from the product.
    Release(Generation, Envelope),
    /// Not yet, and the token is still good: ask again.
    Later,
    /// No, for good: this host is not the server's agent, or no longer is.
    Refused,
}

/// A release as it travels: the bytes its signer signed, the signature over them, and the artifact they name.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Envelope {
    pub manifest: Vec<u8>,
    pub signature: Signature,
    pub artifact: Vec<u8>,
}

#[derive(Deserialize)]
#[serde(tag = "answer", rename_all = "lowercase", deny_unknown_fields)]
enum Said {
    Held {
        v: u8,
        generation: NonZeroU64,
    },
    Release {
        v: u8,
        generation: NonZeroU64,
        manifest: String,
        signature: String,
        artifact: String,
    },
    Later {
        v: u8,
    },
    Refused {
        v: u8,
    },
}

/// The answer in a body, or none when it is not exactly one: whoever asked has heard nothing, and asks again.
pub fn read_answer(body: &[u8]) -> Option<Answer> {
    let (version, answer) = match serde_json::from_slice(body).ok()? {
        Said::Held { v, generation } => (v, Answer::Held(Generation(generation.get()))),
        Said::Release {
            v,
            generation,
            manifest,
            signature,
            artifact,
        } => {
            if manifest.len() > MANIFEST_MAX || artifact.len() > STACK_MAX {
                return None;
            }
            let envelope = Envelope {
                manifest: manifest.into_bytes(),
                signature: Signature(bytes_of::<SIGNATURE_LEN>(&signature).ok()?.to_vec()),
                artifact: artifact.into_bytes(),
            };
            (v, Answer::Release(Generation(generation.get()), envelope))
        }
        Said::Later { v } => (v, Answer::Later),
        Said::Refused { v } => (v, Answer::Refused),
    };
    (version == VERSION).then_some(answer)
}
