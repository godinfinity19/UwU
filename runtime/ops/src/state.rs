//! What an allocation should be, what the provider says it is, and the command in flight, in the product's words.

use std::fmt;

use crate::clock::At;

/// The allocation's id in the canonical database: one purchased server slot of one organisation. Ordered as its text,
/// which for a uuid in Postgres' own spelling (lowercase, hyphenated) is the uuid's order.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct AllocationId(pub String);

/// Which management authority over the server is current. It only grows: a handoff or a reimage starts a new one, and
/// anything issued under an older one is refused.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Generation(pub u64);

/// A server's state as the provider reports it, in the words the gateway answers with (`runtime/provider/src/wire.rs`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ServerStatus {
    Provisioning,
    Running,
    Stopped,
    /// The provider waits on the account (a payment, an identity check): no retry fixes it.
    NeedsAction,
    Failed,
    Unknown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DesiredState {
    /// A server ordered and running for this allocation.
    Running,
    /// No server: the contract ended or never started.
    Ended,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Desired {
    pub allocation: AllocationId,
    pub generation: Generation,
    pub state: DesiredState,
}

/// What the provider said last, read by the adapter.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Observed {
    /// No order is known to have been taken for this allocation, and the provider shows no server by its name.
    NoServer,
    /// The provider answers that the server it took the order for is not there.
    Gone,
    Server(ServerStatus),
    /// The provider ends the server's contract on a day it named: cancelled, it runs on until then and is gone after.
    Ending,
    /// More than one server answers to the allocation.
    Several,
}

/// A provider command: each costs money or cannot be taken back, so each is issued once per intent.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum CommandKind {
    Create,
    Cancel,
    /// The server is wiped and starts from a clean system: how one comes back from its customer (ADR-209).
    Reinstall,
}

impl CommandKind {
    pub(crate) const ALL: [CommandKind; 3] = [CommandKind::Create, CommandKind::Cancel, CommandKind::Reinstall];

    /// The word the journal (`ops_intents.kind`) and the logs use.
    pub fn as_str(self) -> &'static str {
        match self {
            CommandKind::Create => "create",
            CommandKind::Cancel => "cancel",
            CommandKind::Reinstall => "reinstall",
        }
    }
}

impl fmt::Display for CommandKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// One attempt of one command on one allocation under one generation: the journal holds each once, so two controllers
/// planning the same step derive the same intent and one of them sends it. A refused attempt changed nothing, so the
/// next one is an intent of its own.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Intent {
    pub allocation: AllocationId,
    pub generation: Generation,
    pub kind: CommandKind,
    /// From 1.
    pub attempt: u32,
}

impl fmt::Display for Intent {
    /// `allocation:generation:kind`, with `#attempt` after the first: the name logs and traces carry.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}:{}:{}", self.allocation.0, self.generation.0, self.kind)?;
        if self.attempt > 1 {
            write!(f, "#{}", self.attempt)?;
        }
        Ok(())
    }
}

/// How the last attempt of the command in flight ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// The provider took it; its effect shows in what it reports.
    Accepted,
    /// The provider refused it outright: nothing happened, it may be tried again.
    Refused,
    /// The request left and no answer came back: it may or may not have happened.
    Unknown,
}

/// The last attempt of a command for an allocation, as the journal keeps it, its time on clock `C`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pending<C> {
    pub kind: CommandKind,
    pub generation: Generation,
    pub attempts: u32,
    pub last: Outcome,
    /// When the last attempt ended.
    pub last_at: At<C>,
}
