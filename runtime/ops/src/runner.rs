//! The runner (ADR-191): steps every allocation the product wants something of, each when it is due, at a pace the
//! product's hosting door allows. Each step is one `reconcile`; the runner decides only when, so nothing it does can
//! send a command twice. A fault in one allocation's call holds back that allocation alone, with a growing wait; three
//! in a row in one tick mean the journal or the door is down, and the runner pauses. A stop between any two calls is
//! safe: the journal is the authority, and a lease the runner held ends by itself.

use std::collections::{BTreeMap, VecDeque};
use std::ops::ControlFlow;

use crate::clock::{At, OnController};
use crate::fake::SplitMix64;
use crate::journal::{Desires, Journal, Reservation};
use crate::plan::Decision;
use crate::provider::Provider;
use crate::reconcile::{reconcile, Controller, Step, Written};
use crate::state::{AllocationId, Desired, DesiredState};

/// Allocations one read of the work list asks for.
const PAGE: usize = 500;
/// Faults in a row, in one tick, that end it: the journal or the door is down, not one allocation's call.
const FAULTS_IN_A_ROW: u32 = 3;
/// The pace's window.
const MINUTE_MS: u64 = 60_000;
/// The most jitter added to a wait, a tenth of it below this.
const JITTER_MAX_MS: u64 = 30_000;

/// How hard the runner works, beside the planner's own waits (`Policy`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pace {
    /// Steps in any sixty seconds. A step asks the door at most twice, a lookup and a command, so 50 stays under the
    /// door's 120 a minute for one address (`PER_ADDRESS`, `W-232`): a command the door turns away for its limit is
    /// read as refused and spends an attempt.
    pub steps_per_minute: u32,
    /// How soon an allocation that is where it should be, or waits on a person, is looked at again.
    pub recheck_ms: u64,
    /// The longest the runner waits between ticks, so a desired state written meanwhile is read within it.
    pub list_every_ms: u64,
    /// The most allocations one read of the work list keeps; the rest are not stepped, and the tick says so.
    pub max_allocations: usize,
}

/// A pace that would stop the runner without a word: no step, nothing listed, or a tick every few milliseconds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BadPace(pub &'static str);

/// One step the tick took, for the log.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Stepped {
    /// When the step began.
    pub at: At<OnController>,
    pub desired: Desired,
    pub step: Step,
}

/// Why a tick ended with due work left.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stop {
    /// The work list could not be read; nothing was stepped.
    ListUnread,
    /// Faults in a row: the journal or the door is down. The runner pauses for the policy's first wait.
    FaultsInARow,
    /// The minute's steps are spent.
    Paced,
    /// The caller's report asked the tick to stop: what it did not reach is still due.
    Interrupted,
}

/// What one tick did, and when to tick again.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Tick {
    pub steps: Vec<Stepped>,
    /// Allocations the work list held, up to `max_allocations`.
    pub listed: usize,
    /// The work list held more than `max_allocations`: those after them were not read.
    pub cut: bool,
    pub stop: Option<Stop>,
    pub next: At<OnController>,
}

/// When an allocation is stepped next.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Due {
    At(At<OnController>),
    /// Ended and where it should be: not stepped again while its desired state stays the same (ADR-181).
    Retired,
}

#[derive(Clone, Debug)]
struct Entry {
    desired: Desired,
    due: Due,
    /// Faults in a row for this allocation: its wait doubles with each.
    faults: u32,
}

#[derive(Debug)]
pub struct Runner {
    me: Controller,
    pace: Pace,
    rng: SplitMix64,
    entries: BTreeMap<AllocationId, Entry>,
    /// When each step of the last minute started, oldest first.
    recent: VecDeque<At<OnController>>,
    paused_until: Option<At<OnController>>,
}

impl Runner {
    /// A runner for this controller, its jitter drawn from `seed`.
    pub fn new(me: Controller, pace: Pace, seed: u64) -> Result<Runner, BadPace> {
        if pace.steps_per_minute == 0 {
            return Err(BadPace("a runner takes at least one step a minute"));
        }
        if pace.max_allocations == 0 {
            return Err(BadPace("a runner reads at least one allocation"));
        }
        if pace.list_every_ms < 1_000 || pace.recheck_ms < 1_000 {
            return Err(BadPace(
                "a runner waits at least a second between ticks and between looks",
            ));
        }
        Ok(Runner {
            me,
            pace,
            rng: SplitMix64::new(seed),
            entries: BTreeMap::new(),
            recent: VecDeque::new(),
            paused_until: None,
        })
    }

    /// Reads the work list, then steps each allocation that is due, oldest due first, once at most, until none is due,
    /// the minute's steps are spent or faults come in a row. `clock` is read before each step, since a step can take
    /// a minute. `report` hears each step as soon as it is taken, so a runner stopped in the middle of a tick has told
    /// every step it took; a `Break` ends the tick there.
    pub fn tick<S, P>(
        &mut self,
        store: &mut S,
        provider: &mut P,
        mut clock: impl FnMut() -> At<OnController>,
        mut report: impl FnMut(&Stepped) -> ControlFlow<()>,
    ) -> Tick
    where
        S: Journal + Desires,
        P: Provider,
    {
        let now = clock();
        if self.paused_until.is_some_and(|until| now < until) {
            return self.tick_result(Vec::new(), None, now);
        }
        self.paused_until = None;
        let (listed, cut) = match self.read_work(store) {
            Ok(work) => work,
            Err(()) => {
                self.pause(now);
                let mut tick = self.tick_result(Vec::new(), Some(Stop::ListUnread), now);
                tick.listed = 0;
                return tick;
            }
        };
        self.keep(listed, now);
        let (steps, stop) = self.step_due(store, provider, &mut clock, &mut report, now);
        let mut tick = self.tick_result(steps, stop, clock());
        tick.cut = cut;
        tick
    }

    /// The work list, at most `max_allocations` of it, and whether it held more.
    fn read_work<S: Desires>(&self, store: &mut S) -> Result<(Vec<Desired>, bool), ()> {
        let ceiling = self.pace.max_allocations;
        let mut listed: Vec<Desired> = Vec::new();
        let mut after: Option<AllocationId> = None;
        loop {
            let asked = PAGE.min(ceiling.saturating_add(1) - listed.len());
            let page = store.desires(after.as_ref(), asked).map_err(|_| ())?;
            let complete = page.len() < asked;
            let last = page.last().map(|desired| desired.allocation.clone());
            listed.extend(page);
            if complete || listed.len() > ceiling {
                break;
            }
            // a store that does not move past `after` would hand back the same page: what it gave is what there is
            match last {
                Some(last) if after.as_ref().is_none_or(|after| last > *after) => after = Some(last),
                _ => break,
            }
        }
        let cut = listed.len() > ceiling;
        listed.truncate(ceiling);
        Ok((listed, cut))
    }

    /// Keeps the schedule of every allocation still listed with the same desired state; a new one, or one whose state
    /// or generation changed, is due now; one no longer listed is forgotten.
    fn keep(&mut self, listed: Vec<Desired>, now: At<OnController>) {
        let mut kept = BTreeMap::new();
        for desired in listed {
            let entry = match self.entries.remove(&desired.allocation) {
                Some(entry) if entry.desired == desired => entry,
                _ => Entry {
                    desired: desired.clone(),
                    due: Due::At(now),
                    faults: 0,
                },
            };
            kept.insert(desired.allocation, entry);
        }
        self.entries = kept;
    }

    fn step_due<S, P>(
        &mut self,
        store: &mut S,
        provider: &mut P,
        clock: &mut impl FnMut() -> At<OnController>,
        report: &mut impl FnMut(&Stepped) -> ControlFlow<()>,
        started: At<OnController>,
    ) -> (Vec<Stepped>, Option<Stop>)
    where
        S: Journal,
        P: Provider,
    {
        let mut due: Vec<(At<OnController>, AllocationId)> = self
            .entries
            .iter()
            .filter_map(|(allocation, entry)| match entry.due {
                Due::At(at) if at <= started => Some((at, allocation.clone())),
                _ => None,
            })
            .collect();
        due.sort();
        let mut steps = Vec::new();
        let mut faults_in_a_row = 0;
        for (_, allocation) in due {
            let Some(desired) = self.entries.get(&allocation).map(|entry| entry.desired.clone()) else {
                continue;
            };
            let now = clock();
            if !self.has_room(now) {
                return (steps, Some(Stop::Paced));
            }
            self.recent.push_back(now);
            let step = reconcile(&desired, store, provider, &self.me, now);
            let fault = self.schedule(&allocation, &step, clock());
            let stepped = Stepped { at: now, desired, step };
            let told = report(&stepped);
            steps.push(stepped);
            faults_in_a_row = if fault { faults_in_a_row + 1 } else { 0 };
            if faults_in_a_row >= FAULTS_IN_A_ROW {
                self.pause(clock());
                return (steps, Some(Stop::FaultsInARow));
            }
            if told.is_break() {
                return (steps, Some(Stop::Interrupted));
            }
        }
        (steps, None)
    }

    /// Whether a step may start now: fewer than the pace's steps began in the last minute.
    fn has_room(&mut self, now: At<OnController>) -> bool {
        while self
            .recent
            .front()
            .is_some_and(|started| now.since(*started) >= MINUTE_MS)
        {
            self.recent.pop_front();
        }
        self.recent.len() < self.pace.steps_per_minute as usize
    }

    /// When the allocation is stepped next, from what its step found; true when the step was a fault.
    fn schedule(&mut self, allocation: &AllocationId, step: &Step, now: At<OnController>) -> bool {
        let policy = self.me.policy;
        let Some(entry) = self.entries.get(allocation) else {
            return false;
        };
        let ended = entry.desired.state == DesiredState::Ended;
        let faults = entry.faults;
        let (due, fault) = match step {
            Step::JournalDown
            | Step::Sent {
                written: Written::JournalDown,
                ..
            } => (Due::At(self.after_fault(now, now, faults)), true),
            Step::ProviderDown { retry_at } => (Due::At(self.after_fault(now, *retry_at, faults)), true),
            Step::Occupied { until } | Step::Planned(Decision::WaitUntil { at: until }) => {
                (Due::At(self.jittered(*until, until.since(now))), false)
            }
            Step::Planned(Decision::Converged) if ended => (Due::Retired, false),
            Step::Unadopted
            | Step::Planned(Decision::Converged | Decision::NeedsReview(_) | Decision::StaleGeneration { .. })
            | Step::Held {
                reservation: Reservation::Unadopted,
                ..
            } => (
                Due::At(self.jittered(now.after(self.pace.recheck_ms), self.pace.recheck_ms)),
                false,
            ),
            Step::Held {
                reservation: Reservation::Taken | Reservation::Busy,
                ..
            }
            | Step::Sent {
                written: Written::Fenced,
                ..
            } => (
                Due::At(self.jittered(now.after(policy.first_wait_ms), policy.first_wait_ms)),
                false,
            ),
            // what was written changes the plan: plan again at the next tick
            Step::Settled { .. }
            | Step::Sent {
                written: Written::Yes, ..
            }
            | Step::Held { .. }
            | Step::Planned(Decision::Send(_)) => (Due::At(now), false),
        };
        if let Some(entry) = self.entries.get_mut(allocation) {
            entry.due = due;
            entry.faults = if fault { faults.saturating_add(1) } else { 0 };
        }
        fault
    }

    /// After a fault, no sooner than `earliest`, and later with each fault in a row: doubling from the policy's first
    /// wait, never past its longest.
    fn after_fault(&mut self, now: At<OnController>, earliest: At<OnController>, faults: u32) -> At<OnController> {
        let policy = self.me.policy;
        let wait = policy
            .first_wait_ms
            .saturating_mul(1u64 << faults.min(32))
            .min(policy.longest_wait_ms);
        let at = now.after(wait).max(earliest);
        self.jittered(at, at.since(now))
    }

    fn pause(&mut self, now: At<OnController>) {
        let wait = self.me.policy.first_wait_ms;
        self.paused_until = Some(self.jittered(now.after(wait), wait));
    }

    /// `at`, later by up to a tenth of the wait that led to it (at most `JITTER_MAX_MS`), so allocations that waited
    /// together do not come back together. Never earlier: a wait is the planner's, and the runner only adds to it.
    fn jittered(&mut self, at: At<OnController>, wait_ms: u64) -> At<OnController> {
        at.after(self.rng.below((wait_ms / 10).min(JITTER_MAX_MS) + 1))
    }

    /// The tick's answer: the earliest due allocation, within `list_every_ms` so new desires are read, no sooner than
    /// the pace allows a step or a pause ends.
    fn tick_result(&self, steps: Vec<Stepped>, stop: Option<Stop>, now: At<OnController>) -> Tick {
        let earliest = self
            .entries
            .values()
            .filter_map(|entry| match entry.due {
                Due::At(at) => Some(at),
                Due::Retired => None,
            })
            .min();
        let mut next = now.after(self.pace.list_every_ms);
        if let Some(earliest) = earliest {
            next = next.min(earliest);
        }
        if self.recent.len() >= self.pace.steps_per_minute as usize {
            if let Some(oldest) = self.recent.front() {
                next = next.max(oldest.after(MINUTE_MS));
            }
        }
        if let Some(until) = self.paused_until {
            next = next.max(until);
        }
        Tick {
            steps,
            listed: self.entries.len(),
            cut: false,
            stop,
            next,
        }
    }
}
