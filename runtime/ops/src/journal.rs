//! The port to the durable record of intents. Its rules are migration `0033_ops_journal.sql` (ADR-180), and every
//! adapter keeps them (`tests/contract`): `MemoryJournal`, and `PostgresJournal` behind the `postgres` feature. The
//! rules that need no row, and what `read` answers from the rows, are written once here for both, as is how a move of
//! who holds a server is judged before its door (`Authorities`, migration `0039`, ADR-197; `tests/authorities`) and
//! which of its moves stand on a fact the product reported (`Reports`, migration `0042`, ADR-198), read for every
//! server a handover waits on as one list (`Handovers`), and which stand on the new host of a server that comes back
//! (`Rebuilds`, migration `0050`, ADR-220).

use std::fmt;
use std::ops::RangeInclusive;

use crate::authority::{apply, Authority, Cursor, Event, Export, Fact, Refusal, Stage};
use crate::clock::{At, OnController, OnJournal};
use crate::plan::ReviewReason;
use crate::provider::ProviderRef;
use crate::state::{AllocationId, CommandKind, Desired, Generation, Intent, Outcome, Pending};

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
    /// The database could not be reached or the call did not end, for the reason named.
    Unavailable(Unanswered),
    /// The journal refused the call as malformed: a caller's bug, never a race.
    Refused(&'static str),
}

/// Why the journal did not answer, in a word of its own and the database's code when it gave one, never the database's
/// or the network's message, which may name a host or an address (ADR-192: a log line carries neither).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Unanswered {
    /// No connection was made and nothing more is known: the address did not answer or refused, the server would not
    /// speak TLS, or the database asked for a password the journal was not handed.
    Connect,
    /// TLS was not agreed: the server's certificate is not one the journal trusts, or the handshake failed.
    Tls,
    /// The call ran past its own limit, its connection with it: the statement may still run, so the connection is
    /// closed and the next call makes another.
    CallLimit,
    /// The database cancelled the statement, at its limit (a person cancelling it reads the same); the connection is
    /// kept.
    StatementLimit,
    /// Another session held a row past the wait the journal allows.
    LockLimit,
    /// The connection broke during the call: whether a write happened is not known.
    Lost,
    /// The database ended the call with an error outside the journal's rules, by its code.
    Database(DatabaseCode),
    /// The database answered with something the journal cannot read: not the journal this code knows.
    Unreadable,
    /// The journal could not make what it needs on this machine, its runtime or its TLS settings.
    Local,
}

/// A database's error code, kept only as SQLSTATE spells it: five digits and capital letters.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct DatabaseCode([u8; 5]);

impl DatabaseCode {
    /// The code `text` spells; none when it is not one.
    pub fn new(text: &str) -> Option<DatabaseCode> {
        let code = <[u8; 5]>::try_from(text.as_bytes()).ok()?;
        code.iter()
            .all(|byte| byte.is_ascii_digit() || byte.is_ascii_uppercase())
            .then_some(DatabaseCode(code))
    }

    pub fn as_str(&self) -> &str {
        // ASCII alone, as `new` checked
        std::str::from_utf8(&self.0).unwrap_or_default()
    }
}

impl fmt::Debug for DatabaseCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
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
    /// The command was accepted before: a reinstall under this generation, any other under this one or an earlier one.
    Done,
    /// A reinstall for a server whose owner approved no return that waits for one: nothing is wiped (migration `0048`).
    Held,
    /// The server's generation moved.
    Stale,
    /// The server is not in the journal.
    Unadopted,
}

/// How an attempt ended, as written back.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Settle {
    /// The provider took it, under the id its receipt carries: the server it ordered, ends or reinstalls.
    Accepted(ProviderRef),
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

/// An intent whose outcome is not known yet: reserved and in flight, or unknown. Its lease's end is on clock `C`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OpenIntent<C> {
    pub id: u64,
    pub intent: Intent,
    /// Its answer was lost or its holder vanished: it may or may not have happened. False while it is in flight.
    pub unknown: bool,
    pub holder: Holder,
    pub claim: u64,
    pub leased_until: At<C>,
}

/// What the journal holds for one allocation, every time in it on clock `C`: the journal's own as `read` answers it,
/// the controller's once moved onto it (`on_clock`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Snapshot<C> {
    pub generation: Generation,
    /// At most one per server (`ops_intents_one_in_flight`).
    pub open: Option<OpenIntent<C>>,
    /// Each command's accepted attempt, of any generation (a reinstall's of the current one alone), or else its last
    /// attempt under the current one; an open one reads as `Unknown`.
    pub last: Vec<Pending<C>>,
    /// What the clock read when the snapshot was taken.
    pub as_of: At<C>,
}

impl Snapshot<OnJournal> {
    /// The same snapshot on the controller's clock, which reads `now` while the journal's read `as_of`. Two machines'
    /// clocks differ and a lease or a wait is judged on the controller's; the offset is measured at the read, so it is
    /// off by no more than the read's own time (Cristian's algorithm without halving the round trip). The one way a
    /// journal's time reaches the controller's clock (W-225): a time field added above is moved here too, or the
    /// snapshot it is in does not compile.
    pub(crate) fn on_clock(self, now: At<OnController>) -> Snapshot<OnController> {
        let from = self.as_of;
        let moved = |at: At<OnJournal>| {
            let on_journal = at.ms();
            At::from_ms(if now.ms() >= from.ms() {
                on_journal.saturating_add(now.ms() - from.ms())
            } else {
                on_journal.saturating_sub(from.ms() - now.ms())
            })
        };
        Snapshot {
            generation: self.generation,
            open: self.open.map(|open| OpenIntent {
                leased_until: moved(open.leased_until),
                id: open.id,
                intent: open.intent,
                unknown: open.unknown,
                holder: open.holder,
                claim: open.claim,
            }),
            last: self
                .last
                .into_iter()
                .map(|pending| Pending {
                    last_at: moved(pending.last_at),
                    kind: pending.kind,
                    generation: pending.generation,
                    attempts: pending.attempts,
                    last: pending.last,
                })
                .collect(),
            as_of: now,
        }
    }
}

/// How writing an allocation's desired state went, the words of `ops_desire` (migration `0036`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DesireWritten {
    Written,
    /// The generation moved since the one the writer saw: it reads again and decides again.
    Stale,
    /// The allocation is not in the journal.
    Unadopted,
}

/// The work list: each allocation in the journal whose desired state the product wrote, with the generation it wrote
/// it under, in the allocations' order (a uuid's, in Postgres). An allocation with none is not listed.
pub trait Desires {
    /// At most `limit` of them, those after `after`, so a long list is read in pages (keyset pagination).
    fn desires(&mut self, after: Option<&AllocationId>, limit: usize) -> Result<Vec<Desired>, JournalFault>;
    /// Writes on the wish `desired` was read from what a person is waited for with, or that none is any more; the
    /// product tells a person of it once (`ops_desire_waits`, migration `0061`). False when that is what stands there,
    /// or when the wish has been written anew under another generation.
    fn waits(&mut self, desired: &Desired, reason: Option<ReviewReason>) -> Result<bool, JournalFault>;
}

/// How moving a server's authority went: the words of its door (`ops_move`, migrations `0039`, `0041`, `0048`, `0050`,
/// `0051` and `0053`), and the machine's refusals.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AuthorityMoved {
    /// The journal kept the move: the authority as it now stands.
    Moved(Authority),
    /// What a host does on its own moves nothing: the authority as it stands.
    Unmoved(Authority),
    /// The authority moved since the revision its caller saw: it reads again and decides again.
    Stale,
    /// The server is not in the journal.
    Unadopted,
    /// A command reserved for the server may still reach its provider, so the journal neither seals the server nor
    /// hands it to its customer, nor leaves it with them while that command is the reinstall that wipes it: the caller
    /// settles the command (a lookup) or sends the drain to a person. The journal counts its own commands and takes no
    /// caller's count.
    Unsettled,
    /// The provider took the reinstall that wipes the server, so its return cannot be called off any more.
    ReinstallSent,
    /// The provider took no reinstall under the server's generation, so no rebuild has begun.
    ReinstallUnsent,
    /// The journal has not seen the host the reinstall installed do what the move says it did: heard, for a rebuild
    /// verified; let in, for a server restored (migration `0050`).
    HostUnseen,
    /// The server's host has not said that the newest release issued under its present generation is healthy, so it is
    /// not restored (migration `0053`).
    Unapplied,
    /// The move stands on a fact the product has not reported at the revision seen (migration `0042`): its intake
    /// frozen, or a drain that left what the move says it left. The caller waits for the product's report; the
    /// journal reads the report, never the event's own count or export.
    Unreported,
    /// The move is not its caller's to make, so its door was not asked: a person's asked by Rust Ops, or one of Rust Ops'
    /// asked by a person (migration `0051`).
    NotItsCallers,
    /// The machine refuses the event where the server stands, so its door was not asked. Never `StaleRevision`, which
    /// is answered `Stale`.
    Refused(Refusal),
}

/// Who holds each server, as the journal keeps it beside its generation (migration `0039`, ADR-197).
pub trait Authorities {
    /// None when the allocation is not in the journal.
    fn authority(&mut self, allocation: &AllocationId) -> Result<Option<Authority>, JournalFault>;
    /// Moves a server by `event`, one of Rust Ops' own, from the revision its caller saw. The machine (`apply`) judges the event against the
    /// authority as the journal holds it, and only a move it allows reaches the door, which moves the server only from
    /// that revision still: a move that lands between the two is answered `Stale`.
    fn move_authority(
        &mut self,
        allocation: &AllocationId,
        seen: u64,
        event: Event,
    ) -> Result<AuthorityMoved, JournalFault>;
}

/// How writing the product's report went, the words of `ops_report` (migration `0042`) and of `ops_review`, a
/// person's (`0045`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReportWritten {
    Written,
    /// The authority moved since the revision its writer saw: it reads again and decides again.
    Stale,
    /// The server is not in the journal.
    Unadopted,
    /// The server's stage awaits no such fact: only a mistaken writer meets it, and Postgres' door raises
    /// `invalid_parameter_value`.
    Refused,
}

/// What the product reported of its part of a server's handover, each fact at the revision its writer saw (migration
/// `0042`, ADR-198). The product writes them; Rust Ops only reads.
pub trait Reports {
    /// The latest fact reported at `revision`; none when the product reported nothing there, or the server is not in
    /// the journal.
    fn reported(&mut self, allocation: &AllocationId, revision: u64) -> Result<Option<Fact>, JournalFault>;
}

/// A server in a handover as the journal holds it: where it stands, and the product's latest report at that revision,
/// none when the product reported nothing there.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Handover {
    pub allocation: AllocationId,
    pub authority: Authority,
    pub reported: Option<Fact>,
}

/// The servers a handover waits on, each with what a step on it reads (ADR-198), so a page of them is one read and not
/// one a server.
pub trait Handovers {
    /// Those standing at one of `stages`, in the allocations' order (a uuid's, in Postgres): at most `limit` of them,
    /// those after `after`, so a long list is read in pages (keyset pagination).
    fn handovers(
        &mut self,
        stages: &[Stage],
        after: Option<&AllocationId>,
        limit: usize,
    ) -> Result<Vec<Handover>, JournalFault>;
}

/// What the journal has seen of the host a server waits for under its present generation, the words of `ops_host_seen`
/// (migration `0050`): only the system the reinstall installed is given the token it is known by, so it alone can say
/// that it booted.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HostSeen {
    /// Its token has not come back, came back too late, or a host let in before it still stands.
    Unseen,
    /// It brought its token while the server was not yet the company's to let it in to.
    Heard,
    /// It speaks for the server under a key of its own.
    LetIn,
}

impl HostSeen {
    /// The host's state the journal names `word`; none for a word that names none.
    #[cfg_attr(
        not(feature = "postgres"),
        expect(dead_code, reason = "the words are the Postgres door's")
    )]
    pub(crate) fn named(word: &str) -> Option<HostSeen> {
        match word {
            "unseen" => Some(HostSeen::Unseen),
            "heard" => Some(HostSeen::Heard),
            "let_in" => Some(HostSeen::LetIn),
            _ => None,
        }
    }
}

/// A server that comes back, as the check of its rebuild reads it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rebuild {
    pub host: HostSeen,
    /// How long the server has stood where it does, on the journal's clock from both ends.
    pub stood_ms: u64,
}

/// The new host of a server its provider reinstalled (migration `0050`, ADR-220). The product's server hears it; Rust
/// Ops only reads.
pub trait Rebuilds {
    /// None when the allocation is not in the journal.
    fn rebuild(&mut self, allocation: &AllocationId) -> Result<Option<Rebuild>, JournalFault>;
}

/// The journal's clock is its own (the database's in Postgres), never the caller's.
pub trait Journal {
    /// None when the allocation is not in the journal. `&mut` like the writes: an adapter may make its connection
    /// again on any call.
    fn read(&mut self, allocation: &AllocationId) -> Result<Option<Snapshot<OnJournal>>, JournalFault>;
    fn reserve(&mut self, intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<Reservation, JournalFault>;
    /// False when nothing was written: the ticket's claim is no longer current, its lease ended, or the outcome is
    /// known. The caller lost the intent and stops.
    fn settle(&mut self, ticket: Ticket, outcome: Settle) -> Result<bool, JournalFault>;
    /// Take over an open intent whose lease ended; it becomes `Unknown`. None while its lease runs.
    fn reclaim(&mut self, intent_id: u64, holder: &Holder, lease_ms: u64) -> Result<Option<Ticket>, JournalFault>;
}

/// What a move asks of an adapter once the machine has judged it: its door, or nothing more.
pub(crate) enum Judged {
    /// The door, with the event's word, to the authority the machine moves the server to from the revision seen.
    Door {
        #[cfg_attr(
            not(feature = "postgres"),
            expect(
                dead_code,
                reason = "the word is the Postgres door's; the memory journal moves in place"
            )
        )]
        event: &'static str,
        next: Authority,
    },
    /// The answer itself: no door is asked.
    Answered(AuthorityMoved),
}

/// Who asks for a move: each makes their own alone (`Event::is_a_persons`, ADR-221).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Mover {
    RustOps,
    Person,
}

/// The machine's judgement of `event`, asked by `mover` from the revision seen, against the authority the journal holds
/// (`current`).
pub(crate) fn judge_move(current: Option<Authority>, seen: u64, event: Event, mover: Mover) -> Judged {
    let Some(current) = current else {
        return Judged::Answered(AuthorityMoved::Unadopted);
    };
    match (apply(&current, seen, event), event.recorded_as()) {
        (Err(Refusal::StaleRevision { .. }), _) => Judged::Answered(AuthorityMoved::Stale),
        (Err(refusal), _) => Judged::Answered(AuthorityMoved::Refused(refusal)),
        (Ok(_), None) => Judged::Answered(AuthorityMoved::Unmoved(current)),
        (Ok(_), Some(_)) if event.is_a_persons(current.stage) != (mover == Mover::Person) => {
            Judged::Answered(AuthorityMoved::NotItsCallers)
        }
        (Ok(next), Some(word)) => Judged::Door { event: word, next },
    }
}

/// Whether `reported`, the product's latest fact at the revision a server moves from, stands behind its move from
/// `from` to `to` (migrations `0042` and `0045`): the freeze on its intake frozen, a seal on a drain that left nothing
/// unknown with the export verified or waived, a review on a drain that left something unknown, and draining again on a
/// person's word at that review. Every other move stands on none.
pub(crate) fn reported_behind(from: Stage, to: Stage, reported: Option<Fact>) -> bool {
    match (from, to) {
        (Stage::HandoverRequested, Stage::Draining) => reported == Some(Fact::IntakeFrozen),
        (Stage::Draining, Stage::Sealed) => matches!(
            reported,
            Some(Fact::Drained {
                unknown_effects: 0,
                export: Export::Verified | Export::Waived
            })
        ),
        (Stage::Draining, Stage::NeedsReview(_)) => matches!(
            reported,
            Some(Fact::Drained {
                unknown_effects: 1..,
                ..
            })
        ),
        (Stage::NeedsReview(Cursor::Draining), Stage::Draining) => reported == Some(Fact::Reviewed),
        _ => true,
    }
}

/// Why the journal holds a server back from `to`, though the machine allows the move: `ops_authority_held` over the
/// server's own `attempts` (migrations `0041` and `0048`) and the `host` it waits for (`0050`). An open command may
/// still reach the provider, so it holds the seal and the customer's own host; a reinstall of this generation, open or
/// taken, holds the way back to the customer, and one the provider took is what a rebuild begins with. A rebuild is
/// verified once its new host was heard, and restored once that host was let in and `runs_its_newest` release (`0053`);
/// a stage gone back to from a review claims none of these. None when nothing holds it.
pub(crate) fn held_back<'a>(
    from: &Authority,
    to: Stage,
    attempts: impl IntoIterator<Item = &'a Attempt>,
    host: HostSeen,
    runs_its_newest: bool,
) -> Option<AuthorityMoved> {
    let (mut any_open, mut reinstall_open, mut reinstalled) = (false, false, false);
    for attempt in attempts {
        let is_open = attempt.state.is_open();
        let its_reinstall =
            attempt.intent.kind == CommandKind::Reinstall && attempt.intent.generation == from.generation;
        any_open |= is_open;
        reinstall_open |= its_reinstall && is_open;
        reinstalled |= its_reinstall && attempt.state == AttemptState::Accepted;
    }
    match to {
        Stage::Sealed | Stage::CustomerSetup if any_open => Some(AuthorityMoved::Unsettled),
        Stage::SelfManaged if reinstall_open => Some(AuthorityMoved::Unsettled),
        Stage::SelfManaged if reinstalled => Some(AuthorityMoved::ReinstallSent),
        Stage::Rebuilding if !reinstalled => Some(AuthorityMoved::ReinstallUnsent),
        Stage::Verifying if from.stage == Stage::Rebuilding && host != HostSeen::Heard => {
            Some(AuthorityMoved::HostUnseen)
        }
        Stage::ReadyPaused if host != HostSeen::LetIn => Some(AuthorityMoved::HostUnseen),
        Stage::ReadyPaused if !runs_its_newest => Some(AuthorityMoved::Unapplied),
        _ => None,
    }
}

/// Whether an accepted attempt of `kind` under `then` stands for a server at `generation`: an order and an end once in
/// the server's life, a reinstall once in a generation of it, since the server may be handed over and come back again.
pub(crate) fn still_stands(kind: CommandKind, then: Generation, generation: Generation) -> bool {
    kind != CommandKind::Reinstall || then == generation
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
        Settle::Accepted(reference) if !PROVIDER_REF_CHARS.contains(&reference.0.chars().count()) => {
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
    pub(crate) leased_until: At<OnJournal>,
    /// When it was settled as accepted or refused; while it is open, when it was reserved.
    pub(crate) dated: At<OnJournal>,
}

/// What `read` answers for an allocation from its attempts: the one in flight, and each command's accepted attempt that
/// still stands or else its last under the current generation.
pub(crate) fn snapshot<'a>(
    generation: Generation,
    as_of: At<OnJournal>,
    attempts: impl IntoIterator<Item = &'a Attempt>,
) -> Snapshot<OnJournal> {
    let attempts: Vec<&Attempt> = attempts.into_iter().collect();
    let open = attempts.iter().find(|a| a.state.is_open()).map(|a| OpenIntent {
        id: a.id,
        intent: a.intent.clone(),
        unknown: a.state == AttemptState::Unknown,
        holder: a.holder.clone(),
        claim: a.claim,
        leased_until: a.leased_until,
    });
    let last = CommandKind::ALL
        .into_iter()
        .filter_map(|kind| last_of(&attempts, generation, kind))
        .collect();
    Snapshot {
        generation,
        open,
        last,
        as_of,
    }
}

fn last_of(attempts: &[&Attempt], current: Generation, kind: CommandKind) -> Option<Pending<OnJournal>> {
    let of_kind = || attempts.iter().filter(move |a| a.intent.kind == kind);
    let accepted =
        |a: &&&Attempt| a.state == AttemptState::Accepted && still_stands(kind, a.intent.generation, current);
    let attempt = of_kind().find(accepted).or_else(|| {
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
        last_at: attempt.dated,
    })
}
