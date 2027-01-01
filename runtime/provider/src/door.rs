//! The gateway's one door: the commands Rust Ops signs, on this machine alone.
//!
//! Rust Ops reads an answer whose status refuses as "nothing was done", so a request is turned away only before its
//! command is taken. From then on the answer says what became of it.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex, PoisonError};

use uwu_listener::{Manners, Refused, Request, Response};
use uwu_protocol::{NotSigned, PublicKey, HOSTING};

use crate::gate::{Clock, Gate, Said};
use crate::journal::Journal;
use crate::log::{Line, Log};
use crate::servers::Provider;
use crate::wire::{parse, Command, MOST_BODY};

/// The time over which commands are counted.
const A_MINUTE_MS: u64 = 60_000;
/// Far more than Rust Ops sends at its own pace, and few enough that a program gone wild does not spend the company's
/// welcome at its provider.
const COMMANDS_A_MINUTE: usize = 120;

/// How the listener speaks where no command was read.
pub const MANNERS: Manners = Manners {
    most_body: MOST_BODY,
    refused: |refused: Refused| turned(refused.status(), "request"),
    busy: || turned(429, "busy"),
    // the call may have sent something before it broke
    failed: || turned(500, "failed"),
};

/// The door with what it needs: the gate behind it, the key it knows Rust Ops by, the log and a clock.
pub struct Door<J, P> {
    gate: Gate<J, P>,
    commander: PublicKey,
    log: Arc<Log>,
    clock: Clock,
    /// When each command of the last minute came.
    taken: Mutex<VecDeque<u64>>,
}

impl<J: Journal, P: Provider> Door<J, P> {
    /// Opens the door for whoever signs with `commander`, and for nobody else.
    pub fn new(gate: Gate<J, P>, commander: PublicKey, log: Arc<Log>, clock: Clock) -> Self {
        Door {
            gate,
            commander,
            log,
            clock,
            taken: Mutex::default(),
        }
    }

    /// Takes one request from Rust Ops: checks it, passes the command to the gate and writes the reply.
    pub fn answer(&self, request: &Request) -> Response {
        match self.command(request) {
            Ok(command) => said(&self.gate.take(&command)),
            Err((status, why)) => {
                self.log.write(&Line::Turned { status, why });
                turned(status, why)
            }
        }
    }

    /// Whether the gateway sends nothing more until it is started again.
    pub fn is_stopped(&self) -> bool {
        self.gate.is_stopped()
    }

    /// Everything a request has to pass before it counts as a command: the right address, a good signature that is
    /// not old, no more than the minute allows, and words this gateway knows.
    fn command(&self, request: &Request) -> Result<Command, (u16, &'static str)> {
        if request.path != HOSTING.path {
            return Err((404, "path"));
        }
        if request.method != "POST" {
            return Err((405, "method"));
        }
        let now = (self.clock)();
        self.commander
            .check(&HOSTING, |name| request.header(name), &request.body, now)
            .map_err(|why| (401, not_signed(why)))?;
        // counted once it is Rust Ops for certain, so that nobody else uses up its minute
        if !self.is_within_a_minute(now) {
            return Err((429, "too-many"));
        }
        parse(&request.body).ok_or((400, "command"))
    }

    /// Whether there is room for one more in the last minute, which is then counted.
    fn is_within_a_minute(&self, now: u64) -> bool {
        let mut taken = self.taken.lock().unwrap_or_else(PoisonError::into_inner);
        while taken.front().is_some_and(|at| now.saturating_sub(*at) >= A_MINUTE_MS) {
            taken.pop_front();
        }
        let is_within = taken.len() < COMMANDS_A_MINUTE;
        if is_within {
            taken.push_back(now);
        }
        is_within
    }
}

/// The reason in a word, for the log and the answer.
fn not_signed(why: NotSigned) -> &'static str {
    match why {
        NotSigned::Unsigned => "unsigned",
        NotSigned::Signature => "signature",
        NotSigned::Moment => "moment",
    }
}

/// The gate's answer as a reply. What could not be read is a 503, so that Rust Ops never takes it for "nothing
/// there".
fn said(said: &Said) -> Response {
    let body = match said {
        Said::Answer(answer) => answer.body(),
        Said::Seen(seen) => seen.body(),
        Said::Unread => return turned(503, "unread"),
    };
    Response { status: 200, body }
}

/// The reply to a request that was turned away, with its reason.
fn turned(status: u16, why: &'static str) -> Response {
    Response {
        status,
        body: format!("{{\"turned\":\"{why}\"}}"),
    }
}
