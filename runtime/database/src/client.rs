//! One connection to the company's database, for a program that takes one step at a time (ADR-188, ADR-249).
//!
//! The door stays synchronous, since its callers take one step at a time: a `Database` owns a runtime for its one
//! connection and blocks on each call, so it answers a caller on an async runtime's thread with a refusal instead.
//!
//! A call is bounded (`CALL_LIMIT`), its statement and its wait for a row lock more tightly (`SESSION_LIMITS`), and it
//! is never repeated here: a fault is the caller's to retry after reading again, since a write whose answer was lost
//! may have happened. A connection the database ended, or one left behind by a call that ran out of time, is made
//! again by the next call. A fault names its cause in a word of ours (`Unanswered`) and the database's code, never in
//! the database's or the network's words, which may name a host or an address.
//!
//! There are two ways in. `connect_verified` reaches the database over TLS only, whatever the settings say of
//! `sslmode`, and checks the server's certificate against the one root it is given and the host the settings name, as
//! libpq's `verify-full` does. `connect_local` reaches it through a Unix socket only, the one way without TLS. Either
//! takes the role's password apart from the settings (`Password`), and refuses settings that carry one: the settings
//! name where and who, and may be written in a unit file, an environment or a log, where a secret must never be.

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

use crate::{DatabaseCode, Fault, Password, Unanswered};

/// The longest one call may take, its connection included when it makes one.
const CALL_LIMIT: Duration = Duration::from_secs(15);

/// Set on every connection. A door runs in milliseconds, and one that waits on a lock another session holds gives up
/// instead of holding the controller. They are session settings, so the connection is direct or session-pooled, never
/// transaction-pooled.
const SESSION_LIMITS: &str = "set statement_timeout = '5s'; set lock_timeout = '2s'";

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
pub const UNREADABLE: Fault = Fault::Unavailable(Unanswered::Unreadable);

/// Who asks: the name its connections carry in `pg_stat_activity`, unless the settings name them, and what a table's own
/// rule refuses, by the rule's name, in words a caller's log can hold.
#[derive(Clone, Copy, Debug)]
pub struct Asker {
    pub application: &'static str,
    pub rules: &'static [(&'static str, &'static str)],
}

/// The database: over TLS with a checked certificate (`MakeTlsConnector`, from `connect_verified`), or
/// through a Unix socket (`NoTls`, from `connect_local`).
pub struct Database<T> {
    runtime: Runtime,
    link: Link<T>,
}

/// What a connection is made from, and the connection while it is open.
struct Link<T> {
    asker: Asker,
    config: Config,
    tls: T,
    session: Option<Session>,
}

/// One connection, and the task that carries its messages.
struct Session {
    client: Client,
    connection: JoinHandle<Result<(), Error>>,
}

impl Database<MakeTlsConnector> {
    /// Connects with libpq's settings, `host=… dbname=… user=uwu_ops`, and the role's password, over TLS whatever the
    /// settings say of `sslmode`: the server's certificate must chain to `root` alone (one PEM certificate; the
    /// system's roots are not consulted) and name the host the settings name. Refused when the settings do not parse,
    /// carry a password or name no host to check (a Unix socket, an address alone), when `root` is not one certificate,
    /// or when the database refuses the password; unavailable when the first connection fails for any other reason, a
    /// certificate refused among them, so a controller that cannot reach its journal stops at its start.
    pub fn connect_verified(
        asker: Asker,
        settings: &str,
        password: Option<Password>,
        root: &[u8],
    ) -> Result<Self, Fault> {
        outside_a_runtime()?;
        let mut config = parsed(settings, password)?;
        if config.get_hosts().is_empty() || !config.get_hosts().iter().all(|host| matches!(host, Host::Tcp(_))) {
            return Err(Fault::Refused(
                "a checked connection names the database's host, the name its certificate must carry",
            ));
        }
        // `prefer`, the default, goes on without TLS when the server declines it
        config.ssl_mode(SslMode::Require);
        let [root] = <[Certificate; 1]>::try_from(Certificate::stack_from_pem(root).unwrap_or_default())
            .map_err(|_| Fault::Refused("the journal trusts one root certificate, in PEM"))?;
        let tls = TlsConnector::builder()
            .disable_built_in_roots(true)
            .add_root_certificate(root)
            // native-tls 0.2's default, named so that a change of default cannot lower it
            .min_protocol_version(Some(Protocol::Tlsv12))
            .build()
            .map_err(|_| Fault::Unavailable(Unanswered::Local))?;
        Self::open(asker, config, MakeTlsConnector::new(tls))
    }
}

impl Database<NoTls> {
    /// Connects through a Unix socket, `host=/var/run/postgresql dbname=… user=uwu_ops`, with the role's password when
    /// the database asks one. Refused when the settings do not parse, carry a password or could reach the database
    /// over a network, or when the database refuses the password; unavailable when the first connection fails.
    pub fn connect_local(asker: Asker, settings: &str, password: Option<Password>) -> Result<Self, Fault> {
        outside_a_runtime()?;
        let config = parsed(settings, password)?;
        if !reaches_only_a_socket(&config) {
            return Err(Fault::Refused(
                "without a checked certificate the journal is reached only through a Unix socket",
            ));
        }
        Self::open(asker, config, NoTls)
    }
}

impl<T> Database<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    /// Makes the first connection, so that a journal exists only once its database answered.
    fn open(asker: Asker, mut config: Config, tls: T) -> Result<Self, Fault> {
        if config.get_application_name().is_none() {
            config.application_name(asker.application);
        }
        let runtime = Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|_| Fault::Unavailable(Unanswered::Local))?;
        let mut database = Database {
            runtime,
            link: Link {
                asker,
                config,
                tls,
                session: None,
            },
        };
        let Database { runtime, link } = &mut database;
        within(runtime, async { link.client().await.map(|_| ()) }).unwrap_or_else(|| link.forget())?;
        Ok(database)
    }

    /// One statement under the call's limit, on the open connection or a new one.
    pub fn call(&mut self, sql: &str, params: &[(&(dyn ToSql + Sync), Type)]) -> Result<Vec<Row>, Fault> {
        outside_a_runtime()?;
        let Database { runtime, link } = self;
        within(runtime, link.query(sql, params)).unwrap_or_else(|| link.forget())
    }
}

/// Runs a call on the database's runtime under the call's limit; none when it ran out of time. The limit's timer is made
/// inside the runtime, whose clock it needs.
fn within<R>(runtime: &Runtime, call: impl Future<Output = Result<R, Fault>>) -> Option<Result<R, Fault>> {
    runtime.block_on(async { timeout(CALL_LIMIT, call).await.ok() })
}

impl<T> Link<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    /// The open connection's client, the connection made when there is none open.
    async fn client(&mut self) -> Result<&Client, Fault> {
        let session = match self.session.take() {
            Some(session) if !session.client.is_closed() => session,
            _ => Session::open(self.asker, &self.config, self.tls.clone()).await?,
        };
        Ok(&self.session.insert(session).client)
    }

    async fn query(&mut self, sql: &str, params: &[(&(dyn ToSql + Sync), Type)]) -> Result<Vec<Row>, Fault> {
        let client = self.client().await?;
        let answer = client.query_typed(sql, params).await;
        answer.map_err(|error| {
            // The client learns its connection is closed only once the connection's task runs again, so a call that
            // failed this way would leave the next one a dead connection.
            if ends_the_session(&error) {
                self.session = None;
            }
            fault(self.asker, &error)
        })
    }

    /// A call that ran out of time may have left its statement running, so its connection is not used again.
    fn forget<R>(&mut self) -> Result<R, Fault> {
        self.session = None;
        Err(Fault::Unavailable(Unanswered::CallLimit))
    }
}

impl Session {
    async fn open<T>(asker: Asker, config: &Config, tls: T) -> Result<Session, Fault>
    where
        T: MakeTlsConnect<Socket>,
        T::Stream: Send + 'static,
    {
        let (client, connection) = config.connect(tls).await.map_err(|error| unconnected(asker, &error))?;
        let session = Session {
            client,
            connection: tokio::spawn(connection),
        };
        // a connection is not ready until its limits are set
        session
            .client
            .batch_execute(SESSION_LIMITS)
            .await
            .map_err(|error| unconnected(asker, &error))?;
        Ok(session)
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.connection.abort();
    }
}

impl<T> fmt::Debug for Database<T> {
    /// The settings hold the role's password, so they are never printed.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Database")
            .field("connected", &self.link.session.is_some())
            .finish_non_exhaustive()
    }
}

/// `block_on` panics on a thread that is running an async runtime; the database answers instead.
fn outside_a_runtime() -> Result<(), Fault> {
    match Handle::try_current() {
        Ok(_) => Err(Fault::Refused(
            "the Postgres journal blocks: call it outside an async runtime",
        )),
        Err(_) => Ok(()),
    }
}

/// libpq's settings as tokio-postgres reads them, which knows `sslmode` disable, prefer and require only, with the
/// password handed over beside them.
fn parsed(settings: &str, password: Option<Password>) -> Result<Config, Fault> {
    let mut config: Config = settings.parse().map_err(|_| {
        Fault::Refused(if settings.contains("sslmode=verify") {
            "write sslmode=require or leave it out: a checked connection verifies the certificate itself"
        } else {
            "the journal's settings do not parse"
        })
    })?;
    if config.get_password().is_some() {
        return Err(Fault::Refused(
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
fn fault(asker: Asker, error: &Error) -> Fault {
    let Some(db) = error.as_db_error() else {
        return Fault::Unavailable(Unanswered::Lost);
    };
    if let Some(&(_, why)) = asker.rules.iter().find(|(rule, _)| db.constraint() == Some(rule)) {
        return Fault::Refused(why);
    }
    if let Some(&(_, why)) = REFUSALS.iter().find(|(code, _)| code == db.code()) {
        return Fault::Refused(why);
    }
    Fault::Unavailable(LIMITS.iter().find(|(code, _)| code == db.code()).map_or_else(
        || DatabaseCode::new(db.code().code()).map_or(Unanswered::Unreadable, Unanswered::Database),
        |&(_, why)| why,
    ))
}

/// Why a connection could not be made: the database's answer by its code when it gave one, the TLS library's refusal,
/// or nothing more than that no connection was made. tokio-postgres keeps the TLS library's error as its source.
fn unconnected(asker: Asker, error: &Error) -> Fault {
    if error.as_db_error().is_some() {
        return fault(asker, error);
    }
    let tls = std::error::Error::source(error).is_some_and(|source| source.is::<native_tls::Error>());
    Fault::Unavailable(if tls { Unanswered::Tls } else { Unanswered::Connect })
}

/// A value read that is not what the journal's own columns hold means the journal is not the one this code knows.
pub fn column<'a, V: FromSql<'a>>(row: &'a Row, index: usize) -> Result<V, Fault> {
    row.try_get(index).map_err(|_| UNREADABLE)
}

/// Postgres holds every number of the journal as a signed 64-bit integer.
pub fn signed(value: u64) -> Result<i64, Fault> {
    i64::try_from(value).map_err(|_| Fault::Refused("the journal's numbers are under 2^63"))
}

pub fn unsigned(value: i64) -> Result<u64, Fault> {
    u64::try_from(value).map_err(|_| UNREADABLE)
}
