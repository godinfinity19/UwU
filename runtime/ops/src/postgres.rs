//! The journal on Postgres (ADR-188): one read and migration `0033`'s five doors, called as Rust Ops' own role,
//! `uwu_ops`, which may do nothing else, the runner's work list, the desired states of migration `0036` (ADR-191),
//! which that role only reads, and who holds each server (migration `0039`, ADR-197): read, and moved through `ops_move`
//! once the machine allows the move, with what the product reported of its part of a handover (migration `0042`,
//! ADR-198), which that role only reads too. A server's reinstall is reserved, and its moves on either side of it held,
//! by migration `0048` (ADR-209), and what was seen of the host it installed is answered by `0050` (ADR-220) in a word.
//! What a server is to run is numbered and kept through the doors of `0053`.
//!
//! How it reaches the database, over TLS with a checked certificate or through a Unix socket, what one call may take and
//! what a fault says are the shared connection's (`uwu-database`, ADR-249): a call is never repeated here, since a
//! write whose answer was lost may have happened, and the caller reads the journal again first.

mod releases;

use std::fmt;

use uwu_database::{
    column, signed, unsigned, Asker, Database, MakeTlsConnect, MakeTlsConnector, NoTls, Row, Socket, ToSql, Type,
    UNREADABLE,
};

use crate::authority::{Authority, Event, Export, Fact, Stage};
use crate::clock::{At, OnJournal};
use crate::journal::{
    check_holder, check_lease, check_outcome, check_reservation, judge_move, snapshot, Attempt, AttemptState,
    Authorities, AuthorityMoved, Desires, Handover, Handovers, Holder, HostSeen, Journal, JournalFault,
    JournalPassword, Judged, Mover, Rebuild, Rebuilds, Reports, Reservation, Settle, Snapshot, Ticket,
};
use crate::plan::ReviewReason;
use crate::state::{AllocationId, CommandKind, Desired, DesiredState, Generation, Intent};

/// One statement, so one snapshot: the allocation's generation with its attempt in flight, each command's accepted
/// attempt and every attempt under the current generation (what `snapshot` needs, and no more). Times are the
/// database's clock in milliseconds: a lease's end rounded up, an attempt's date down.
const READ: &str = "select a.generation,
        i.id, i.generation, i.kind, i.attempt, i.outcome, i.holder, i.claim_version,
        ceil(extract(epoch from i.leased_until) * 1000)::bigint,
        floor(extract(epoch from coalesce(i.settled_at, i.reserved_at)) * 1000)::bigint,
        floor(extract(epoch from now()) * 1000)::bigint
   from public.ops_allocations a
   left join public.ops_intents i
     on i.server_id = a.server_id
    and (i.outcome in ('reserved', 'unknown', 'accepted') or i.generation = a.generation)
  where a.server_id = $1::text::uuid";
const ADOPT: &str = "select public.ops_adopt($1::text::uuid)";
const RESERVE: &str =
    "select verdict, intent_id, claim_version from public.ops_reserve($1::text::uuid, $2, $3, $4, $5, $6)";
const SETTLE: &str = "select public.ops_settle($1, $2, $3, $4)";
/// `ops_settle`'s word for an attempt it gives back, which no row of `ops_intents` holds.
const TURNED_DOWN: &str = "turned_down";
const RECLAIM: &str = "select public.ops_reclaim($1, $2, $3)";

/// Where a server stands, its generation and the revision of both, as one row (0039).
const AUTHORITY: &str = "select a.stage, a.generation, a.revision
   from public.ops_allocations a
  where a.server_id = $1::text::uuid";
const MOVE: &str = "select public.ops_move($1::text::uuid, $2, $3, $4)";

/// What the product reported at one revision of a server's authority: one row at most (0042).
const REPORTED: &str = "select r.fact, r.unknown_effects, r.export
   from public.ops_reports r
  where r.server_id = $1::text::uuid and r.revision = $2";

/// What was seen of the host a server's present generation waits for, and how long the server has stood where it does, in
/// milliseconds of the database's own clock (0050).
const REBUILD: &str = "select public.ops_host_seen(a.server_id),
        greatest(floor(extract(epoch from now() - a.moved_at) * 1000), 0)::bigint
   from public.ops_allocations a
  where a.server_id = $1::text::uuid";

/// One page of the servers standing at the stages named, each with the product's report at its own revision when there
/// is one (0042), in their servers' order after the one named when one is: what a step on each reads, in one statement.
const HANDOVERS: &str =
    "select a.server_id::text, a.stage, a.generation, a.revision, r.fact, r.unknown_effects, r.export
   from public.ops_allocations a
   left join public.ops_reports r
     on r.server_id = a.server_id and r.revision = a.revision
  where a.stage = any($1::text[])
    and ($2::text is null or a.server_id > $2::text::uuid)
  order by a.server_id
  limit $3";

/// One page of the work list: the desired states in their servers' order, after the one named when one is. A server's id
/// is compared as a uuid, whose order is that of the lowercase text Postgres spells it in.
const DESIRES: &str = "select d.server_id::text, d.generation, d.desired
   from public.ops_desires d
  where $1::text is null or d.server_id > $1::text::uuid
  order by d.server_id
  limit $2";
const WAITS: &str = "select public.ops_desire_waits($1::text::uuid, $2, $3)";

/// Rust Ops as the database sees it, and the journal's one rule this code names by itself.
const RUST_OPS: Asker = Asker {
    application: "uwu-ops",
    rules: &[("ops_intents_order_found", "an accepted order carries the provider's id")],
};

/// The journal on Postgres: over TLS with a checked certificate (`MakeTlsConnector`, from `connect_verified`), or
/// through a Unix socket (`NoTls`, from `connect_local`).
pub struct PostgresJournal<T>(Database<T>);

impl PostgresJournal<MakeTlsConnector> {
    /// Connects over TLS with a certificate checked against `root` alone (`Database::connect_verified`), so a
    /// controller that cannot reach its journal stops at its start.
    pub fn connect_verified(
        settings: &str,
        password: Option<JournalPassword>,
        root: &[u8],
    ) -> Result<Self, JournalFault> {
        Database::connect_verified(RUST_OPS, settings, password, root).map(PostgresJournal)
    }
}

impl PostgresJournal<NoTls> {
    /// Connects through a Unix socket, the one way without TLS (`Database::connect_local`).
    pub fn connect_local(settings: &str, password: Option<JournalPassword>) -> Result<Self, JournalFault> {
        Database::connect_local(RUST_OPS, settings, password).map(PostgresJournal)
    }
}

impl<T> fmt::Debug for PostgresJournal<T> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_tuple("PostgresJournal").field(&self.0).finish()
    }
}

impl<T> PostgresJournal<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    /// `ops_adopt`: the server enters the journal at generation 1; its generation as it stands, none when no server has
    /// this id.
    pub fn adopt(&mut self, allocation: &AllocationId) -> Result<Option<Generation>, JournalFault> {
        let rows = self.call(ADOPT, &[(&allocation.0, Type::TEXT)])?;
        generation_in(&rows)
    }

    fn call(&mut self, sql: &str, params: &[(&(dyn ToSql + Sync), Type)]) -> Result<Vec<Row>, JournalFault> {
        self.0.call(sql, params)
    }
}

impl<T> Journal for PostgresJournal<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    fn read(&mut self, allocation: &AllocationId) -> Result<Option<Snapshot<OnJournal>>, JournalFault> {
        let rows = self.call(READ, &[(&allocation.0, Type::TEXT)])?;
        let Some(first) = rows.first() else {
            return Ok(None);
        };
        let generation = Generation(unsigned(column(first, 0)?)?);
        // `now()`, the clock the doors judge leases by
        let as_of = At::from_ms(unsigned(column(first, 10)?)?);
        let attempts = rows
            .iter()
            .filter_map(|row| attempt_in(allocation, row).transpose())
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Some(snapshot(generation, as_of, &attempts)))
    }

    fn reserve(&mut self, intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<Reservation, JournalFault> {
        check_reservation(intent, holder, lease_ms)?;
        let generation = signed(intent.generation.0)?;
        let attempt = i32::try_from(intent.attempt).map_err(|_| JournalFault::Refused("an attempt is 1 to 20"))?;
        let lease = lease_seconds(lease_ms)?;
        let rows = self.call(
            RESERVE,
            &[
                (&intent.allocation.0, Type::TEXT),
                (&generation, Type::INT8),
                (&intent.kind.as_str(), Type::TEXT),
                (&attempt, Type::INT4),
                (&holder.0, Type::TEXT),
                (&lease, Type::INT4),
            ],
        )?;
        let row = rows.first().ok_or(UNREADABLE)?;
        match column::<&str>(row, 0)? {
            "reserved" => Ok(Reservation::Reserved(Ticket {
                intent_id: unsigned(column(row, 1)?)?,
                claim: unsigned(column(row, 2)?)?,
            })),
            "taken" => Ok(Reservation::Taken),
            "busy" => Ok(Reservation::Busy),
            "done" => Ok(Reservation::Done),
            "held" => Ok(Reservation::Held),
            "stale" => Ok(Reservation::Stale),
            "unadopted" => Ok(Reservation::Unadopted),
            _ => Err(UNREADABLE),
        }
    }

    fn settle(&mut self, ticket: Ticket, outcome: Settle) -> Result<bool, JournalFault> {
        check_outcome(&outcome)?;
        let intent_id = signed(ticket.intent_id)?;
        let claim = signed(ticket.claim)?;
        let reference = match &outcome {
            Settle::Accepted(reference) => Some(reference.0.as_str()),
            _ => None,
        };
        let word = outcome.state().map_or(TURNED_DOWN, word_of);
        let rows = self.call(
            SETTLE,
            &[
                (&intent_id, Type::INT8),
                (&claim, Type::INT8),
                (&word, Type::TEXT),
                (&reference, Type::TEXT),
            ],
        )?;
        column(rows.first().ok_or(UNREADABLE)?, 0)
    }

    fn reclaim(&mut self, intent_id: u64, holder: &Holder, lease_ms: u64) -> Result<Option<Ticket>, JournalFault> {
        check_lease(lease_ms)?;
        check_holder(holder)?;
        let id = signed(intent_id)?;
        let lease = lease_seconds(lease_ms)?;
        let rows = self.call(
            RECLAIM,
            &[(&id, Type::INT8), (&holder.0, Type::TEXT), (&lease, Type::INT4)],
        )?;
        let claim: Option<i64> = column(rows.first().ok_or(UNREADABLE)?, 0)?;
        claim
            .map(|claim| {
                Ok(Ticket {
                    intent_id,
                    claim: unsigned(claim)?,
                })
            })
            .transpose()
    }
}

impl<T> Authorities for PostgresJournal<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    fn authority(&mut self, allocation: &AllocationId) -> Result<Option<Authority>, JournalFault> {
        let rows = self.call(AUTHORITY, &[(&allocation.0, Type::TEXT)])?;
        rows.first().map(|row| authority_at(row, 0)).transpose()
    }

    fn move_authority(
        &mut self,
        allocation: &AllocationId,
        seen: u64,
        event: Event,
    ) -> Result<AuthorityMoved, JournalFault> {
        let current = self.authority(allocation)?;
        let (word, next) = match judge_move(current, seen, event, Mover::RustOps) {
            Judged::Answered(answer) => return Ok(answer),
            Judged::Door { event, next } => (event, next),
        };
        // the revision the journal just answered, so it fits the column
        let seen = signed(seen)?;
        let rows = self.call(
            MOVE,
            &[
                (&allocation.0, Type::TEXT),
                (&seen, Type::INT8),
                (&word, Type::TEXT),
                (&next.stage.as_str(), Type::TEXT),
            ],
        )?;
        match column::<&str>(rows.first().ok_or(UNREADABLE)?, 0)? {
            "moved" => Ok(AuthorityMoved::Moved(next)),
            "stale" => Ok(AuthorityMoved::Stale),
            "unadopted" => Ok(AuthorityMoved::Unadopted),
            "unsettled" => Ok(AuthorityMoved::Unsettled),
            "sent" => Ok(AuthorityMoved::ReinstallSent),
            "unsent" => Ok(AuthorityMoved::ReinstallUnsent),
            "unseen" => Ok(AuthorityMoved::HostUnseen),
            "unapplied" => Ok(AuthorityMoved::Unapplied),
            "unreported" => Ok(AuthorityMoved::Unreported),
            _ => Err(UNREADABLE),
        }
    }
}

impl<T> Reports for PostgresJournal<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    fn reported(&mut self, allocation: &AllocationId, revision: u64) -> Result<Option<Fact>, JournalFault> {
        let revision = signed(revision)?;
        let rows = self.call(REPORTED, &[(&allocation.0, Type::TEXT), (&revision, Type::INT8)])?;
        rows.first()
            .map(|row| fact_at(row, 0).and_then(|fact| fact.ok_or(UNREADABLE)))
            .transpose()
    }
}

impl<T> Rebuilds for PostgresJournal<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    fn rebuild(&mut self, allocation: &AllocationId) -> Result<Option<Rebuild>, JournalFault> {
        let rows = self.call(REBUILD, &[(&allocation.0, Type::TEXT)])?;
        rows.first().map(rebuild_in).transpose()
    }
}

impl<T> Handovers for PostgresJournal<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    fn handovers(
        &mut self,
        stages: &[Stage],
        after: Option<&AllocationId>,
        limit: usize,
    ) -> Result<Vec<Handover>, JournalFault> {
        let stages: Vec<&str> = stages.iter().map(|stage| stage.as_str()).collect();
        let after = after.map(|allocation| allocation.0.as_str());
        let limit = signed(u64::try_from(limit).unwrap_or(u64::MAX))?;
        let rows = self.call(
            HANDOVERS,
            &[(&stages, Type::TEXT_ARRAY), (&after, Type::TEXT), (&limit, Type::INT8)],
        )?;
        rows.iter().map(handover_in).collect()
    }
}

impl<T> Desires for PostgresJournal<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    fn desires(&mut self, after: Option<&AllocationId>, limit: usize) -> Result<Vec<Desired>, JournalFault> {
        let after = after.map(|allocation| allocation.0.as_str());
        let limit = signed(u64::try_from(limit).unwrap_or(u64::MAX))?;
        let rows = self.call(DESIRES, &[(&after, Type::TEXT), (&limit, Type::INT8)])?;
        rows.iter().map(desired_in).collect()
    }

    fn waits(&mut self, desired: &Desired, reason: Option<ReviewReason>) -> Result<bool, JournalFault> {
        let seen = signed(desired.generation.0)?;
        let word = reason.map(|reason| match reason.word() {
            (word, Some(kind)) => format!("{word}_{}", kind.as_str()),
            (word, None) => word.to_owned(),
        });
        let rows = self.call(
            WAITS,
            &[
                (&desired.allocation.0, Type::TEXT),
                (&seen, Type::INT8),
                (&word, Type::TEXT),
            ],
        )?;
        column(rows.first().ok_or(UNREADABLE)?, 0)
    }
}

/// The attempt a row carries; none when the allocation has none.
fn attempt_in(allocation: &AllocationId, row: &Row) -> Result<Option<Attempt>, JournalFault> {
    let Some(id) = column::<Option<i64>>(row, 1)? else {
        return Ok(None);
    };
    let attempt = column::<i16>(row, 4)?;
    Ok(Some(Attempt {
        id: unsigned(id)?,
        intent: Intent {
            allocation: allocation.clone(),
            generation: Generation(unsigned(column(row, 2)?)?),
            kind: kind_of(column(row, 3)?)?,
            attempt: u32::try_from(attempt).map_err(|_| UNREADABLE)?,
        },
        state: state_of(column(row, 5)?)?,
        holder: Holder(column(row, 6)?),
        claim: unsigned(column(row, 7)?)?,
        leased_until: At::from_ms(unsigned(column(row, 8)?)?),
        dated: At::from_ms(unsigned(column(row, 9)?)?),
    }))
}

fn generation_in(rows: &[Row]) -> Result<Option<Generation>, JournalFault> {
    let row = rows.first().ok_or(UNREADABLE)?;
    column::<Option<i64>>(row, 0)?
        .map(|generation| unsigned(generation).map(Generation))
        .transpose()
}

/// An authority in three columns from `first`: its stage, its generation and its revision. While the revision is
/// unchanged so are the stage and the generation (0039's trigger), so the authority the machine judged is the one its
/// door moves.
fn authority_at(row: &Row, first: usize) -> Result<Authority, JournalFault> {
    Ok(Authority {
        stage: Stage::named(column(row, first)?).ok_or(UNREADABLE)?,
        generation: Generation(unsigned(column(row, first + 1)?)?),
        revision: unsigned(column(row, first + 2)?)?,
    })
}

/// A report in three columns from `first`, in the one shape `ops_reports_shape` allows a fact: none when the three are
/// null (no report), and any other shape is not the journal this code knows.
fn fact_at(row: &Row, first: usize) -> Result<Option<Fact>, JournalFault> {
    let fact: Option<&str> = column(row, first)?;
    let unknown: Option<i32> = column(row, first + 1)?;
    let export: Option<&str> = column(row, first + 2)?;
    match (fact, unknown, export) {
        (None, None, None) => Ok(None),
        (Some("intake_frozen"), None, None) => Ok(Some(Fact::IntakeFrozen)),
        (Some("drained"), Some(unknown), Some(export)) => Ok(Some(Fact::Drained {
            unknown_effects: u32::try_from(unknown).map_err(|_| UNREADABLE)?,
            export: Export::named(export).ok_or(UNREADABLE)?,
        })),
        (Some("reviewed"), None, None) => Ok(Some(Fact::Reviewed)),
        _ => Err(UNREADABLE),
    }
}

/// A row of `HANDOVERS`: the server, its authority, and its report.
fn handover_in(row: &Row) -> Result<Handover, JournalFault> {
    Ok(Handover {
        allocation: AllocationId(column(row, 0)?),
        authority: authority_at(row, 1)?,
        reported: fact_at(row, 4)?,
    })
}

/// A row of `REBUILD`.
fn rebuild_in(row: &Row) -> Result<Rebuild, JournalFault> {
    Ok(Rebuild {
        host: HostSeen::named(column(row, 0)?).ok_or(UNREADABLE)?,
        stood_ms: unsigned(column(row, 1)?)?,
    })
}

fn desired_in(row: &Row) -> Result<Desired, JournalFault> {
    Ok(Desired {
        allocation: AllocationId(column(row, 0)?),
        generation: Generation(unsigned(column(row, 1)?)?),
        state: desired_state_of(column(row, 2)?)?,
    })
}

/// `ops_desires.desired`'s words.
fn desired_state_of(word: &str) -> Result<DesiredState, JournalFault> {
    match word {
        "running" => Ok(DesiredState::Running),
        "ended" => Ok(DesiredState::Ended),
        _ => Err(UNREADABLE),
    }
}

fn kind_of(word: &str) -> Result<CommandKind, JournalFault> {
    CommandKind::ALL
        .into_iter()
        .find(|kind| kind.as_str() == word)
        .ok_or(UNREADABLE)
}

fn state_of(word: &str) -> Result<AttemptState, JournalFault> {
    [
        AttemptState::Reserved,
        AttemptState::Unknown,
        AttemptState::Accepted,
        AttemptState::Refused,
    ]
    .into_iter()
    .find(|state| word_of(*state) == word)
    .ok_or(UNREADABLE)
}

/// `ops_intents.outcome`'s words.
fn word_of(state: AttemptState) -> &'static str {
    match state {
        AttemptState::Reserved => "reserved",
        AttemptState::Unknown => "unknown",
        AttemptState::Accepted => "accepted",
        AttemptState::Refused => "refused",
    }
}

/// A lease in whole seconds, rounded up: never shorter than asked.
fn lease_seconds(lease_ms: u64) -> Result<i32, JournalFault> {
    i32::try_from(lease_ms.div_ceil(1000)).map_err(|_| JournalFault::Refused("a lease is 1 second to 15 minutes"))
}
