//! Why the journal did not answer, or would not.

use std::fmt;

/// The journal could not answer: nothing about what was asked is known to have changed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fault {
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
