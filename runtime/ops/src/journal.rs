//! The port to the durable record of intents. Its rules are migration `0033_ops_journal.sql` (ADR-180), and every
//! adapter keeps them: `MemoryJournal` here, the Postgres one when Rust has a client.

use std::ops::RangeInclusive;

use crate::provider::ProviderRef;
use crate::state::{AllocationId, Generation, Intent, Pending};

/// A lease is 1 second to 15 minutes (`ops_reserve`): longer than the provider call's own time limit, short enough that
/// a lost controller's intent is reclaimed within a quarter hour.
pub const LEASE_MS: RangeInclusive<u64> = 1_000..=900_000;

/// The journal could not answer: nothing about the intent is known to have changed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JournalFault {
    /// The database could not be reached or the transaction failed.
    Unavailable,
    /// The journal refused the call as malformed: a caller's bug, never a race.
    Refused(&'static str),
}

/// One controller process. Unique per run, so a restarted controller never writes with a claim it no longer remembers.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Holder(pub String);

/// The right to write one intent's outcome: the intent's id and the claim version the journal gave its holder.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ticket {
    pub intent_id: u64,
    pub claim: u64,
}

/// The journal's answer to a reservation, the same words as `ops_reserve`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reservation {
    /// This controller holds the attempt: send it, then settle it with the ticket.
    Reserved(Ticket),
    /// Another controller holds this attempt.
    Taken,
    /// Another command is in flight on the server.
    Busy,
    /// The command was accepted before, under this generation or an earlier one.
    Done,
    /// The server's generation moved.
    Stale,
    /// The server is not in the journal.
    Unadopted,
}

/// How an attempt ended, as written back.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Settle {
    /// An accepted order must carry the provider's id; a cancel may not have one left to read.
    Accepted(Option<ProviderRef>),
    Refused,
    Unknown,
}

/// An intent whose outcome is not known yet: reserved and in flight, or unknown.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OpenIntent {
    pub id: u64,
    pub intent: Intent,
    /// Its answer was lost or its holder vanished: it may or may not have happened. False while it is in flight.
    pub unknown: bool,
    pub holder: Holder,
    pub claim: u64,
    pub leased_until_ms: u64,
}

/// What the journal holds for one allocation.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Snapshot {
    pub generation: Generation,
    /// At most one per server (`ops_intents_one_in_flight`).
    pub open: Option<OpenIntent>,
    /// Each command's accepted attempt, of any generation, or else its last attempt under the current one; an open
    /// one reads as `Unknown`.
    pub last: Vec<Pending>,
}

/// The journal's clock is its own (the database's in Postgres), never the caller's.
pub trait Journal {
    /// None when the allocation is not in the journal.
    fn read(&self, allocation: &AllocationId) -> Result<Option<Snapshot>, JournalFault>;
    fn reserve(&mut self, intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<Reservation, JournalFault>;
    /// False when nothing was written: the ticket's claim is no longer current, its lease ended, or the outcome is
    /// known. The caller lost the intent and stops.
    fn settle(&mut self, ticket: Ticket, outcome: Settle) -> Result<bool, JournalFault>;
    /// Take over an open intent whose lease ended; it becomes `Unknown`. None while its lease runs.
    fn reclaim(&mut self, intent_id: u64, holder: &Holder, lease_ms: u64) -> Result<Option<Ticket>, JournalFault>;
}
