//! One request to the company's door, over the doors' safe settings (`uwu_protocol::agent`).

use std::time::Duration;

use uwu_protocol::{agent, Endpoint};

use crate::secret::Token;

pub const DOOR_PATH: &str = "/api/vault/calls";
/// The longest one request waits for its answer: a function at work outlasts a first try, which the next then finds.
const WHOLE_REQUEST: Duration = Duration::from_secs(90);
/// The door's largest answer is three moments; a larger one is not the door's.
const ANSWER_MAX_BYTES: u64 = 64 * 1024;

#[derive(Debug, PartialEq, Eq)]
pub enum Reply {
    Answered {
        status: u16,
        body: Vec<u8>,
    },
    /// The door may or may not have had the request.
    Nothing,
}

pub trait Door: Send + Sync {
    /// Sends one body as this consumer, waiting `within` at most.
    fn post(&self, token: &Token, body: &[u8], within: Duration) -> Reply;
}

pub struct HttpDoor {
    address: String,
    agent: ureq::Agent,
}

impl HttpDoor {
    pub fn new(endpoint: &Endpoint) -> Self {
        HttpDoor {
            address: format!("{}{DOOR_PATH}", endpoint.origin()),
            agent: agent(concat!("uwu-vault/", env!("CARGO_PKG_VERSION")), WHOLE_REQUEST),
        }
    }
}

impl Door for HttpDoor {
    fn post(&self, token: &Token, body: &[u8], within: Duration) -> Reply {
        let sent = self
            .agent
            .post(&self.address)
            .config()
            .timeout_global(Some(within.min(WHOLE_REQUEST)))
            .build()
            .header("content-type", "application/json")
            .header("authorization", token.bearer())
            .send(body);
        let Ok(mut response) = sent else {
            return Reply::Nothing;
        };
        let status = response.status().as_u16();
        match response.body_mut().with_config().limit(ANSWER_MAX_BYTES).read_to_vec() {
            Ok(body) => Reply::Answered { status, body },
            Err(_) => Reply::Nothing,
        }
    }
}
