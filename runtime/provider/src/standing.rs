//! What stands at the provider, held against the gateway's own record: what a new record begins with, and what a daily
//! look finds there that the record does not explain, or that the next order would stop at (ADR-249).

use std::fmt;
use std::path::Path;
use std::time::{Duration, SystemTime};

use crate::ledger::{look, Book, Entry, Standing, Unreadable};
use crate::limits::{Limits, Terms};
use crate::servers::{Named, Provider, Server, Trouble};
use crate::Day;

/// How long after its last day a server may still be shown before a person is told.
const LEAVES_WITHIN: Duration = Duration::from_secs(3 * 86_400);
/// A name no server has: ours begin with the environment's own words and end with an allocation.
const NOBODYS_NAME: &str = "uwu-nobody";

/// A server of ours whose product and region the limits name no price for, so no ceiling can count it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Unpriced(pub String);

/// What a new record begins with: each server under this environment's names that has not ended.
pub fn opening(limits: &Limits, servers: &[Server], today: &Day) -> Result<Vec<Entry>, Unpriced> {
    let mut entries = Vec::new();
    for server in servers {
        let Some(allocation) = limits.named(&server.name) else {
            continue;
        };
        if server.ends_on.as_ref().is_some_and(|on| on < today) {
            continue;
        }
        let terms = priced(limits, server).ok_or_else(|| Unpriced(server.id.clone()))?;
        entries.push(Entry::Found {
            allocation,
            server: server.id.clone(),
            terms,
            as_asked: true,
        });
        entries.extend(server.ends_on.clone().map(|on| Entry::Ends {
            server: server.id.clone(),
            on,
        }));
    }
    Ok(entries)
}

/// What the server costs by the limits. What is paid for beside a server has no price in them.
fn priced(limits: &Limits, server: &Server) -> Option<Terms> {
    let product = server.product.clone()?;
    let terms = Terms {
        monthly_cents: limits.price(&product)?,
        product,
        region: server.region.clone()?,
    };
    (limits.sells(&limits.provider, &terms) && server.is_on(&terms)).then_some(terms)
}

/// One thing at the provider that a person has to look at: the record does not explain it, or the next order would stop
/// at it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Difference {
    /// Neither ordered here nor named as one to leave alone.
    Stranger { server: String, name: String },
    /// Not the product, the region or the bare server the record counts.
    Altered { server: String },
    /// It ends on another day than the record holds.
    Ends {
        server: String,
        recorded: Option<Day>,
        shown: Option<Day>,
    },
    /// Still there though its last day is well past.
    Overdue { server: String, on: Day },
    /// The provider shows it no more, and it was not to end by today.
    Missing { server: String },
    /// The system a new server is installed with is not there to be had, or is there more than once.
    NoSystem,
    /// A name no server has is found all the same, so it cannot be told whether an allocation has a server already.
    WideSearch,
}

/// Each of them as the sentence that is mailed.
impl fmt::Display for Difference {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Difference::Stranger { server, name } => {
                write!(f, "server {server}, named {name:?}, was not ordered by the gateway")
            }
            Difference::Altered { server } => {
                write!(
                    f,
                    "server {server} is not the product, region or bare server that was ordered"
                )
            }
            Difference::Ends {
                server,
                recorded,
                shown,
            } => {
                let said = |day: &Option<Day>| day.as_ref().map_or("no day".to_owned(), |day| day.as_str().to_owned());
                let (shown, recorded) = (said(shown), said(recorded));
                write!(
                    f,
                    "server {server} ends on {shown} at the provider and on {recorded} in the record"
                )
            }
            Difference::Overdue { server, on } => {
                write!(f, "server {server} was to end on {} and still stands", on.as_str())
            }
            Difference::Missing { server } => {
                write!(
                    f,
                    "server {server} is not at the provider, and the record has no end of it by today"
                )
            }
            Difference::NoSystem => {
                write!(
                    f,
                    "the system our servers are installed with is not listed there exactly once"
                )
            }
            Difference::WideSearch => write!(f, "a search for a name no server has does not come back empty"),
        }
    }
}

/// Why a look could not be finished.
#[derive(Debug)]
pub enum Unfinished {
    Provider(Trouble),
    Record(Unreadable),
    /// The clock stands before 1970.
    Clock,
}

/// The provider did not answer, or said no to a reading.
impl From<Trouble> for Unfinished {
    fn from(trouble: Trouble) -> Self {
        Unfinished::Provider(trouble)
    }
}

/// The gateway's record is not there, or is not as it was written.
impl From<Unreadable> for Unfinished {
    fn from(unreadable: Unreadable) -> Self {
        Unfinished::Record(unreadable)
    }
}

/// What one look found, and what stopped it when it did not get to its end.
#[derive(Debug)]
pub struct Look {
    pub found: Vec<Difference>,
    pub stopped: Option<Unfinished>,
}

/// The look as it is mailed, a line for each thing. Only one that got to its end may say that all is well.
impl fmt::Display for Look {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for difference in &self.found {
            writeln!(f, "{difference}")?;
        }
        match self.stopped {
            Some(_) => writeln!(f, "The look was not finished: there may be more than is said here."),
            None if self.found.is_empty() => writeln!(f, "Everything at the provider is as the record holds it."),
            None => Ok(()),
        }
    }
}

/// Holds everything the provider has against the record at `record`, which the gateway may be writing in meanwhile. What
/// was found before a reading failed is kept: a person who is told of the failure is told of that too.
pub fn compare(limits: &Limits, provider: &impl Provider, record: &Path, now: SystemTime) -> Look {
    let mut found = Vec::new();
    let stopped = look_through(limits, provider, record, now, &mut found).err();
    Look { found, stopped }
}

/// The look itself: each difference goes into `found` as it is seen, and the first thing that cannot be read ends it.
fn look_through(
    limits: &Limits,
    provider: &impl Provider,
    record: &Path,
    now: SystemTime,
    found: &mut Vec<Difference>,
) -> Result<(), Unfinished> {
    let day = |at: Option<SystemTime>| at.and_then(Day::at).ok_or(Unfinished::Clock);
    let (today, overdue) = (day(Some(now))?, day(now.checked_sub(LEAVES_WITHIN))?);
    // the list first: a server ordered in between is then in the record, and is asked for by its id
    let servers = provider.servers()?;
    let (book, _) = look(record)?;
    for server in servers.iter().filter(|server| !limits.protects(&server.id)) {
        found.extend(differences(limits, &book, server, &today, &overdue));
    }
    for stood in book.standing(&today) {
        let Some(id) = &stood.server else { continue };
        let is_expected = servers.iter().any(|server| server.id == *id) || stood.ends_on.as_ref() == Some(&today);
        if !is_expected && provider.server(id)?.is_none() {
            found.push(Difference::Missing { server: id.clone() });
        }
    }
    // what would stop the next order, looked for while there is none: the two readings every order begins with
    if !provider.has_system()? {
        found.push(Difference::NoSystem);
    }
    if provider.named(NOBODYS_NAME)? != Named::Nothing {
        found.push(Difference::WideSearch);
    }
    Ok(())
}

/// Compares one server at the provider with what the record counts for it. One that was ordered a moment ago, and
/// whose answer is not written down yet, is left for the next look.
fn differences(limits: &Limits, book: &Book, server: &Server, today: &Day, overdue: &Day) -> Vec<Difference> {
    let id = || server.id.clone();
    let Some(stood) = book.server(&server.id) else {
        // an order on its way has its server before the record has its answer
        let is_awaited =
            |stood: &Standing| stood.server.is_none() && limits.server_name(&stood.allocation) == server.name;
        if book.standing(today).any(is_awaited) {
            return Vec::new();
        }
        let name = server.name.clone();
        return vec![Difference::Stranger { server: id(), name }];
    };
    let mut found = Vec::new();
    if !server.is_on(&stood.terms) {
        found.push(Difference::Altered { server: id() });
    }
    if server.ends_on != stood.ends_on {
        found.push(Difference::Ends {
            server: id(),
            recorded: stood.ends_on.clone(),
            shown: server.ends_on.clone(),
        });
    } else if let Some(on) = stood.ends_on.as_ref().filter(|on| *on < overdue) {
        found.push(Difference::Overdue {
            server: id(),
            on: on.clone(),
        });
    }
    found
}
