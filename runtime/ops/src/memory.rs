//! A journal held in memory with the rules of migrations `0033_ops_journal.sql` and `0039_ops_authority.sql`, on a
//! clock the caller moves: the dry run's and the simulation's journal, held to the same contracts as Postgres
//! (`tests/contract`, `tests/desires`, `tests/authorities`).

use std::cell::Cell;
use std::collections::HashMap;
use std::rc::Rc;

use crate::authority::{Authority, Event, Stage};
use crate::clock::{At, OnJournal};
use crate::journal::{
    check_holder, check_lease, check_outcome, check_reservation, judge_move, snapshot, Attempt, AttemptState,
    Authorities, AuthorityMoved, DesireWritten, Desires, Holder, Journal, JournalFault, Judged, Reservation, Settle,
    Snapshot, Ticket,
};
use crate::state::{AllocationId, CommandKind, Desired, DesiredState, Generation, Intent};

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

#[derive(Debug)]
pub struct MemoryJournal {
    clock: ManualClock,
    /// Each allocation's generation, where it stands and the revision of both, as `ops_allocations` keeps them.
    authorities: HashMap<AllocationId, Authority>,
    /// Each allocation's desired state and the generation it was written under.
    desires: HashMap<AllocationId, (Generation, DesiredState)>,
    attempts: Vec<Attempt>,
}

impl MemoryJournal {
    pub fn new(clock: ManualClock) -> Self {
        MemoryJournal {
            clock,
            authorities: HashMap::new(),
            desires: HashMap::new(),
            attempts: Vec::new(),
        }
    }

    /// The journal's clock, where this journal reads it.
    fn now(&self) -> At<OnJournal> {
        At::from_ms(self.clock.now_ms())
    }

    /// The allocation's generation as the journal holds it.
    fn generation(&self, allocation: &AllocationId) -> Option<Generation> {
        self.authorities.get(allocation).map(|authority| authority.generation)
    }

    /// `ops_adopt`: the allocation enters managed, at generation 1 and revision 0; its generation as it stands.
    pub fn adopt(&mut self, allocation: &AllocationId) -> Generation {
        self.authorities
            .entry(allocation.clone())
            .or_insert(Authority {
                stage: Stage::Managed,
                generation: Generation(1),
                revision: 0,
            })
            .generation
    }

    /// `ops_advance`: the next generation, only from the one the caller saw, under a new revision (0039).
    pub fn advance(&mut self, allocation: &AllocationId, seen: Generation) -> Option<Generation> {
        let authority = self.authorities.get_mut(allocation)?;
        if authority.generation != seen {
            return None;
        }
        authority.generation = Generation(authority.generation.0 + 1);
        authority.revision += 1;
        Some(authority.generation)
    }

    /// `ops_desire`: the state the product wants of an allocation, written only under the generation the writer saw
    /// (compare-and-set), so a desire decided before the authority moved is decided again.
    pub fn desire(&mut self, allocation: &AllocationId, seen: Generation, state: DesiredState) -> DesireWritten {
        match self.generation(allocation) {
            None => DesireWritten::Unadopted,
            Some(current) if current != seen => DesireWritten::Stale,
            Some(_) => {
                self.desires.insert(allocation.clone(), (seen, state));
                DesireWritten::Written
            }
        }
    }

    fn of_command<'a>(&'a self, intent: &'a Intent) -> impl Iterator<Item = &'a Attempt> {
        self.attempts
            .iter()
            .filter(move |a| a.intent.allocation == intent.allocation && a.intent.kind == intent.kind)
    }

    fn attempt_mut(&mut self, intent_id: u64) -> Option<&mut Attempt> {
        self.attempts.iter_mut().find(|a| a.id == intent_id)
    }
}

impl Journal for MemoryJournal {
    fn read(&mut self, allocation: &AllocationId) -> Result<Option<Snapshot<OnJournal>>, JournalFault> {
        let Some(generation) = self.generation(allocation) else {
            return Ok(None);
        };
        let mine = self.attempts.iter().filter(|a| a.intent.allocation == *allocation);
        Ok(Some(snapshot(generation, self.now(), mine)))
    }

    fn reserve(&mut self, intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<Reservation, JournalFault> {
        check_reservation(intent, holder, lease_ms)?;
        let Some(current) = self.generation(&intent.allocation) else {
            return Ok(Reservation::Unadopted);
        };
        if current != intent.generation {
            return Ok(Reservation::Stale);
        }
        if self.of_command(intent).any(|a| a.state == AttemptState::Accepted) {
            return Ok(Reservation::Done);
        }
        if self
            .of_command(intent)
            .any(|a| a.intent.generation == intent.generation && a.intent.attempt == intent.attempt)
        {
            return Ok(Reservation::Taken);
        }
        if self
            .attempts
            .iter()
            .any(|a| a.intent.allocation == intent.allocation && a.state.is_open())
        {
            return Ok(Reservation::Busy);
        }
        let now = self.now();
        let id = self.attempts.len() as u64 + 1;
        self.attempts.push(Attempt {
            id,
            intent: intent.clone(),
            state: AttemptState::Reserved,
            holder: holder.clone(),
            claim: 1,
            leased_until: now.after(lease_ms),
            dated: now,
        });
        Ok(Reservation::Reserved(Ticket {
            intent_id: id,
            claim: 1,
        }))
    }

    fn settle(&mut self, ticket: Ticket, outcome: Settle) -> Result<bool, JournalFault> {
        check_outcome(&outcome)?;
        let now = self.now();
        let Some(attempt) = self.attempt_mut(ticket.intent_id) else {
            return Ok(false);
        };
        let next = outcome.state();
        let from_reserved = attempt.state == AttemptState::Reserved;
        let unknown_resolved = attempt.state == AttemptState::Unknown && next != AttemptState::Unknown;
        if attempt.claim != ticket.claim || attempt.leased_until <= now || !(from_reserved || unknown_resolved) {
            return Ok(false);
        }
        if outcome == Settle::Accepted(None) && attempt.intent.kind == CommandKind::Create {
            return Err(JournalFault::Refused("an accepted order carries the provider's id"));
        }
        attempt.state = next;
        if !next.is_open() {
            attempt.dated = now;
        }
        Ok(true)
    }

    fn reclaim(&mut self, intent_id: u64, holder: &Holder, lease_ms: u64) -> Result<Option<Ticket>, JournalFault> {
        check_lease(lease_ms)?;
        check_holder(holder)?;
        let now = self.now();
        let Some(attempt) = self.attempt_mut(intent_id) else {
            return Ok(None);
        };
        if !attempt.state.is_open() || attempt.leased_until > now {
            return Ok(None);
        }
        attempt.claim += 1;
        attempt.holder = holder.clone();
        attempt.state = AttemptState::Unknown;
        attempt.leased_until = now.after(lease_ms);
        Ok(Some(Ticket {
            intent_id,
            claim: attempt.claim,
        }))
    }
}

impl Authorities for MemoryJournal {
    fn authority(&mut self, allocation: &AllocationId) -> Result<Option<Authority>, JournalFault> {
        Ok(self.authorities.get(allocation).copied())
    }

    fn move_authority(
        &mut self,
        allocation: &AllocationId,
        seen: u64,
        event: Event,
    ) -> Result<AuthorityMoved, JournalFault> {
        let current = self.authorities.get(allocation).copied();
        Ok(match judge_move(current, seen, event) {
            Judged::Answered(answer) => answer,
            // one caller at a time: nothing moves the server between the judgement and its door
            Judged::Door { next, .. } => {
                self.authorities.insert(allocation.clone(), next);
                AuthorityMoved::Moved(next)
            }
        })
    }
}

impl Desires for MemoryJournal {
    fn desires(&mut self, after: Option<&AllocationId>, limit: usize) -> Result<Vec<Desired>, JournalFault> {
        let mut listed: Vec<Desired> = self
            .desires
            .iter()
            .filter(|(allocation, _)| after.is_none_or(|after| *allocation > after))
            .map(|(allocation, &(generation, state))| Desired {
                allocation: allocation.clone(),
                generation,
                state,
            })
            .collect();
        listed.sort_by(|a, b| a.allocation.cmp(&b.allocation));
        listed.truncate(limit);
        Ok(listed)
    }
}
