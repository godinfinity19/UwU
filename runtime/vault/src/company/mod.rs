//! The company's door, seen from a customer's server: one address read at the start, the consumer's token from a file,
//! and the policy of what is sent again (`chain`) and when nothing is sent at all (`gate`).

mod chain;
mod clock;
mod gate;
mod transport;

use std::sync::{Arc, Mutex, PoisonError};

use serde_json::Value;

pub use clock::{Clock, SystemClock};
pub use transport::{Door, HttpDoor, Reply};

use crate::answer::{Answer, Why};
use crate::secret::TokenFile;
use gate::Gate;

/// A call of a function the company holds, as the caller made it.
pub struct Call<'a> {
    pub request_id: &'a str,
    pub function: &'a str,
    pub version: u64,
    pub input: &'a Value,
}

pub struct Company {
    door: Option<Box<dyn Door>>,
    token: TokenFile,
    clock: Arc<dyn Clock>,
    gate: Mutex<Gate>,
}

impl Company {
    /// `door` is `None` on a server given no company address: its functions answer `not-connected`.
    pub fn new(door: Option<Box<dyn Door>>, token: TokenFile, clock: Arc<dyn Clock>) -> Self {
        Company {
            door,
            token,
            clock,
            gate: Mutex::new(Gate::default()),
        }
    }

    /// Why a call could not be made now, without knocking; `None` when it could.
    pub fn closed(&self) -> Option<Why> {
        let Some(token) = self.door.as_ref().and_then(|_| self.token.current()) else {
            return Some(Why::NotConnected);
        };
        self.lock().closed(token.fingerprint(), self.clock.now_ms())
    }

    /// The answer, and how many requests it took.
    pub fn call(&self, call: &Call<'_>) -> (Answer, u32) {
        let (Some(door), Some(token)) = (self.door.as_deref(), self.token.current()) else {
            return (Answer::no(Why::NotConnected), 0);
        };
        if let Some(why) = self.lock().enter(token.fingerprint(), self.clock.now_ms()) {
            return (Answer::no(why), 0);
        }
        let (answer, tries) = chain::run(door, self.clock.as_ref(), &token, call);
        let now = self.clock.now_ms();
        let mut gate = self.lock();
        match &answer {
            Answer::No {
                why: Why::NotAConsumer, ..
            } => {
                gate.refused(token.fingerprint(), now);
                (Answer::no(Why::NotConnected), tries)
            }
            Answer::No {
                why: Why::Unavailable, ..
            } => {
                gate.unreachable(now);
                (answer, tries)
            }
            _ => {
                gate.reached();
                (answer, tries)
            }
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Gate> {
        // the gate holds counters only, so what a panicked call left in it is still true
        self.gate.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
