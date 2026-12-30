//! What the ledger's lines come to: the servers that stand, and what was sent in a day.

use std::collections::HashSet;
use std::io;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::limits::Terms;
use crate::wire::{Allocation, Kind, Order};
use crate::Day;

const DAY_MS: u64 = 86_400_000;
/// What stands where the first line has no line before it.
const NONE_BEFORE: &str = "0000000000000000000000000000000000000000000000000000000000000000";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "what",
    rename_all = "lowercase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Entry {
    /// The first line of a record, and of no other place.
    Opened,
    /// A server of ours that stands at the provider: when the record was opened, or found under its name later.
    Found {
        allocation: Allocation,
        server: String,
        terms: Terms,
        as_asked: bool,
    },
    /// Written before the command leaves: the server it ends or wipes, or the terms it orders on.
    Sent {
        order: Order,
        server: Option<String>,
        terms: Option<Terms>,
    },
    Accepted {
        order: Order,
        server: String,
        /// Whether the provider's server is the one that was asked for.
        as_asked: bool,
    },
    /// It certainly did not happen.
    Refused { order: Order, why: String },
    /// It may have happened.
    Unanswered { order: Order, why: String },
    /// The provider says the server ends on this day.
    Ends { server: String, on: Day },
    /// The provider has this server of the allocation no more; without a server, nothing came of the order that was
    /// never answered.
    Gone {
        allocation: Allocation,
        server: Option<String>,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Line {
    pub n: u64,
    /// Milliseconds since 1970.
    pub at: u64,
    prev: String,
    pub entry: Entry,
}

impl Line {
    pub(super) fn written(&self) -> io::Result<Vec<u8>> {
        let mut bytes = serde_json::to_vec(self)?;
        bytes.push(b'\n');
        Ok(bytes)
    }

    fn digest(&self) -> String {
        // a line that cannot be written is never kept, so nothing follows this empty digest
        let bytes = self.written().unwrap_or_default();
        Sha256::digest(&bytes)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect()
    }
}

/// A server that stands, or may: an order that was never answered counts as one.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Standing {
    pub allocation: Allocation,
    /// The provider's id for it, none while its order has no answer.
    pub server: Option<String>,
    pub terms: Terms,
    pub as_asked: bool,
    pub ends_on: Option<Day>,
    /// When it was ordered or found, in milliseconds since 1970.
    pub since: u64,
    order: Option<Order>,
}

struct Sending {
    at: u64,
    kind: Kind,
}

#[derive(Default)]
pub struct Book {
    lines: u64,
    last: Option<String>,
    opened_at: u64,
    last_at: u64,
    sendings: Vec<Sending>,
    sent: HashSet<Order>,
    servers: Vec<Standing>,
}

impl Book {
    pub fn lines(&self) -> u64 {
        self.lines
    }

    pub fn opened_at(&self) -> u64 {
        self.opened_at
    }

    /// The time it is, which never stands before the last line's: a clock set back would empty the day's count.
    pub fn now(&self, now_ms: u64) -> u64 {
        now_ms.max(self.last_at)
    }

    /// Whether this very command ever left.
    pub fn sent(&self, order: &Order) -> bool {
        self.sent.contains(order)
    }

    /// The commands of `kind` that left in the twenty-four hours before `now_ms`, whatever they were answered.
    pub fn sent_in_a_day(&self, kind: Kind, now_ms: u64) -> usize {
        let since = self.now(now_ms).saturating_sub(DAY_MS);
        self.sendings
            .iter()
            .filter(|sending| sending.kind == kind && sending.at > since)
            .count()
    }

    /// The servers the company pays for on `today`: every order that was not refused, until the day it ends has passed
    /// or the provider has it no more.
    pub fn standing<'a>(&'a self, today: &'a Day) -> impl Iterator<Item = &'a Standing> {
        self.servers
            .iter()
            .filter(move |server| server.ends_on.as_ref().is_none_or(|on| on >= today))
    }

    /// The line that would say `entry` next.
    pub(super) fn next(&self, now_ms: u64, entry: Entry) -> Line {
        Line {
            n: self.lines + 1,
            at: self.now(now_ms),
            prev: self.last.clone().unwrap_or_else(|| NONE_BEFORE.to_owned()),
            entry,
        }
    }

    /// The line these bytes hold, none unless it is the very line that would have been written next.
    pub(super) fn follows(&self, bytes: &[u8]) -> Option<Line> {
        let line: Line = serde_json::from_slice(bytes).ok()?;
        let opening = matches!(line.entry, Entry::Opened) == (self.lines == 0);
        let next = self.next(line.at, line.entry.clone());
        (opening && line == next && line.written().ok()? == bytes).then_some(line)
    }

    pub(super) fn take(&mut self, line: Line) {
        self.lines = line.n;
        self.last = Some(line.digest());
        self.last_at = line.at;
        self.count(line.at, line.entry);
    }

    fn count(&mut self, at: u64, entry: Entry) {
        match entry {
            Entry::Opened => self.opened_at = at,
            Entry::Found {
                allocation,
                server,
                terms,
                as_asked,
            } => self.found(at, allocation, server, terms, as_asked),
            Entry::Sent { order, terms, .. } => {
                self.sendings.push(Sending { at, kind: order.kind });
                self.sent.insert(order.clone());
                if let (Kind::Create, Some(terms)) = (order.kind, terms) {
                    self.servers.push(Standing {
                        allocation: order.allocation.clone(),
                        server: None,
                        terms,
                        as_asked: true,
                        ends_on: None,
                        since: at,
                        order: Some(order),
                    });
                }
            }
            Entry::Accepted {
                order,
                server,
                as_asked,
            } => {
                if let Some(standing) = self
                    .servers
                    .iter_mut()
                    .find(|standing| standing.order.as_ref() == Some(&order))
                {
                    standing.server = Some(server);
                    standing.as_asked = as_asked;
                }
            }
            Entry::Refused { order, .. } => self.servers.retain(|standing| standing.order.as_ref() != Some(&order)),
            Entry::Unanswered { .. } => {}
            Entry::Ends { server, on } => {
                for standing in self
                    .servers
                    .iter_mut()
                    .filter(|standing| standing.server.as_ref() == Some(&server))
                {
                    standing.ends_on = Some(on.clone());
                }
            }
            Entry::Gone { allocation, server } => {
                self.servers
                    .retain(|standing| standing.allocation != allocation || standing.server != server);
            }
        }
    }

    /// A server seen at the provider is the one already counted by its id, or else what came of the allocation's order
    /// that was never answered, or else one more.
    fn found(&mut self, at: u64, allocation: Allocation, server: String, terms: Terms, as_asked: bool) {
        let of_allocation = |standing: &&mut Standing| standing.allocation == allocation;
        let known = Some(server);
        let mut counted = self.servers.iter_mut().filter(of_allocation).collect::<Vec<_>>();
        let place = counted
            .iter()
            .position(|standing| standing.server == known)
            .or_else(|| counted.iter().position(|standing| standing.server.is_none()));
        if let Some(standing) = place.map(|place| counted.swap_remove(place)) {
            standing.server = known;
            standing.as_asked = as_asked;
            return;
        }
        self.servers.push(Standing {
            allocation,
            server: known,
            terms,
            as_asked,
            ends_on: None,
            since: at,
            order: None,
        });
    }
}
