//! The journal on Postgres (ADR-188): one read and migration `0033`'s five doors, called as Rust Ops' own role,
//! `uwu_ops`, which may do nothing else, the runner's work list, the desired states of migration `0036` (ADR-191),
//! which that role only reads, and who holds each server (migration `0039`, ADR-197): read, and moved through `ops_move`
//! once the machine allows the move, with what the product reported of its part of a handover (migration `0042`,
//! ADR-198), which that role only reads too. A server's reinstall is reserved, and its moves on either side of it held,
//! by migration `0048` (ADR-209), and what was seen of the host it installed is answered by `0050` (ADR-220) in a word.
//! What a server is to run is numbered and kept through the doors of `0053`.
//!
//! The port stays synchronous, since the controller takes one step at a time: the journal owns a runtime for its one
//! connection and blocks on each call, so it answers a caller on an async runtime's thread with a refusal instead.
//!
//! A call is bounded (`CALL_LIMIT`), its statement and its wait for a row lock more tightly (`SESSION_LIMITS`), and it
//! is never repeated here: a fault is the caller's to retry after reading the journal again, since a write whose
//! answer was lost may have happened. A connection the database ended, or one left behind by a call that ran out of
//! time, is made again by the next call. A fault names its cause in a word of the journal's (`Unanswered`) and the
//! database's code, never in the database's or the network's words, which may name a host or an address.
//!
//! There are two ways in. `connect_verified` reaches the database over TLS only, whatever the settings say of
//! `sslmode`, and checks the server's certificate against the one root it is given and the host the settings name,
//! as libpq's `verify-full` does: Supabase's CA, from its database settings, for production. `connect_local` reaches
//! it through a Unix socket only, the one way without TLS. Either takes the role's password apart from the settings
//! (`JournalPassword`), and refuses settings that carry one: the settings name where and who, and may be written in
//! a unit file, an environment or a log, where a secret must never be.

mod releases;

use std::fmt;
use std::future::Future;
use std::time::Duration;

use native_tls::{Certificate, Protocol, TlsConnector};
use postgres_native_tls::MakeTlsConnector;
use tokio::runtime::{Builder, Handle, Runtime};
use tokio::task::JoinHandle;
use tokio::time::timeout;
use tokio_postgres::config::{Host, SslMode};
use tokio_postgres::error::{Severity, SqlState};
use tokio_postgres::tls::MakeTlsConnect;
use tokio_postgres::types::{FromSql, ToSql, Type};
use tokio_postgres::{Client, Config, Error, NoTls, Row, Socket};

use crate::authority::{Authority, Event, Export, Fact, Stage};
use crate::clock::{At, OnJournal};
use crate::journal::{
    check_holder, check_lease, check_outcome, check_reservation, judge_move, snapshot, Attempt, AttemptState,
    Authorities, AuthorityMoved, DatabaseCode, Desires, Handover, Handovers, Holder, HostSeen, Journal, JournalFault,
    Judged, Mover, Rebuild, Rebuilds, Reports, Reservation, Settle, Snapshot, Ticket, Unanswered,
};
use crate::password::JournalPassword;
use crate::plan::ReviewReason;
use crate::state::{AllocationId, CommandKind, Desired, DesiredState, Generation, Intent};

/// The longest one call may take, its connection included when it makes one.
const CALL_LIMIT: Duration = Duration::from_secs(15);

/// Set on every connection. A door runs in milliseconds, and one that waits on a lock another session holds gives up
/// instead of holding the controller. They are session settings, so the connection is direct or session-pooled, never
/// transaction-pooled.
const SESSION_LIMITS: &str = "set statement_timeout = '5s'; set lock_timeout = '2s'";

/// How the journal's connections are named in `pg_stat_activity`, unless the settings name them.
const APPLICATION: &str = "uwu-ops";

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

/// What the journal's own rules refuse, by the database's code: a caller's bug, never a race. Every other failure is
/// the journal being unavailable: one of the two limits of `SESSION_LIMITS` reached (`LIMITS`), or an error kept by its
/// code.
const REFUSALS: [(SqlState, &str); 6] = [
    (
        SqlState::CHECK_VIOLATION,
        "the journal refused a value outside its rules",
    ),
    (
        SqlState::INVALID_TEXT_REPRESENTATION,
        "an allocation is named by its server's id, a uuid",
    ),
    (SqlState::INVALID_PARAMETER_VALUE, "the journal refused a parameter"),
    (
        SqlState::INSUFFICIENT_PRIVILEGE,
        "the journal's role may not use its doors",
    ),
    // a sign-in tried again with the same password is refused again, and a database counts the tries against the
    // address (Supabase bans it for a while)
    (SqlState::INVALID_PASSWORD, "the database refused the role's password"),
    (
        SqlState::INVALID_AUTHORIZATION_SPECIFICATION,
        "the database refused the role's sign-in",
    ),
];

/// The database's answers when a limit of `SESSION_LIMITS` was reached.
const LIMITS: [(SqlState, Unanswered); 2] = [
    (SqlState::QUERY_CANCELED, Unanswered::StatementLimit),
    (SqlState::LOCK_NOT_AVAILABLE, Unanswered::LockLimit),
];

/// An answer that is not what the journal's own columns and doors give: not the journal this code knows.
const UNREADABLE: JournalFault = JournalFault::Unavailable(Unanswered::Unreadable);

/// The journal on Postgres: over TLS with a checked certificate (`MakeTlsConnector`, from `connect_verified`), or
/// through a Unix socket (`NoTls`, from `connect_local`).
pub struct PostgresJournal<T> {
    runtime: Runtime,
    link: Link<T>,
}

/// What a connection is made from, and the connection while it is open.
struct Link<T> {
    config: Config,
    tls: T,
    session: Option<Session>,
}

/// One connection, and the task that carries its messages.
struct Session {
    client: Client,
    connection: JoinHandle<Result<(), Error>>,
}

impl PostgresJournal<MakeTlsConnector> {
    /// Connects with libpq's settings, `host=… dbname=… user=uwu_ops`, and the role's password, over TLS whatever the
    /// settings say of `sslmode`: the server's certificate must chain to `root` alone (one PEM certificate; the
    /// system's roots are not consulted) and name the host the settings name. Refused when the settings do not parse,
    /// carry a password or name no host to check (a Unix socket, an address alone), when `root` is not one certificate,
    /// or when the database refuses the password; unavailable when the first connection fails for any other reason, a
    /// certificate refused among them, so a controller that cannot reach its journal stops at its start.
    pub fn connect_verified(
        settings: &str,
        password: Option<JournalPassword>,
        root: &[u8],
    ) -> Result<Self, JournalFault> {
        outside_a_runtime()?;
        let mut config = parsed(settings, password)?;
        if config.get_hosts().is_empty() || !config.get_hosts().iter().all(|host| matches!(host, Host::Tcp(_))) {
            return Err(JournalFault::Refused(
                "a checked connection names the database's host, the name its certificate must carry",
            ));
        }
        // `prefer`, the default, goes on without TLS when the server declines it
        config.ssl_mode(SslMode::Require);
        let [root] = <[Certificate; 1]>::try_from(Certificate::stack_from_pem(root).unwrap_or_default())
            .map_err(|_| JournalFault::Refused("the journal trusts one root certificate, in PEM"))?;
        let tls = TlsConnector::builder()
            .disable_built_in_roots(true)
            .add_root_certificate(root)
            // native-tls 0.2's default, named so that a change of default cannot lower it
            .min_protocol_version(Some(Protocol::Tlsv12))
            .build()
            .map_err(|_| JournalFault::Unavailable(Unanswered::Local))?;
        Self::open(config, MakeTlsConnector::new(tls))
    }
}

impl PostgresJournal<NoTls> {
    /// Connects through a Unix socket, `host=/var/run/postgresql dbname=… user=uwu_ops`, with the role's password when
    /// the database asks one. Refused when the settings do not parse, carry a password or could reach the database
    /// over a network, or when the database refuses the password; unavailable when the first connection fails.
    pub fn connect_local(settings: &str, password: Option<JournalPassword>) -> Result<Self, JournalFault> {
        outside_a_runtime()?;
        let config = parsed(settings, password)?;
        if !reaches_only_a_socket(&config) {
            return Err(JournalFault::Refused(
                "without a checked certificate the journal is reached only through a Unix socket",
            ));
        }
        Self::open(config, NoTls)
    }
}

impl<T> PostgresJournal<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    /// Makes the first connection, so that a journal exists only once its database answered.
    fn open(mut config: Config, tls: T) -> Result<Self, JournalFault> {
        if config.get_application_name().is_none() {
            config.application_name(APPLICATION);
        }
        let runtime = Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|_| JournalFault::Unavailable(Unanswered::Local))?;
        let mut journal = PostgresJournal {
            runtime,
            link: Link {
                config,
                tls,
                session: None,
            },
        };
        let PostgresJournal { runtime, link } = &mut journal;
        within(runtime, async { link.client().await.map(|_| ()) }).unwrap_or_else(|| link.forget())?;
        Ok(journal)
    }

    /// `ops_adopt`: the server enters the journal at generation 1; its generation as it stands, none when no server has
    /// this id.
    pub fn adopt(&mut self, allocation: &AllocationId) -> Result<Option<Generation>, JournalFault> {
        let rows = self.call(ADOPT, &[(&allocation.0, Type::TEXT)])?;
        generation_in(&rows)
    }

    /// One statement under the call's limit, on the open connection or a new one.
    fn call(&mut self, sql: &str, params: &[(&(dyn ToSql + Sync), Type)]) -> Result<Vec<Row>, JournalFault> {
        outside_a_runtime()?;
        let PostgresJournal { runtime, link } = self;
        within(runtime, link.query(sql, params)).unwrap_or_else(|| link.forget())
    }
}

/// Runs a call on the journal's runtime under the call's limit; none when it ran out of time. The limit's timer is made
/// inside the runtime, whose clock it needs.
fn within<R>(
    runtime: &Runtime,
    call: impl Future<Output = Result<R, JournalFault>>,
) -> Option<Result<R, JournalFault>> {
    runtime.block_on(async { timeout(CALL_LIMIT, call).await.ok() })
}

impl<T> Link<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    /// The open connection's client, the connection made when there is none open.
    async fn client(&mut self) -> Result<&Client, JournalFault> {
        let session = match self.session.take() {
            Some(session) if !session.client.is_closed() => session,
            _ => Session::open(&self.config, self.tls.clone()).await?,
        };
        Ok(&self.session.insert(session).client)
    }

    async fn query(&mut self, sql: &str, params: &[(&(dyn ToSql + Sync), Type)]) -> Result<Vec<Row>, JournalFault> {
        let client = self.client().await?;
        let answer = client.query_typed(sql, params).await;
        answer.map_err(|error| {
            // The client learns its connection is closed only once the connection's task runs again, so a call that
            // failed this way would leave the next one a dead connection.
            if ends_the_session(&error) {
                self.session = None;
            }
            fault(&error)
        })
    }

    /// A call that ran out of time may have left its statement running, so its connection is not used again.
    fn forget<R>(&mut self) -> Result<R, JournalFault> {
        self.session = None;
        Err(JournalFault::Unavailable(Unanswered::CallLimit))
    }
}

impl Session {
    async fn open<T>(config: &Config, tls: T) -> Result<Session, JournalFault>
    where
        T: MakeTlsConnect<Socket>,
        T::Stream: Send + 'static,
    {
        let (client, connection) = config.connect(tls).await.map_err(|error| unconnected(&error))?;
        let session = Session {
            client,
            connection: tokio::spawn(connection),
        };
        // a connection is not ready until its limits are set
        session
            .client
            .batch_execute(SESSION_LIMITS)
            .await
            .map_err(|error| unconnected(&error))?;
        Ok(session)
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.connection.abort();
    }
}

impl<T> fmt::Debug for PostgresJournal<T> {
    /// The settings hold the role's password, so they are never printed.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PostgresJournal")
            .field("connected", &self.link.session.is_some())
            .finish_non_exhaustive()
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
        let rows = self.call(
            SETTLE,
            &[
                (&intent_id, Type::INT8),
                (&claim, Type::INT8),
                (&word_of(outcome.state()), Type::TEXT),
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

/// `block_on` panics on a thread that is running an async runtime; the journal answers instead.
fn outside_a_runtime() -> Result<(), JournalFault> {
    match Handle::try_current() {
        Ok(_) => Err(JournalFault::Refused(
            "the Postgres journal blocks: call it outside an async runtime",
        )),
        Err(_) => Ok(()),
    }
}

/// libpq's settings as tokio-postgres reads them, which knows `sslmode` disable, prefer and require only, with the
/// password handed over beside them.
fn parsed(settings: &str, password: Option<JournalPassword>) -> Result<Config, JournalFault> {
    let mut config: Config = settings.parse().map_err(|_| {
        JournalFault::Refused(if settings.contains("sslmode=verify") {
            "write sslmode=require or leave it out: a checked connection verifies the certificate itself"
        } else {
            "the journal's settings do not parse"
        })
    })?;
    if config.get_password().is_some() {
        return Err(JournalFault::Refused(
            "the role's password is handed over apart from the settings, never inside them",
        ));
    }
    if let Some(password) = password {
        config.password(password.into_bytes());
    }
    Ok(config)
}

/// True when every way the settings name reaches the database through a Unix socket, the one way without TLS.
fn reaches_only_a_socket(config: &Config) -> bool {
    !config.get_hosts().is_empty() && config.get_hostaddrs().is_empty() && config.get_hosts().iter().all(is_socket)
}

#[cfg(unix)]
fn is_socket(host: &Host) -> bool {
    matches!(host, Host::Unix(_))
}

#[cfg(not(unix))]
fn is_socket(_: &Host) -> bool {
    false
}

/// True when the failure is not the database's answer to the statement, or is one that ended the session (a backend
/// terminated, the server shutting down).
fn ends_the_session(error: &Error) -> bool {
    error
        .as_db_error()
        .is_none_or(|db| matches!(db.parsed_severity(), Some(Severity::Fatal | Severity::Panic)))
}

/// Why a call on an open connection failed: the database's answer by its code, or a connection that broke during it.
fn fault(error: &Error) -> JournalFault {
    let Some(db) = error.as_db_error() else {
        return JournalFault::Unavailable(Unanswered::Lost);
    };
    if db.constraint() == Some("ops_intents_order_found") {
        return JournalFault::Refused("an accepted order carries the provider's id");
    }
    if let Some(&(_, why)) = REFUSALS.iter().find(|(code, _)| code == db.code()) {
        return JournalFault::Refused(why);
    }
    JournalFault::Unavailable(LIMITS.iter().find(|(code, _)| code == db.code()).map_or_else(
        || DatabaseCode::new(db.code().code()).map_or(Unanswered::Unreadable, Unanswered::Database),
        |&(_, why)| why,
    ))
}

/// Why a connection could not be made: the database's answer by its code when it gave one, the TLS library's refusal,
/// or nothing more than that no connection was made. tokio-postgres keeps the TLS library's error as its source.
fn unconnected(error: &Error) -> JournalFault {
    if error.as_db_error().is_some() {
        return fault(error);
    }
    let tls = std::error::Error::source(error).is_some_and(|source| source.is::<native_tls::Error>());
    JournalFault::Unavailable(if tls { Unanswered::Tls } else { Unanswered::Connect })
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

/// A value read that is not what the journal's own columns hold means the journal is not the one this code knows.
fn column<'a, V: FromSql<'a>>(row: &'a Row, index: usize) -> Result<V, JournalFault> {
    row.try_get(index).map_err(|_| UNREADABLE)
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

/// Postgres holds every number of the journal as a signed 64-bit integer.
fn signed(value: u64) -> Result<i64, JournalFault> {
    i64::try_from(value).map_err(|_| JournalFault::Refused("the journal's numbers are under 2^63"))
}

fn unsigned(value: i64) -> Result<u64, JournalFault> {
    u64::try_from(value).map_err(|_| UNREADABLE)
}
