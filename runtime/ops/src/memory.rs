//! A journal held in memory with the rules of migration `0033_ops_journal.sql`, on a clock the caller moves: the dry
//! run's and the simulation's journal, and the reference the Postgres adapter is held to (`tests/journal.rs`).

use std::cell::Cell;
use std::collections::HashMap;
use std::rc::Rc;

use crate::journal::{Holder, Journal, JournalFault, OpenIntent, Reservation, Settle, Snapshot, Ticket, LEASE_MS};
use crate::provider::ProviderRef;
use crate::state::{AllocationId, CommandKind, Generation, Intent, Outcome, Pending};

/// A clock moved by hand, shared by everything one dry run or simulation drives.
#[derive(Clone, Debug, Default)]
pub struct ManualClock(Rc<Cell<u64>>);

impl ManualClock {
    pub fn starting_at(ms: u64) -> Self {
        ManualClock(Rc::new(Cell::new(ms)))
    }

    pub fn now_ms(&self) -> u64 {
        self.0.get()
    }

    pub fn advance(&self, ms: u64) {
        self.0.set(self.0.get().saturating_add(ms));
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum State {
    Reserved,
    Unknown,
    Accepted,
    Refused,
}

impl State {
    fn is_open(self) -> bool {
        matches!(self, State::Reserved | State::Unknown)
    }
}

#[derive(Clone, Debug)]
struct Row {
    id: u64,
    intent: Intent,
    state: State,
    provider_ref: Option<ProviderRef>,
    holder: Holder,
    claim: u64,
    leased_until_ms: u64,
    changed_at_ms: u64,
}

#[derive(Debug)]
pub struct MemoryJournal {
    clock: ManualClock,
    generations: HashMap<AllocationId, Generation>,
    rows: Vec<Row>,
}

impl MemoryJournal {
    pub fn new(clock: ManualClock) -> Self {
        MemoryJournal {
            clock,
            generations: HashMap::new(),
            rows: Vec::new(),
        }
    }

    /// `ops_adopt`: the allocation enters at generation 1; its generation as it stands.
    pub fn adopt(&mut self, allocation: &AllocationId) -> Generation {
        *self.generations.entry(allocation.clone()).or_insert(Generation(1))
    }

    /// `ops_advance`: the next generation, only from the one the caller saw.
    pub fn advance(&mut self, allocation: &AllocationId, seen: Generation) -> Option<Generation> {
        let current = self.generations.get_mut(allocation)?;
        if *current != seen {
            return None;
        }
        *current = Generation(current.0 + 1);
        Some(*current)
    }

    fn last_of(&self, allocation: &AllocationId, current: Generation, kind: CommandKind) -> Option<Pending> {
        let of_command = |r: &&Row| r.intent.allocation == *allocation && r.intent.kind == kind;
        let row = self
            .rows
            .iter()
            .filter(of_command)
            .find(|r| r.state == State::Accepted)
            .or_else(|| {
                self.rows
                    .iter()
                    .filter(of_command)
                    .filter(|r| r.intent.generation == current)
                    .max_by_key(|r| r.intent.attempt)
            })?;
        Some(Pending {
            kind,
            generation: row.intent.generation,
            attempts: row.intent.attempt,
            last: match row.state {
                State::Accepted => Outcome::Accepted,
                State::Refused => Outcome::Refused,
                State::Reserved | State::Unknown => Outcome::Unknown,
            },
            last_at_ms: row.changed_at_ms,
        })
    }

    fn row_mut(&mut self, intent_id: u64) -> Option<&mut Row> {
        self.rows.iter_mut().find(|r| r.id == intent_id)
    }
}

impl Journal for MemoryJournal {
    fn read(&self, allocation: &AllocationId) -> Result<Option<Snapshot>, JournalFault> {
        let Some(&generation) = self.generations.get(allocation) else {
            return Ok(None);
        };
        let open = self
            .rows
            .iter()
            .find(|r| r.intent.allocation == *allocation && r.state.is_open())
            .map(|r| OpenIntent {
                id: r.id,
                intent: r.intent.clone(),
                unknown: r.state == State::Unknown,
                holder: r.holder.clone(),
                claim: r.claim,
                leased_until_ms: r.leased_until_ms,
            });
        let last = [CommandKind::Create, CommandKind::Cancel]
            .into_iter()
            .filter_map(|kind| self.last_of(allocation, generation, kind))
            .collect();
        Ok(Some(Snapshot { generation, open, last }))
    }

    fn reserve(&mut self, intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<Reservation, JournalFault> {
        if !LEASE_MS.contains(&lease_ms) {
            return Err(JournalFault::Refused("a lease is 1 second to 15 minutes"));
        }
        let Some(&current) = self.generations.get(&intent.allocation) else {
            return Ok(Reservation::Unadopted);
        };
        if current != intent.generation {
            return Ok(Reservation::Stale);
        }
        let of_command = |r: &&Row| r.intent.allocation == intent.allocation && r.intent.kind == intent.kind;
        if self.rows.iter().filter(of_command).any(|r| r.state == State::Accepted) {
            return Ok(Reservation::Done);
        }
        if self
            .rows
            .iter()
            .filter(of_command)
            .any(|r| r.intent.generation == intent.generation && r.intent.attempt == intent.attempt)
        {
            return Ok(Reservation::Taken);
        }
        if self
            .rows
            .iter()
            .any(|r| r.intent.allocation == intent.allocation && r.state.is_open())
        {
            return Ok(Reservation::Busy);
        }
        let now = self.clock.now_ms();
        let id = self.rows.len() as u64 + 1;
        self.rows.push(Row {
            id,
            intent: intent.clone(),
            state: State::Reserved,
            provider_ref: None,
            holder: holder.clone(),
            claim: 1,
            leased_until_ms: now.saturating_add(lease_ms),
            changed_at_ms: now,
        });
        Ok(Reservation::Reserved(Ticket {
            intent_id: id,
            claim: 1,
        }))
    }

    fn settle(&mut self, ticket: Ticket, outcome: Settle) -> Result<bool, JournalFault> {
        let now = self.clock.now_ms();
        let Some(row) = self.row_mut(ticket.intent_id) else {
            return Ok(false);
        };
        let next = match &outcome {
            Settle::Accepted(_) => State::Accepted,
            Settle::Refused => State::Refused,
            Settle::Unknown => State::Unknown,
        };
        if row.claim != ticket.claim
            || row.leased_until_ms <= now
            || !(row.state == State::Reserved || (row.state == State::Unknown && next != State::Unknown))
        {
            return Ok(false);
        }
        if let Settle::Accepted(reference) = outcome {
            if reference.is_none() && row.intent.kind == CommandKind::Create {
                return Err(JournalFault::Refused("an accepted order carries the provider's id"));
            }
            row.provider_ref = reference.or(row.provider_ref.take());
        }
        row.state = next;
        row.changed_at_ms = now;
        Ok(true)
    }

    fn reclaim(&mut self, intent_id: u64, holder: &Holder, lease_ms: u64) -> Result<Option<Ticket>, JournalFault> {
        if !LEASE_MS.contains(&lease_ms) {
            return Err(JournalFault::Refused("a lease is 1 second to 15 minutes"));
        }
        let now = self.clock.now_ms();
        let Some(row) = self.row_mut(intent_id) else {
            return Ok(None);
        };
        if !row.state.is_open() || row.leased_until_ms > now {
            return Ok(None);
        }
        row.claim += 1;
        row.holder = holder.clone();
        row.state = State::Unknown;
        row.leased_until_ms = now.saturating_add(lease_ms);
        Ok(Some(Ticket {
            intent_id,
            claim: row.claim,
        }))
    }
}
