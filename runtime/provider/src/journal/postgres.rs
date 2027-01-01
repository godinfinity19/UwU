//! The gateway's side of the database (ADR-249): migration `0061`'s doors and `0050`'s, called as the gateway's own
//! role, `uwu_provider`, which may do nothing else. The connection is the shared one (`uwu-database`): a call is never
//! repeated here, since a write whose answer was lost may have happened.

use std::fmt;
use std::net::IpAddr;

use uwu_database::{
    column, unsigned, Asker, Database, MakeTlsConnect, MakeTlsConnector, NoTls, Password, Row, Socket, ToSql, Type,
    UNREADABLE,
};

use super::{Closed, Dispatch, Fault, HostOpened, HostToken, Journal, On, Receipt, Sending, Settled};
use crate::limits::Terms;
use crate::wire::{Allocation, Kind, Order, Refusal};

/// Asks for a command's receipt, and for what the command is to be sent on.
const DISPATCH: &str = "select verdict, intent_id, provider, product, region, monthly_cents, reference
   from public.ops_dispatch_once($1::text::uuid, $2, $3, $4)";
/// Says what became of a command.
const ANSWER: &str = "select public.ops_dispatch_answer($1, $2, $3, $4::text::date)";
/// Gives back the receipt of a command that did not leave.
const HAND_BACK: &str = "select public.ops_dispatch_back($1)";
/// The day a receipt was given is read in milliseconds of the database's clock, rounded down.
const SENDINGS: &str = "select generation, kind, attempt, outcome = 'reserved', sent, intent_id,
        floor(extract(epoch from dispatched_at) * 1000)::bigint, answer, reference
   from public.ops_dispatches_of($1::text::uuid)
  order by intent_id";
/// Keeps the address a server was given.
const ADDRESS: &str = "select public.ops_server_address($1::text::uuid, $2::text::inet)";
/// Asks for the token that lets a new server in.
const OPEN_HOST: &str = "select verdict, token from public.ops_agent_open($1::text::uuid, $2, $3)";
/// Asks whether a new server has called in.
const HOST_SEEN: &str = "select public.ops_host_seen($1::text::uuid)";

/// How long a new host has to come back with its token: a day, the longest the database gives.
const HOST_OPEN_MINUTES: i32 = 24 * 60;

/// The gateway as the database sees it, and the rule of the database this code names by itself.
const GATEWAY: Asker = Asker {
    application: "uwu-provider",
    rules: &[(
        "ops_dispatches_one_owner",
        "a server of the provider belongs to one allocation",
    )],
};

/// The database over TLS with a checked certificate (`connect_verified`), or through a Unix socket (`connect_local`).
pub struct PostgresJournal<T>(Database<T>);

impl PostgresJournal<MakeTlsConnector> {
    /// For a database on another machine: the connection is encrypted, and the database has to prove who it is.
    pub fn connect_verified(settings: &str, password: Option<Password>, root: &[u8]) -> Result<Self, Fault> {
        Database::connect_verified(GATEWAY, settings, password, root).map(PostgresJournal)
    }
}

impl PostgresJournal<NoTls> {
    /// For a database on this same machine, reached without a network.
    pub fn connect_local(settings: &str, password: Option<Password>) -> Result<Self, Fault> {
        Database::connect_local(GATEWAY, settings, password).map(PostgresJournal)
    }
}

/// What the connection tells of itself. The password is not in it.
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
    /// The one row every door answers with.
    fn row(&mut self, sql: &str, params: &[(&(dyn ToSql + Sync), Type)]) -> Result<Row, Fault> {
        self.0.call(sql, params)?.pop().ok_or(UNREADABLE)
    }
}

/// Each call is one function of the database. A word that is not known here is taken for a failure, never for a yes.
impl<T> Journal for PostgresJournal<T>
where
    T: MakeTlsConnect<Socket> + Clone + Send,
    T::Stream: Send + 'static,
{
    fn dispatch(&mut self, order: &Order) -> Result<Dispatch, Fault> {
        let row = self.row(
            DISPATCH,
            &[
                (&order.allocation.as_str(), Type::TEXT),
                (&order.generation, Type::INT8),
                (&order.kind.word(), Type::TEXT),
                (&order.attempt, Type::INT4),
            ],
        )?;
        let why = match column::<&str>(&row, 0)? {
            "dispatch" => {
                return Ok(Dispatch::Leave {
                    receipt: column(&row, 1)?,
                    provider: column(&row, 2)?,
                    on: on(&row)?,
                })
            }
            "repeat" => return Ok(Dispatch::Repeat),
            "stale" => Refusal::Stale,
            "unreserved" => Refusal::Unreserved,
            "unwanted" => Refusal::Unwanted,
            "held" => Refusal::Held,
            "has-address" => Refusal::HasAddress,
            "unordered" => Refusal::NoServer,
            "ceiling" => Refusal::Ceiling,
            _ => return Err(UNREADABLE),
        };
        Ok(Dispatch::No(why))
    }

    fn settle(&mut self, receipt: i64, settled: &Settled) -> Result<bool, Fault> {
        let (word, server, ends_on) = match settled {
            Settled::Accepted { server, ends_on } => ("accepted", Some(server.as_str()), ends_on.as_ref()),
            Settled::Refused => ("refused", None, None),
        };
        let row = self.row(
            ANSWER,
            &[
                (&receipt, Type::INT8),
                (&word, Type::TEXT),
                (&server, Type::TEXT),
                (&ends_on.map(crate::Day::as_str), Type::TEXT),
            ],
        )?;
        column(&row, 0)
    }

    fn hand_back(&mut self, receipt: i64) -> Result<bool, Fault> {
        column(&self.row(HAND_BACK, &[(&receipt, Type::INT8)])?, 0)
    }

    fn sendings(&mut self, allocation: &Allocation) -> Result<Vec<Sending>, Fault> {
        let rows = self.0.call(SENDINGS, &[(&allocation.as_str(), Type::TEXT)])?;
        rows.iter().map(sending).collect()
    }

    fn address(&mut self, allocation: &Allocation, address: IpAddr) -> Result<(), Fault> {
        let params: [(&(dyn ToSql + Sync), Type); 2] =
            [(&allocation.as_str(), Type::TEXT), (&address.to_string(), Type::TEXT)];
        self.row(ADDRESS, &params).map(drop)
    }

    fn open_host(&mut self, allocation: &Allocation, generation: i64) -> Result<HostOpened, Fault> {
        let row = self.row(
            OPEN_HOST,
            &[
                (&allocation.as_str(), Type::TEXT),
                (&generation, Type::INT8),
                (&HOST_OPEN_MINUTES, Type::INT4),
            ],
        )?;
        match column::<&str>(&row, 0)? {
            "opened" => HostToken::parse(column(&row, 1)?)
                .map(HostOpened::Opened)
                .ok_or(UNREADABLE),
            "stale" => Ok(HostOpened::No(Refusal::Stale)),
            "held" => Ok(HostOpened::No(Refusal::Held)),
            _ => Err(UNREADABLE),
        }
    }

    fn is_host_heard(&mut self, allocation: &Allocation) -> Result<bool, Fault> {
        let row = self.row(HOST_SEEN, &[(&allocation.as_str(), Type::TEXT)])?;
        match column::<&str>(&row, 0)? {
            "heard" | "let_in" => Ok(true),
            "unseen" => Ok(false),
            _ => Err(UNREADABLE),
        }
    }
}

/// What a command that may leave is sent on: a new server's terms, or the server that was ordered.
fn on(row: &Row) -> Result<On, Fault> {
    if let Some(server) = column(row, 6)? {
        return Ok(On::Server(server));
    }
    let cents: i32 = column(row, 5)?;
    Ok(On::Terms(Terms {
        product: column(row, 3)?,
        region: column(row, 4)?,
        monthly_cents: u32::try_from(cents).map_err(|_| UNREADABLE)?,
    }))
}

/// Reads one command of a server from its row, with its receipt if it was given one.
fn sending(row: &Row) -> Result<Sending, Fault> {
    let is_sent: bool = column(row, 4)?;
    Ok(Sending {
        generation: column(row, 0)?,
        kind: Kind::parse(column(row, 1)?).ok_or(UNREADABLE)?,
        attempt: column(row, 2)?,
        is_reserved: column(row, 3)?,
        receipt: is_sent.then(|| receipt(row)).transpose()?,
    })
}

/// A receipt from its row: when it was given, and what it was closed with.
fn receipt(row: &Row) -> Result<Receipt, Fault> {
    let answer = match (column::<Option<&str>>(row, 7)?, column::<Option<String>>(row, 8)?) {
        (None, _) => None,
        (Some("accepted"), Some(server)) => Some(Closed::Accepted(server)),
        (Some("refused"), _) => Some(Closed::Refused),
        _ => return Err(UNREADABLE),
    };
    Ok(Receipt {
        id: column(row, 5)?,
        given_at: unsigned(column(row, 6)?)?,
        answer,
    })
}
