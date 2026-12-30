//! A journal held in memory with the rules of migrations `0033_ops_journal.sql`, `0039_ops_authority.sql`,
//! `0041_ops_authority_settled.sql`, `0042_ops_reports.sql`, `0048_ops_reinstalls.sql`, `0050_ops_rebuilds.sql`,
//! `0051_ops_asks.sql`, `0053_ops_releases.sql` and `0054_ops_releases_refused.sql`, on a clock the caller moves: the
//! dry run's and the simulation's journal, held to the same contracts as Postgres (`tests/contract`, `tests/desires`,
//! `tests/authorities`, `tests/releases`). Its hosts bring no token, so none runs out.

mod releases;

use std::cell::Cell;
use std::collections::HashMap;
use std::rc::Rc;

use crate::authority::{Authority, Event, Fact, Stage};
use crate::clock::{At, OnJournal};
use crate::journal::{
    check_holder, check_lease, check_outcome, check_reservation, held_back, judge_move, reported_behind, snapshot,
    still_stands, Attempt, AttemptState, Authorities, AuthorityMoved, DesireWritten, Desires, Handover, Handovers,
    Holder, HostSeen, Journal, JournalFault, Judged, Mover, Rebuild, Rebuilds, ReportWritten, Reports, Reservation,
    Settle, Snapshot, Ticket,
};
use crate::plan::ReviewReason;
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

/// What the product wants of an allocation, the generation it wrote it under, and what a person is waited for with.
#[derive(Debug)]
struct Wish {
    generation: Generation,
    state: DesiredState,
    waits_for: Option<ReviewReason>,
}

#[derive(Debug)]
pub struct MemoryJournal {
    clock: ManualClock,
    /// Each allocation's generation, where it stands and the revision of both, as `ops_allocations` keeps them.
    authorities: HashMap<AllocationId, Authority>,
    desires: HashMap<AllocationId, Wish>,
    /// What the product reported of each allocation's handover, the latest fact at each revision.
    reports: HashMap<AllocationId, HashMap<u64, Fact>>,
    /// Each allocation's host as it was last seen, and the generation it was seen under.
    hosts: HashMap<AllocationId, (Generation, HostSeen)>,
    /// When each allocation came to where it stands.
    moved_at: HashMap<AllocationId, At<OnJournal>>,
    /// Every number given to each allocation's releases, in their order.
    releases: HashMap<AllocationId, Vec<releases::Given>>,
    attempts: Vec<Attempt>,
    /// The id the last attempt was given: one given back leaves its id unused, as an identity column does.
    last_attempt: u64,
}

impl MemoryJournal {
    pub fn new(clock: ManualClock) -> Self {
        MemoryJournal {
            clock,
            authorities: HashMap::new(),
            desires: HashMap::new(),
            reports: HashMap::new(),
            hosts: HashMap::new(),
            moved_at: HashMap::new(),
            releases: HashMap::new(),
            attempts: Vec::new(),
            last_attempt: 0,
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
        let now = self.now();
        self.moved_at.entry(allocation.clone()).or_insert(now);
        self.authorities
            .entry(allocation.clone())
            .or_insert(Authority {
                stage: Stage::Managed,
                generation: Generation(1),
                revision: 0,
            })
            .generation
    }

    /// `ops_desire`: the state the product wants of an allocation, written only under the generation the writer saw
    /// (compare-and-set), so a desire decided before the authority moved is decided again.
    pub fn desire(&mut self, allocation: &AllocationId, seen: Generation, state: DesiredState) -> DesireWritten {
        match self.generation(allocation) {
            None => DesireWritten::Unadopted,
            Some(current) if current != seen => DesireWritten::Stale,
            Some(_) => {
                let wish = Wish {
                    generation: seen,
                    state,
                    waits_for: None,
                };
                self.desires.insert(allocation.clone(), wish);
                DesireWritten::Written
            }
        }
    }

    /// What a person is waited for with, on the allocation's wish.
    pub fn waits_for(&self, allocation: &AllocationId) -> Option<ReviewReason> {
        self.desires.get(allocation).and_then(|wish| wish.waits_for)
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
        let Some(&Authority { stage, generation, .. }) = self.authorities.get(&intent.allocation) else {
            return Ok(Reservation::Unadopted);
        };
        if generation != intent.generation {
            return Ok(Reservation::Stale);
        }
        if intent.kind == CommandKind::Reinstall && stage != Stage::RestoreApproved {
            return Ok(Reservation::Held);
        }
        if self
            .of_command(intent)
            .any(|a| a.state == AttemptState::Accepted && still_stands(intent.kind, a.intent.generation, generation))
        {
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
        self.last_attempt += 1;
        let id = self.last_attempt;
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
        let unknown_resolved = attempt.state == AttemptState::Unknown && next != Some(AttemptState::Unknown);
        if attempt.claim != ticket.claim || attempt.leased_until <= now || !(from_reserved || unknown_resolved) {
            return Ok(false);
        }
        let Some(next) = next else {
            self.attempts.retain(|a| a.id != ticket.intent_id);
            return Ok(true);
        };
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
        Ok(self.moved_by(Mover::RustOps, allocation, seen, event))
    }
}

impl MemoryJournal {
    /// `ops_ask` and `ops_resume`: a move of the owner's, or an operator's word on a step that failed, from the revision
    /// they were shown. Who they are is the database's to read, so here whoever asks is that person.
    pub fn person_moves(&mut self, allocation: &AllocationId, seen: u64, event: Event) -> AuthorityMoved {
        self.moved_by(Mover::Person, allocation, seen, event)
    }

    /// `ops_move_by`, the one body behind every door that moves a server.
    fn moved_by(&mut self, mover: Mover, allocation: &AllocationId, seen: u64, event: Event) -> AuthorityMoved {
        let Some(current) = self.authorities.get(allocation).copied() else {
            return AuthorityMoved::Unadopted;
        };
        // one caller at a time: nothing moves the server, reports for it or reserves for it between the judgement and
        // its door
        let next = match judge_move(Some(current), seen, event, mover) {
            Judged::Answered(answer) => return answer,
            Judged::Door { next, .. } => next,
        };
        if !reported_behind(current.stage, next.stage, self.reported_at(allocation, seen)) {
            return AuthorityMoved::Unreported;
        }
        let mine = self.attempts.iter().filter(|a| a.intent.allocation == *allocation);
        let runs_its_newest = self.runs_its_newest(allocation, current.generation);
        if let Some(held) = held_back(&current, next.stage, mine, self.host_seen(allocation), runs_its_newest) {
            return held;
        }
        self.stands_at(allocation, next);
        AuthorityMoved::Moved(next)
    }

    /// The server at `next`, from now on. A wish to end it is about its contract, not about who manages it: it moves on
    /// with the generation, as `ops_desires_end_follows` moves it.
    fn stands_at(&mut self, allocation: &AllocationId, next: Authority) {
        let left = self.generation(allocation);
        if let Some(wish) = self.desires.get_mut(allocation) {
            if wish.state == DesiredState::Ended && Some(wish.generation) == left {
                wish.generation = next.generation;
            }
        }
        self.authorities.insert(allocation.clone(), next);
        self.moved_at.insert(allocation.clone(), self.now());
    }

    /// `ops_agent_enroll`, for a host that brings the token opened under the server's present generation: let in where
    /// the server is the company's alone, and heard anywhere else. What the journal has seen of it; none when the
    /// allocation is not in the journal.
    pub fn host_asks(&mut self, allocation: &AllocationId) -> Option<HostSeen> {
        let Authority { stage, generation, .. } = *self.authorities.get(allocation)?;
        let seen = match (stage, self.host_seen(allocation)) {
            (_, HostSeen::LetIn) | (Stage::Managed | Stage::Verifying | Stage::ReadyPaused, _) => HostSeen::LetIn,
            _ => HostSeen::Heard,
        };
        self.hosts.insert(allocation.clone(), (generation, seen));
        Some(seen)
    }

    fn host_seen(&self, allocation: &AllocationId) -> HostSeen {
        match self.hosts.get(allocation) {
            Some(&(generation, seen)) if Some(generation) == self.generation(allocation) => seen,
            _ => HostSeen::Unseen,
        }
    }

    /// `ops_report` and `ops_review`: a fact of the product's part of a handover, written only at the revision its
    /// writer saw and only where the server's stage awaits it, over the fact reported before at that revision.
    pub fn report(&mut self, allocation: &AllocationId, seen: u64, fact: Fact) -> ReportWritten {
        let Some(authority) = self.authorities.get(allocation) else {
            return ReportWritten::Unadopted;
        };
        if authority.revision != seen {
            return ReportWritten::Stale;
        }
        if !fact.is_awaited_at(authority.stage) {
            return ReportWritten::Refused;
        }
        self.reports.entry(allocation.clone()).or_default().insert(seen, fact);
        ReportWritten::Written
    }

    fn reported_at(&self, allocation: &AllocationId, revision: u64) -> Option<Fact> {
        self.reports
            .get(allocation)
            .and_then(|by_revision| by_revision.get(&revision))
            .copied()
    }
}

impl Reports for MemoryJournal {
    fn reported(&mut self, allocation: &AllocationId, revision: u64) -> Result<Option<Fact>, JournalFault> {
        Ok(self.reported_at(allocation, revision))
    }
}

impl Rebuilds for MemoryJournal {
    fn rebuild(&mut self, allocation: &AllocationId) -> Result<Option<Rebuild>, JournalFault> {
        Ok(self.moved_at.get(allocation).map(|since| Rebuild {
            host: self.host_seen(allocation),
            stood_ms: self.now().since(*since),
        }))
    }
}

impl Handovers for MemoryJournal {
    fn handovers(
        &mut self,
        stages: &[Stage],
        after: Option<&AllocationId>,
        limit: usize,
    ) -> Result<Vec<Handover>, JournalFault> {
        let mut listed: Vec<Handover> = self
            .authorities
            .iter()
            .filter(|(allocation, authority)| {
                stages.contains(&authority.stage) && after.is_none_or(|after| *allocation > after)
            })
            .map(|(allocation, authority)| Handover {
                allocation: allocation.clone(),
                authority: *authority,
                reported: self.reported_at(allocation, authority.revision),
            })
            .collect();
        listed.sort_by(|a, b| a.allocation.cmp(&b.allocation));
        listed.truncate(limit);
        Ok(listed)
    }
}

impl Desires for MemoryJournal {
    fn desires(&mut self, after: Option<&AllocationId>, limit: usize) -> Result<Vec<Desired>, JournalFault> {
        let mut listed: Vec<Desired> = self
            .desires
            .iter()
            .filter(|(allocation, _)| after.is_none_or(|after| *allocation > after))
            .map(|(allocation, wish)| Desired {
                allocation: allocation.clone(),
                generation: wish.generation,
                state: wish.state,
            })
            .collect();
        listed.sort_by(|a, b| a.allocation.cmp(&b.allocation));
        listed.truncate(limit);
        Ok(listed)
    }

    fn waits(&mut self, desired: &Desired, reason: Option<ReviewReason>) -> Result<bool, JournalFault> {
        let wish = self
            .desires
            .get_mut(&desired.allocation)
            .filter(|wish| wish.generation == desired.generation && wish.waits_for != reason);
        let Some(wish) = wish else {
            return Ok(false);
        };
        wish.waits_for = reason;
        Ok(true)
    }
}
