//! The port to the durable record of intents. Its rules are migration `0033_ops_journal.sql` (ADR-180), and every
//! adapter keeps them (`tests/contract`): `MemoryJournal`, and `PostgresJournal` behind the `postgres` feature. The
//! rules that need no row, and what `read` answers from the rows, are written once here for both.

use std::ops::RangeInclusive;

use crate::provider::ProviderRef;
use crate::state::{AllocationId, CommandKind, Generation, Intent, Outcome, Pending};

/// A lease is 1 second to 15 minutes (`ops_reserve`): longer than the provider call's own time limit, short enough that
/// a lost controller's intent is reclaimed within a quarter hour.
pub const LEASE_MS: RangeInclusive<u64> = 1_000..=900_000;

/// The attempts an intent may have (`ops_intents.attempt`): more than any retry policy needs, so a planner that loops
/// stops here.
pub const ATTEMPTS: RangeInclusive<u32> = 1..=20;

/// `ops_intents.holder` and `ops_intents.provider_ref`, in characters as Postgres counts them.
const HOLDER_CHARS: RangeInclusive<usize> = 1..=120;
const PROVIDER_REF_CHARS: RangeInclusive<usize> = 1..=200;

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

impl Settle {
    /// Where the attempt stands once this is written.
    pub(crate) fn state(&self) -> AttemptState {
        match self {
            Settle::Accepted(_) => AttemptState::Accepted,
            Settle::Refused => AttemptState::Refused,
            Settle::Unknown => AttemptState::Unknown,
        }
    }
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
    /// The clock every time above is on, as it read when the snapshot was taken: the journal's own, from `read`.
    pub as_of_ms: u64,
}

impl Snapshot {
    /// The same snapshot on a clock that reads `now_ms` while this one's read `as_of_ms`. Two machines' clocks differ
    /// and a lease or a wait is judged on one of them; the offset is measured at the read, so it is off by no more
    /// than the read's own time (Cristian's algorithm without halving the round trip). A time field added above is
    /// moved here too.
    pub(crate) fn on_clock(mut self, now_ms: u64) -> Snapshot {
        let (from, to) = (self.as_of_ms, now_ms);
        let moved = |at_ms: u64| {
            if to >= from {
                at_ms.saturating_add(to - from)
            } else {
                at_ms.saturating_sub(from - to)
            }
        };
        if let Some(open) = &mut self.open {
            open.leased_until_ms = moved(open.leased_until_ms);
        }
        for pending in &mut self.last {
            pending.last_at_ms = moved(pending.last_at_ms);
        }
        self.as_of_ms = now_ms;
        self
    }
}

/// The journal's clock is its own (the database's in Postgres), never the caller's.
pub trait Journal {
    /// None when the allocation is not in the journal. `&mut` like the writes: an adapter may make its connection
    /// again on any call.
    fn read(&mut self, allocation: &AllocationId) -> Result<Option<Snapshot>, JournalFault>;
    fn reserve(&mut self, intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<Reservation, JournalFault>;
    /// False when nothing was written: the ticket's claim is no longer current, its lease ended, or the outcome is
    /// known. The caller lost the intent and stops.
    fn settle(&mut self, ticket: Ticket, outcome: Settle) -> Result<bool, JournalFault>;
    /// Take over an open intent whose lease ended; it becomes `Unknown`. None while its lease runs.
    fn reclaim(&mut self, intent_id: u64, holder: &Holder, lease_ms: u64) -> Result<Option<Ticket>, JournalFault>;
}

pub(crate) fn check_lease(lease_ms: u64) -> Result<(), JournalFault> {
    if LEASE_MS.contains(&lease_ms) {
        Ok(())
    } else {
        Err(JournalFault::Refused("a lease is 1 second to 15 minutes"))
    }
}

pub(crate) fn check_holder(holder: &Holder) -> Result<(), JournalFault> {
    if HOLDER_CHARS.contains(&holder.0.chars().count()) {
        Ok(())
    } else {
        Err(JournalFault::Refused("a holder is 1 to 120 characters"))
    }
}

/// What `ops_reserve` refuses before it reads a row.
pub(crate) fn check_reservation(intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<(), JournalFault> {
    check_lease(lease_ms)?;
    if !ATTEMPTS.contains(&intent.attempt) {
        return Err(JournalFault::Refused("an attempt is 1 to 20"));
    }
    check_holder(holder)
}

/// What `ops_settle` refuses before it reads a row: a provider's id is 1 to 200 characters.
pub(crate) fn check_outcome(outcome: &Settle) -> Result<(), JournalFault> {
    match outcome {
        Settle::Accepted(Some(reference)) if !PROVIDER_REF_CHARS.contains(&reference.0.chars().count()) => {
            Err(JournalFault::Refused("a provider's id is 1 to 200 characters"))
        }
        _ => Ok(()),
    }
}

/// Where an attempt stands, the words of `ops_intents.outcome`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum AttemptState {
    Reserved,
    Unknown,
    Accepted,
    Refused,
}

impl AttemptState {
    pub(crate) fn is_open(self) -> bool {
        matches!(self, AttemptState::Reserved | AttemptState::Unknown)
    }
}

/// One attempt as an adapter holds it.
#[derive(Clone, Debug)]
pub(crate) struct Attempt {
    pub(crate) id: u64,
    pub(crate) intent: Intent,
    pub(crate) state: AttemptState,
    pub(crate) holder: Holder,
    pub(crate) claim: u64,
    pub(crate) leased_until_ms: u64,
    /// When it was settled as accepted or refused; while it is open, when it was reserved.
    pub(crate) dated_ms: u64,
}

/// What `read` answers for an allocation from its attempts: the one in flight, and each command's accepted attempt of
/// any generation or else its last under the current one.
pub(crate) fn snapshot<'a>(
    generation: Generation,
    as_of_ms: u64,
    attempts: impl IntoIterator<Item = &'a Attempt>,
) -> Snapshot {
    let attempts: Vec<&Attempt> = attempts.into_iter().collect();
    let open = attempts.iter().find(|a| a.state.is_open()).map(|a| OpenIntent {
        id: a.id,
        intent: a.intent.clone(),
        unknown: a.state == AttemptState::Unknown,
        holder: a.holder.clone(),
        claim: a.claim,
        leased_until_ms: a.leased_until_ms,
    });
    let last = [CommandKind::Create, CommandKind::Cancel]
        .into_iter()
        .filter_map(|kind| last_of(&attempts, generation, kind))
        .collect();
    Snapshot {
        generation,
        open,
        last,
        as_of_ms,
    }
}

fn last_of(attempts: &[&Attempt], current: Generation, kind: CommandKind) -> Option<Pending> {
    let of_kind = || attempts.iter().filter(move |a| a.intent.kind == kind);
    let attempt = of_kind().find(|a| a.state == AttemptState::Accepted).or_else(|| {
        of_kind()
            .filter(|a| a.intent.generation == current)
            .max_by_key(|a| a.intent.attempt)
    })?;
    Some(Pending {
        kind,
        generation: attempt.intent.generation,
        attempts: attempt.intent.attempt,
        last: match attempt.state {
            AttemptState::Accepted => Outcome::Accepted,
            AttemptState::Refused => Outcome::Refused,
            AttemptState::Reserved | AttemptState::Unknown => Outcome::Unknown,
        },
        last_at_ms: attempt.dated_ms,
    })
}
