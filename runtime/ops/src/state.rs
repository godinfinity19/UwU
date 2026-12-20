//! What an allocation should be, what the provider says it is, and the command in flight, in the product's words.

use std::fmt;

/// The allocation's id in the canonical database: one purchased server slot of one organisation.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct AllocationId(pub String);

/// Which management authority over the server is current. It only grows: a handoff or a reimage starts a new one, and
/// anything issued under an older one is refused.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Generation(pub u64);

/// A server's state as the provider reports it, the same words as the hosting port (`lib/hosting/port.ts`).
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
    /// The provider holds no server for this allocation, as far as a correlated lookup can tell.
    NoServer,
    Server(ServerStatus),
}

/// A provider command: both cost money or cannot be taken back, so both are issued once per intent.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum CommandKind {
    Create,
    Cancel,
}

impl fmt::Display for CommandKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            CommandKind::Create => "create",
            CommandKind::Cancel => "cancel",
        })
    }
}

/// One intent's identity: the allocation, its generation, the command. Two controllers planning the same step derive
/// the same key, so the journal lets one of them send it.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct IntentKey(pub String);

impl IntentKey {
    pub fn of(allocation: &AllocationId, generation: Generation, kind: CommandKind) -> Self {
        IntentKey(format!("{}:{}:{}", allocation.0, generation.0, kind))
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

/// The command in flight for an allocation, as the journal keeps it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pending {
    pub kind: CommandKind,
    pub generation: Generation,
    pub attempts: u32,
    pub last: Outcome,
    /// Milliseconds since the epoch, the database's clock, when the last attempt ended.
    pub last_at_ms: u64,
}
