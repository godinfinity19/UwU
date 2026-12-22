//! The product as the agent asks it (ADR-206): a port, and its adapter over the product's own door.

use std::fmt;
use std::time::{SystemTime, UNIX_EPOCH};

use uwu_protocol::{DoorClient, Endpoint, Reply, RequestKey, SignedWire};

use crate::ask::{read_answer, Answer, Ask};

/// Where an ask goes on the product's host, what it is signed for and the headers it carries (the door's `AGENT_WIRE`).
const WIRE: SignedWire = SignedWire {
    path: "/api/ops/agent",
    context: "uwu-agent/v1",
    timestamp_header: "x-uwu-agent-timestamp",
    signature_header: "x-uwu-agent-signature",
};
const USER_AGENT: &str = concat!("uwu-agent/", env!("CARGO_PKG_VERSION"));

/// Why an ask brought no answer. None of them is a refusal: the host still does not know, and asks again.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Unheard {
    /// Nothing left this host.
    Unsent,
    /// The door, or something in front of it, answered this status.
    Status(u16),
    /// A 200 that is not one of the door's answers.
    Unread,
    /// The ask may have arrived, and nothing readable came back.
    Silent,
}

pub trait Product {
    fn ask(&mut self, ask: Ask<'_>) -> Result<Answer, Unheard>;
}

/// The product's door, asked with the host's own key. An ask must stand within a minute of the product's clock.
pub struct ProductDoor {
    door: DoorClient,
    public_key: String,
    clock: Box<dyn Fn() -> u64>,
}

impl fmt::Debug for ProductDoor {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ProductDoor")
            .field("door", &self.door)
            .finish_non_exhaustive()
    }
}

impl ProductDoor {
    /// Asks signed at the moment this host's clock reads.
    pub fn new(endpoint: &Endpoint, identity: RequestKey) -> Self {
        Self::with_clock(endpoint, identity, now_ms)
    }

    /// Asks signed at the moment `clock` reads.
    pub fn with_clock(endpoint: &Endpoint, identity: RequestKey, clock: impl Fn() -> u64 + 'static) -> Self {
        ProductDoor {
            public_key: identity.public_base64url(),
            door: DoorClient::new(endpoint, WIRE, identity, USER_AGENT),
            clock: Box::new(clock),
        }
    }
}

impl Product for ProductDoor {
    fn ask(&mut self, ask: Ask<'_>) -> Result<Answer, Unheard> {
        match self.door.post((self.clock)(), &ask.body(&self.public_key)) {
            Reply::Read(body) => read_answer(&body).ok_or(Unheard::Unread),
            Reply::Unsent => Err(Unheard::Unsent),
            Reply::Status(status) => Err(Unheard::Status(status)),
            Reply::Silent => Err(Unheard::Silent),
        }
    }
}

/// This host's clock, in milliseconds since 1970.
pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|since| u64::try_from(since.as_millis()).ok())
        .unwrap_or_default()
}
