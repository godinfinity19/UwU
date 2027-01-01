//! What the gateway asks the database and tells it (ADR-249): whether a command may leave, which it answers once, on
//! which terms or for which server, and what became of it. The database is asked first and never believed alone.

mod postgres;

use std::fmt;
use std::net::IpAddr;

pub use postgres::PostgresJournal;
pub use uwu_database::Fault;

use crate::limits::Terms;
use crate::wire::{Allocation, Kind, Order, Refusal};
use crate::Day;

/// Lets one host in, once, under the generation it was opened for.
#[derive(Clone, PartialEq, Eq)]
pub struct HostToken(String);

impl HostToken {
    /// 32 bytes in lowercase hex.
    pub fn parse(text: &str) -> Option<Self> {
        let hex = text.len() == 64 && text.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'));
        hex.then(|| HostToken(text.to_owned()))
    }

    /// The token itself, which goes into the first-boot data and nowhere else.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Shows that there is a token and not which, since what is printed ends up in a log.
impl fmt::Debug for HostToken {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("HostToken(..)")
    }
}

/// What the database answers a command that asks to leave.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Dispatch {
    /// It may, once: this is its receipt.
    Leave {
        receipt: i64,
        provider: String,
        on: On,
    },
    /// Its receipt was given before, so it may have left already.
    Repeat,
    No(Refusal),
}

/// What a command is sent on, from the database's record and never from the command.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum On {
    /// The terms the server was wanted on.
    Terms(Terms),
    /// The provider's id of the server that was ordered.
    Server(String),
}

/// What became of a command, as its receipt is closed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Settled {
    Accepted { server: String, ends_on: Option<Day> },
    Refused,
}

/// A command of an allocation, as the database has it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Sending {
    pub kind: Kind,
    pub generation: i64,
    pub attempt: i32,
    /// Still waiting for its answer on Rust Ops' side, which may be about to send it.
    pub is_reserved: bool,
    /// None while it never asked to leave.
    pub receipt: Option<Receipt>,
}

/// The database's word that a command may leave, given once, and what became of the command since.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Receipt {
    pub id: i64,
    /// Milliseconds since 1970.
    pub given_at: u64,
    /// None while nobody knows what became of it.
    pub answer: Option<Closed>,
}

/// How a receipt was closed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Closed {
    Accepted(String),
    Refused,
}

impl Sending {
    /// Whether this is that very command.
    pub fn is(&self, order: &Order) -> bool {
        self.kind == order.kind && self.generation == order.generation && self.attempt == order.attempt
    }

    /// The provider's id of the server this sending ordered.
    pub fn ordered(&self) -> Option<&str> {
        match &self.receipt.as_ref()?.answer {
            Some(Closed::Accepted(server)) if self.kind == Kind::Create => Some(server),
            _ => None,
        }
    }
}

/// What the database answers when a host is to be let in.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HostOpened {
    Opened(HostToken),
    No(Refusal),
}

/// All the gateway needs of the database. The tests put one of their own in its place.
pub trait Journal: Send {
    /// Asks for the command's receipt. Kept by the database before it answers, so it is asked once for each send.
    fn dispatch(&mut self, order: &Order) -> Result<Dispatch, Fault>;

    /// Closes a receipt. False when it was closed with another answer.
    fn settle(&mut self, receipt: i64, settled: &Settled) -> Result<bool, Fault>;

    /// Gives back the receipt of a command that did not leave, so that its attempt can be asked for again. False when it
    /// was closed with an answer.
    fn hand_back(&mut self, receipt: i64) -> Result<bool, Fault>;

    /// Every command of the allocation, the oldest first.
    fn sendings(&mut self, allocation: &Allocation) -> Result<Vec<Sending>, Fault>;

    /// Keeps the server's address for its customer's page.
    fn address(&mut self, allocation: &Allocation, address: IpAddr) -> Result<(), Fault>;

    /// A token for the host a create or a wipe prepares. It ends the one opened before it.
    fn open_host(&mut self, allocation: &Allocation, generation: i64) -> Result<HostOpened, Fault>;

    /// Whether the host prepared under the allocation's present generation has been heard from.
    fn is_host_heard(&mut self, allocation: &Allocation) -> Result<bool, Fault>;
}
