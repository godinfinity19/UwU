//! Deterministic simulation testing (as FoundationDB and TigerBeetle test, with std alone): three controllers on four
//! servers, a provider that loses answers before and after acting, refuses, cannot be reached, stalls past a lease,
//! shows an order late and holds the account, controllers that die between sending and writing, rivals that take a
//! whole step between a controller's read and its write, desired states that end and generations that move, and
//! controllers whose clocks run seconds to hours ahead of or behind the journal's, all drawn from one seed and then a
//! calm stretch. A failing seed replays exactly.
//!
//! Safety, after every step: no allocation ever has a second server ordered. Liveness, after the calm: every
//! allocation is where it should be (a running one on its one server, an ended one with nothing at the provider that
//! runs on without an end), or waits on a person for a reason the controller names.
//!
//! A rival lands only between two journal calls; what interleaves inside one call is the journal's to refuse, and it
//! is raced on a real Postgres (`scripts/sql-race/ops-journal.sh`). An authority moves as the diagram moves it: a
//! handover asked for and cancelled, which retires the generation (`retire`, W-256).

mod persons;
mod retire;

use std::cell::RefCell;
use std::rc::Rc;

use retire::retire;
use uwu_ops::{
    reconcile, AllocationId, Answer, At, Controller, Decision, Desired, DesiredState, FakeProvider, Faults, Generation,
    Holder, Intent, Journal, JournalFault, Lookup, ManualClock, MemoryJournal, OnController, OnJournal, Policy,
    Provider, Reservation, Settle, Snapshot, SplitMix64, Step, Ticket, Unanswered, Unreachable, Written,
};

const SEEDS: u64 = 400;
const CHAOS_STEPS: usize = 300;
const CALM_ROUNDS: usize = 120;
const ALLOCATIONS: usize = 4;
const CONTROLLERS: usize = 3;
const LEASE_MS: u64 = 120_000;
const SETTLE_MS: u64 = 180_000;
/// A cancelled server runs on to the end of its paid month, as Contabo's does: far past the calm (`W-231`).
const RUNS_ON_MS: u64 = 30 * 24 * 3_600_000;
const POLICY: Policy = Policy {
    max_attempts: 3,
    max_orders: 2,
    first_wait_ms: 60_000,
    longest_wait_ms: 3_600_000,
    shows_within_ms: 3_600_000,
};
const CHAOS: Faults = Faults {
    lost_before: 40,
    silent: 100,
    lost_after: 40,
    turned_down: 80,
    refused: 80,
    unreachable: 50,
    slow: 20,
    slow_ms: LEASE_MS + 80_000,
    late: 150,
    late_ms: 600_000,
};
/// A controller dies after it sent and before its write arrives, in a thousand writes.
const DEATHS: u32 = 30;
/// A rival steps in before a write, in a thousand writes; one in four of them moves the authority instead.
const RACES: u32 = 150;
/// How far a controller's clock may be from the journal's: none, a little, a quarter hour, longer than the calm.
const SKEWS_MS: [i64; 7] = [0, 2_000, -2_000, 900_000, -900_000, 10_800_000, -10_800_000];

type Shared<T> = Rc<RefCell<T>>;

/// The provider as one controller's connection reaches it.
struct Wire(Shared<FakeProvider>);

impl Provider for Wire {
    fn lookup(&mut self, allocation: &AllocationId) -> Result<Lookup, Unreachable> {
        self.0.borrow_mut().lookup(allocation)
    }

    fn send(&mut self, intent: &Intent) -> Answer {
        self.0.borrow_mut().send(intent)
    }

    fn outcome(&mut self, reinstall: &Intent) -> Result<Answer, Unreachable> {
        self.0.borrow_mut().outcome(reinstall)
    }
}

/// What may land between a controller's read and one of its writes, once a step.
struct Rival {
    controller: Controller,
    desired: Desired,
    provider: Shared<FakeProvider>,
    clock: ManualClock,
    skew_ms: i64,
}

/// The journal as one controller's connection sees it: its last write may never arrive, and a rival may get in first.
struct Link {
    journal: Shared<MemoryJournal>,
    rng: Shared<SplitMix64>,
    deaths: u32,
    races: u32,
    rival: Option<Rival>,
    log: Vec<String>,
}

impl Link {
    fn let_a_rival_in(&mut self) {
        if !self.rng.borrow_mut().chance(self.races) {
            return;
        }
        let Some(rival) = self.rival.take() else {
            return;
        };
        let allocation = &rival.desired.allocation;
        if self.rng.borrow_mut().chance(250) {
            let moved = retire(&mut *self.journal.borrow_mut(), allocation).generation;
            self.log.push(format!("  raced: authority moved to {moved:?}"));
            return;
        }
        let mut journal = Link {
            journal: Rc::clone(&self.journal),
            rng: Rc::clone(&self.rng),
            deaths: 0,
            races: 0,
            rival: None,
            log: Vec::new(),
        };
        let mut provider = Wire(Rc::clone(&rival.provider));
        let now = own_time(&rival.clock, rival.skew_ms);
        let step = reconcile(&rival.desired, &mut journal, &mut provider, &rival.controller, now);
        self.log
            .push(format!("  raced by {}: {step:?}", rival.controller.holder.0));
    }
}

impl Journal for Link {
    fn read(&mut self, allocation: &AllocationId) -> Result<Option<Snapshot<OnJournal>>, JournalFault> {
        self.journal.borrow_mut().read(allocation)
    }

    fn reserve(&mut self, intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<Reservation, JournalFault> {
        self.let_a_rival_in();
        self.journal.borrow_mut().reserve(intent, holder, lease_ms)
    }

    fn settle(&mut self, ticket: Ticket, outcome: Settle) -> Result<bool, JournalFault> {
        self.let_a_rival_in();
        if self.rng.borrow_mut().chance(self.deaths) {
            return Err(JournalFault::Unavailable(Unanswered::Lost));
        }
        self.journal.borrow_mut().settle(ticket, outcome)
    }

    fn reclaim(&mut self, intent_id: u64, holder: &Holder, lease_ms: u64) -> Result<Option<Ticket>, JournalFault> {
        self.let_a_rival_in();
        self.journal.borrow_mut().reclaim(intent_id, holder, lease_ms)
    }
}

#[derive(Debug, Default)]
struct Seen {
    lost: u32,
    turned_down: u32,
    fenced: u32,
    settled: u32,
    deaths: u32,
    stale: u32,
    occupied: u32,
    held: u32,
    races: u32,
    converged: u32,
    reviews: u32,
}

struct World {
    clock: ManualClock,
    journal: Shared<MemoryJournal>,
    provider: Shared<FakeProvider>,
    /// Draws the journal's faults and rivals, apart from `rng`, so one seed drives both the same way every run.
    wire_rng: Shared<SplitMix64>,
    deaths: u32,
    races: u32,
    rng: SplitMix64,
    controllers: Vec<Controller>,
    /// Each controller's clock less the journal's; a controller that dies comes back on the same machine.
    skews_ms: Vec<i64>,
    lives: u32,
    desired: Vec<Desired>,
    /// Ended and converged: a runner stops stepping it, so nothing may still be coming for it.
    retired: Vec<bool>,
    trace: Vec<String>,
}

fn allocation(index: usize) -> AllocationId {
    AllocationId(format!("server-{index}"))
}

/// What a controller's own clock reads, `skew_ms` off the journal's.
fn own_time(clock: &ManualClock, skew_ms: i64) -> At<OnController> {
    At::from_ms(clock.now_ms().saturating_add_signed(skew_ms))
}

fn controller(name: String) -> Controller {
    Controller {
        holder: Holder(name),
        policy: POLICY,
        lease_ms: LEASE_MS,
    }
}

impl World {
    fn new(seed: u64) -> Self {
        let clock = ManualClock::starting_at(1_797_750_000_000);
        // drawn apart from `rng` and `wire_rng`, so the faults each seed met before clocks differed stay the same
        let mut clocks = SplitMix64::new(seed ^ 0xC10C);
        let skews_ms = (0..CONTROLLERS)
            .map(|_| SKEWS_MS[clocks.below(SKEWS_MS.len() as u64) as usize])
            .collect();
        let mut journal = MemoryJournal::new(clock.clone());
        let desired = (0..ALLOCATIONS)
            .map(|i| Desired {
                allocation: allocation(i),
                generation: journal.adopt(&allocation(i)),
                state: DesiredState::Running,
            })
            .collect();
        World {
            provider: Rc::new(RefCell::new(
                FakeProvider::new(clock.clone(), seed ^ 0xA5A5, CHAOS, SETTLE_MS).running_on_for(RUNS_ON_MS),
            )),
            journal: Rc::new(RefCell::new(journal)),
            wire_rng: Rc::new(RefCell::new(SplitMix64::new(seed ^ 0x5A5A))),
            deaths: DEATHS,
            races: RACES,
            clock,
            rng: SplitMix64::new(seed),
            controllers: (0..CONTROLLERS).map(|i| controller(format!("ops-{i}"))).collect(),
            skews_ms,
            lives: 0,
            desired,
            retired: vec![false; ALLOCATIONS],
            trace: Vec::new(),
        }
    }

    fn calm_down(&mut self) {
        let mut provider = self.provider.borrow_mut();
        provider.set_faults(Faults::default());
        provider.hold_account(false);
        self.deaths = 0;
        self.races = 0;
    }

    /// The world outside the controllers: a contract ends, an authority moves, the account is held or freed.
    fn disturb(&mut self) {
        let a = self.rng.below(ALLOCATIONS as u64) as usize;
        if self.rng.chance(4) {
            self.desired[a].state = DesiredState::Ended;
        }
        if self.rng.chance(3) {
            let next = retire(&mut *self.journal.borrow_mut(), &allocation(a)).generation;
            // half the time the desired state is rewritten at once; otherwise a stale writer catches up later
            if self.rng.chance(500) {
                self.desired[a].generation = next;
            }
        }
        if self.rng.chance(5) {
            let held = self.rng.chance(500);
            self.provider.borrow_mut().hold_account(held);
        }
    }

    fn step(&mut self, c: usize, a: usize, seen: &mut Seen) -> Step {
        let now = self.clock.now_ms();
        let rival = (c + 1 + self.rng.below(CONTROLLERS as u64 - 1) as usize) % CONTROLLERS;
        let mut journal = Link {
            journal: Rc::clone(&self.journal),
            rng: Rc::clone(&self.wire_rng),
            deaths: self.deaths,
            races: self.races,
            rival: Some(Rival {
                controller: self.controllers[rival].clone(),
                desired: self.desired[a].clone(),
                provider: Rc::clone(&self.provider),
                clock: self.clock.clone(),
                skew_ms: self.skews_ms[rival],
            }),
            log: Vec::new(),
        };
        let mut provider = Wire(Rc::clone(&self.provider));
        let own = own_time(&self.clock, self.skews_ms[c]);
        let step = reconcile(&self.desired[a], &mut journal, &mut provider, &self.controllers[c], own);
        seen.races += u32::from(journal.rival.is_none());
        self.trace.append(&mut journal.log);
        self.trace.push(format!("{now} c{c} a{a} {step:?}"));
        match &step {
            Step::Sent { answer, written, .. } => {
                seen.lost += u32::from(*answer == Answer::Lost);
                seen.turned_down += u32::from(matches!(answer, Answer::TurnedDown(_)));
                seen.fenced += u32::from(*written == Written::Fenced);
                if matches!(written, Written::JournalDown(_)) {
                    // the process died before its write: a new one starts under a new name
                    seen.deaths += 1;
                    self.lives += 1;
                    self.controllers[c] = controller(format!("ops-{c}.{}", self.lives));
                }
            }
            Step::Settled { .. } => seen.settled += 1,
            Step::Occupied { .. } => seen.occupied += 1,
            Step::Held { .. } => seen.held += 1,
            Step::Planned(Decision::Converged) if self.desired[a].state == DesiredState::Ended => {
                self.retired[a] = true;
            }
            Step::Planned(Decision::StaleGeneration { current }) => {
                seen.stale += 1;
                self.desired[a].generation = *current;
            }
            _ => {}
        }
        step
    }

    fn assert_one_order_each(&self, seed: u64) {
        for a in 0..ALLOCATIONS {
            let orders = self.provider.borrow().orders(&allocation(a));
            assert!(
                orders <= 1,
                "seed {seed}: server-{a} was ordered {orders} times\n{}",
                self.tail()
            );
        }
    }

    fn tail(&self) -> String {
        let from = self.trace.len().saturating_sub(25);
        self.trace[from..].join("\n")
    }
}

fn run(seed: u64, seen: &mut Seen) -> World {
    let mut world = World::new(seed);
    for _ in 0..CHAOS_STEPS {
        world.clock.advance(1 + world.rng.below(40_000));
        world.disturb();
        let c = world.rng.below(CONTROLLERS as u64) as usize;
        let a = world.rng.below(ALLOCATIONS as u64) as usize;
        if !world.retired[a] {
            world.step(c, a, seen);
        }
        world.assert_one_order_each(seed);
    }
    world.calm_down();
    for round in 0..CALM_ROUNDS {
        world.clock.advance(POLICY.first_wait_ms);
        for a in 0..ALLOCATIONS {
            if !world.retired[a] {
                world.step((round + a) % CONTROLLERS, a, seen);
            }
        }
        world.assert_one_order_each(seed);
    }
    world
}

fn assert_where_it_should_be(world: &mut World, seed: u64, seen: &mut Seen) {
    for a in 0..ALLOCATIONS {
        if world.retired[a] {
            let unending = world.provider.borrow().unending(&allocation(a));
            assert_eq!(
                unending,
                0,
                "seed {seed}: server-{a} was retired with a server that nothing ends\n{}",
                world.tail()
            );
            seen.converged += 1;
            continue;
        }
        let mut last = world.step(0, a, seen);
        if matches!(last, Step::Occupied { .. }) {
            // another controller asked about a command nobody can speak for, and holds it until its lease ends
            world.clock.advance(*uwu_ops::LEASE_MS.end());
            last = world.step(0, a, seen);
        }
        let live = world.provider.borrow().live(&allocation(a));
        let unending = world.provider.borrow().unending(&allocation(a));
        match (&last, world.desired[a].state) {
            (Step::Planned(Decision::Converged), DesiredState::Running) if live == 1 && unending == 1 => {
                seen.converged += 1
            }
            (Step::Planned(Decision::Converged), DesiredState::Ended) if unending == 0 => seen.converged += 1,
            (Step::Planned(Decision::NeedsReview(_)), _) => seen.reviews += 1,
            _ => panic!(
                "seed {seed}: server-{a} ended on {last:?} with {live} live and {unending} unending, wanted {:?}\n{}",
                world.desired[a].state,
                world.tail()
            ),
        }
    }
}

#[test]
fn never_orders_a_second_server_and_ends_where_it_should_or_with_a_person() {
    let mut seen = Seen::default();
    for seed in 0..SEEDS {
        let mut world = run(seed, &mut seen);
        assert_where_it_should_be(&mut world, seed, &mut seen);
    }
    let total = SEEDS as u32 * ALLOCATIONS as u32;
    // the faults happened, so the run proved something: each kind was met many times
    for (what, count) in [
        ("lost answers", seen.lost),
        ("commands turned down before they left", seen.turned_down),
        ("fenced writes", seen.fenced),
        ("lookups that settled", seen.settled),
        ("deaths", seen.deaths),
        ("stale desired states", seen.stale),
        ("occupied steps", seen.occupied),
        ("held reservations", seen.held),
        ("rivals", seen.races),
    ] {
        assert!(count >= 20, "only {count} {what} in {SEEDS} seeds: {seen:?}");
    }
    assert!(
        seen.converged * 10 >= total * 8,
        "fewer than 8 in 10 allocations converged: {seen:?}"
    );
}

#[test]
fn replays_a_seed_exactly() {
    let mut seen = Seen::default();
    let first = run(42, &mut seen).trace;
    let second = run(42, &mut seen).trace;
    assert_eq!(first, second);
}

#[test]
fn is_not_the_same_world_for_every_seed() {
    let mut seen = Seen::default();
    assert_ne!(run(1, &mut seen).trace, run(2, &mut seen).trace);
}

#[test]
fn starts_every_allocation_at_generation_one() {
    let world = World::new(0);
    assert!(world.desired.iter().all(|d| d.generation == Generation(1)));
}
