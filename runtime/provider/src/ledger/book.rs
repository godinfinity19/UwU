//! What the ledger's lines come to: the servers that stand, and what was sent in a day.

use std::collections::HashMap;
use std::io;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::limits::Terms;
use crate::wire::{Allocation, Kind, Order};
use crate::Day;

/// A day, in the unit the lines carry.
const DAY_MS: u64 = 86_400_000;
/// What stands where the first line has no line before it.
const NONE_BEFORE: &str = "0000000000000000000000000000000000000000000000000000000000000000";

/// All that the record ever says. From these lines alone it is known what the company pays for.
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
    /// Nothing came of the allocation's order that was never answered.
    Lost { allocation: Allocation },
}

/// One line of the record: its number, its moment, what it says, and the digest of the line before it.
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
    /// The line as it stands in the file, one JSON object to a line.
    pub(super) fn written(&self) -> io::Result<Vec<u8>> {
        let mut bytes = serde_json::to_vec(self)?;
        bytes.push(b'\n');
        Ok(bytes)
    }

    /// The line's fingerprint. The next line carries it, which is how a line that was changed later is noticed.
    pub(super) fn digest(&self) -> String {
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
    /// The command that ordered it, none for a server that was found.
    pub order: Option<Order>,
}

/// A command that left, and what is known of it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Sent {
    /// When it left, in milliseconds since 1970.
    pub at: u64,
    /// The server it was to end or wipe.
    pub server: Option<String>,
    /// The terms it ordered on.
    pub terms: Option<Terms>,
    pub fate: Fate,
}

/// What came of a command that left.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Fate {
    /// Nobody knows yet.
    Open,
    /// The provider did it, to the server of this id.
    Accepted(String),
    Refused,
}

impl Standing {
    /// A server that was just ordered: it counts at once, before the provider said anything.
    fn ordered(at: u64, order: &Order, terms: &Terms) -> Self {
        Standing {
            allocation: order.allocation.clone(),
            server: None,
            terms: terms.clone(),
            as_asked: true,
            ends_on: None,
            since: at,
            order: Some(order.clone()),
        }
    }
}

/// What the lines come to when they are read from the first to the last. It is never kept anywhere: each start counts
/// it anew.
#[derive(Default)]
pub struct Book {
    lines: u64,
    last: Option<String>,
    opened_at: u64,
    last_at: u64,
    sent: HashMap<Order, Sent>,
    servers: Vec<Standing>,
}

impl Book {
    /// How many lines there are.
    pub fn lines(&self) -> u64 {
        self.lines
    }

    /// When the record was begun. A command older than that may have left without standing in it.
    pub fn opened_at(&self) -> u64 {
        self.opened_at
    }

    /// The time it is, which never stands before the last line's: a clock set back would empty the day's count.
    pub fn now(&self, now_ms: u64) -> u64 {
        now_ms.max(self.last_at)
    }

    /// This very command, if it ever left.
    pub fn sent(&self, order: &Order) -> Option<&Sent> {
        self.sent.get(order)
    }

    /// The commands of `kind` that left in the twenty-four hours before `now_ms`, but for those the provider refused: a
    /// day's limit is of what happened or may have.
    pub fn left_in_a_day(&self, kind: Kind, now_ms: u64) -> usize {
        let since = self.now(now_ms).saturating_sub(DAY_MS);
        self.sent
            .iter()
            .filter(|(order, sent)| order.kind == kind && sent.at > since && sent.fate != Fate::Refused)
            .count()
    }

    /// The servers the company pays for on `today`: every order that was neither refused nor lost, until the day it ends
    /// has passed. That the provider shows a server no more takes it off nothing.
    pub fn standing<'a>(&'a self, today: &'a Day) -> impl Iterator<Item = &'a Standing> {
        self.servers
            .iter()
            .filter(move |server| server.ends_on.as_ref().is_none_or(|on| on >= today))
    }

    /// The server of this id, ended or not.
    pub fn server(&self, id: &str) -> Option<&Standing> {
        self.servers
            .iter()
            .find(|standing| standing.server.as_deref() == Some(id))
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

    /// Adds one line to the count.
    pub(super) fn take(&mut self, line: Line) {
        self.lines = line.n;
        self.last = Some(line.digest());
        self.last_at = line.at;
        self.count(line.at, line.entry);
    }

    /// What each kind of line changes: one server more, one server fewer, its last day, or what became of a command.
    fn count(&mut self, at: u64, entry: Entry) {
        match entry {
            Entry::Opened => self.opened_at = at,
            Entry::Found {
                allocation,
                server,
                terms,
                as_asked,
            } => self.found(at, allocation, server, terms, as_asked),
            Entry::Sent { order, server, terms } => {
                if let (Kind::Create, Some(terms)) = (order.kind, &terms) {
                    self.servers.push(Standing::ordered(at, &order, terms));
                }
                let sent = Sent {
                    at,
                    server,
                    terms,
                    fate: Fate::Open,
                };
                self.sent.insert(order, sent);
            }
            Entry::Accepted {
                order,
                server,
                as_asked,
            } => self.accepted(at, &order, server, as_asked),
            Entry::Refused { order, .. } => {
                self.servers.retain(|standing| standing.order.as_ref() != Some(&order));
                self.settle(&order, Fate::Refused);
            }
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
            Entry::Lost { allocation } => {
                self.servers
                    .retain(|standing| standing.allocation != allocation || standing.server.is_some());
            }
        }
    }

    /// Notes what became of a command that left.
    fn settle(&mut self, order: &Order, fate: Fate) {
        if let Some(sent) = self.sent.get_mut(order) {
            sent.fate = fate;
        }
    }

    /// The server of an order that was taken for lost counts again once the provider is seen to have it.
    fn accepted(&mut self, at: u64, order: &Order, server: String, as_asked: bool) {
        self.settle(order, Fate::Accepted(server.clone()));
        let Some(terms) = self.sent.get(order).and_then(|sent| sent.terms.clone()) else {
            return;
        };
        let of_order = |standing: &Standing| standing.order.as_ref() == Some(order);
        let place = self.servers.iter().position(of_order).unwrap_or(self.servers.len());
        if place == self.servers.len() {
            self.servers.push(Standing::ordered(at, order, &terms));
        }
        if let Some(standing) = self.servers.get_mut(place) {
            standing.server = Some(server);
            standing.as_asked = as_asked;
        }
    }

    /// A server seen at the provider is the one already counted by its id, or else what came of the allocation's order
    /// that was never answered, or else one more. It stands, so a last day it had is over or was taken back, and one it
    /// has now follows in a line of its own.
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
            standing.ends_on = None;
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
