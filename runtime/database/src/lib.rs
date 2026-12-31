//! How our programs on the company's host reach its database: one bounded connection each, signed in as a role that may
//! do nothing but call its own doors, over TLS with a checked certificate or through a Unix socket (ADR-188, ADR-249).
//! `Fault` and `Password` are here without the client, for a program's own port over its journal.

#[cfg(feature = "client")]
mod client;
mod fault;
mod password;

#[cfg(feature = "client")]
pub use client::{column, signed, unsigned, Asker, Database, UNREADABLE};
pub use fault::{DatabaseCode, Fault, Unanswered};
pub use password::Password;
#[cfg(feature = "client")]
pub use postgres_native_tls::MakeTlsConnector;
#[cfg(feature = "client")]
pub use tokio_postgres::{
    tls::MakeTlsConnect,
    types::{FromSql, ToSql, Type},
    NoTls, Row, Socket,
};
