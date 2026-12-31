//! The runner (ADR-191) on the memory journal and the fake provider: every allocation the product wants something of
//! is stepped when it is due, at a pace the product's door allows, and a fault in one allocation's call holds back
//! that allocation alone.

use std::cell::RefCell;
use std::collections::{BTreeMap, HashSet};
use std::ops::ControlFlow;
use std::rc::Rc;

use uwu_ops::{
    AllocationId, Answer, At, CommandKind, Controller, Decision, Desired, DesiredState, Desires, FakeProvider, Faults,
    Generation, Holder, Intent, Journal, JournalFault, Lookup, ManualClock, MemoryJournal, OnController, OnJournal,
    Pace, Policy, Provider, Reservation, ReviewReason, Runner, Settle, Snapshot, SplitMix64, Step, Stepped, Stop, Tick,
    Ticket, Unanswered, Unreachable, Written,
};

const START_MS: u64 = 1_797_750_000_000;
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
const PACE: Pace = Pace {
    steps_per_minute: 50,
    recheck_ms: 900_000,
    list_every_ms: 60_000,
    max_allocations: 1_000,
};

struct World {
    clock: ManualClock,
    journal: MemoryJournal,
    provider: FakeProvider,
    runner: Runner,
}

fn controller() -> Controller {
    Controller {
        holder: Holder("ops-runner-test".into()),
        policy: POLICY,
        lease_ms: 120_000,
    }
}

impl World {
    fn new() -> World {
        World::with(PACE, Faults::default())
    }

    fn with(pace: Pace, faults: Faults) -> World {
        let clock = ManualClock::starting_at(START_MS);
        World {
            journal: MemoryJournal::new(clock.clone()),
            provider: FakeProvider::new(clock.clone(), 7, faults, SETTLE_MS),
            runner: Runner::new(controller(), pace, 11).unwrap_or_else(|e| panic!("pace: {e:?}")),
            clock,
        }
    }

    /// An allocation adopted at generation 1 with this desired state written under it.
    fn want(&mut self, name: &str, state: DesiredState) -> AllocationId {
        let allocation = AllocationId(name.into());
        let generation = self.journal.adopt(&allocation);
        self.journal.desire(&allocation, generation, state);
        allocation
    }

    fn tick(&mut self) -> Tick {
        let clock = self.clock.clone();
        self.runner
            .tick(&mut self.journal, &mut self.provider, move || now(&clock), go_on)
    }
}

fn now(clock: &ManualClock) -> At<OnController> {
    At::from_ms(clock.now_ms())
}

fn go_on(_: &Stepped) -> ControlFlow<()> {
    ControlFlow::Continue(())
}

#[test]
fn tells_each_step_as_it_is_taken_and_stops_where_it_is_told() {
    let mut world = World::new();
    let first = world.want("server-1", DesiredState::Running);
    let second = world.want("server-2", DesiredState::Running);
    let clock = world.clock.clone();
    let mut heard = Vec::new();
    let tick = world.runner.tick(
        &mut world.journal,
        &mut world.provider,
        || now(&clock),
        |stepped| {
            heard.push((stepped.desired.allocation.clone(), stepped.at));
            ControlFlow::Break(())
        },
    );
    assert_eq!(heard, [(first, At::from_ms(START_MS))]);
    assert_eq!((tick.steps.len(), tick.stop), (1, Some(Stop::Interrupted)));
    assert_eq!(world.provider.orders(&second), 0);
    // what the tick did not reach is still due, and the next tick steps it
    world.tick();
    assert_eq!(world.provider.orders(&second), 1);
}

#[test]
fn orders_a_server_for_a_new_allocation_on_its_first_tick() {
    let mut world = World::new();
    let allocation = world.want("server-1", DesiredState::Running);
    let tick = world.tick();
    assert!(
        matches!(
            tick.steps.as_slice(),
            [Stepped {
                step: Step::Sent {
                    answer: Answer::Accepted(_),
                    written: Written::Yes,
                    ..
                },
                ..
            }]
        ),
        "{tick:?}"
    );
    assert_eq!(world.provider.orders(&allocation), 1);
}

impl World {
    /// Moves the clock to when the last tick asked to be woken, if that is later, and ticks.
    fn tick_at(&mut self, next: At<OnController>) -> Tick {
        self.clock.advance(next.ms().saturating_sub(self.clock.now_ms()));
        self.tick()
    }

    /// Ticks at each wake-up until a step matches, at most `ticks` times.
    fn until(&mut self, ticks: usize, wanted: impl Fn(&Step) -> bool) -> (Tick, At<OnController>) {
        let mut tick = self.tick();
        for _ in 0..ticks {
            if tick.steps.iter().any(|s| wanted(&s.step)) {
                return (tick, now(&self.clock));
            }
            tick = self.tick_at(tick.next);
        }
        panic!("no such step within {ticks} ticks: {tick:?}")
    }

    fn after(&mut self, ms: u64) {
        self.clock.advance(ms);
    }
}

fn converged(step: &Step) -> bool {
    *step == Step::Planned(Decision::Converged)
}

#[test]
fn looks_again_at_a_running_server_only_after_the_recheck() {
    let mut world = World::new();
    world.want("server-1", DesiredState::Running);
    let (tick, _) = world.until(20, converged);
    // it wakes to read the work list, and steps nothing until the recheck
    assert_eq!(tick.next, now(&world.clock).after(PACE.list_every_ms));
    world.after(PACE.recheck_ms - 1);
    assert_eq!(world.tick().steps, vec![]);
    world.after(1 + PACE.recheck_ms / 10);
    assert_eq!(world.tick().steps.len(), 1);
}

#[test]
fn stops_stepping_an_ended_allocation_once_it_is_where_it_should_be() {
    let mut world = World::new();
    world.want("server-1", DesiredState::Ended);
    world.until(5, converged);
    world.after(PACE.recheck_ms * 10);
    let tick = world.tick();
    assert_eq!(tick.steps, vec![]);
    assert_eq!(tick.listed, 1);
}

#[test]
fn steps_a_retired_allocation_again_once_its_desired_state_changes() {
    let mut world = World::new();
    let allocation = world.want("server-1", DesiredState::Ended);
    world.until(5, converged);
    world.journal.desire(&allocation, Generation(1), DesiredState::Running);
    let tick = world.tick();
    assert_eq!(tick.steps.len(), 1, "{tick:?}");
    assert_eq!(world.provider.orders(&allocation), 1);
}

#[test]
fn steps_an_allocation_at_most_once_a_tick() {
    let mut world = World::new();
    world.want("server-1", DesiredState::Running);
    let tick = world.tick();
    assert_eq!(tick.steps.len(), 1);
    // its order was written, so it is due again at once, at the next tick
    assert_eq!(tick.next, now(&world.clock));
}

#[test]
fn never_starts_more_steps_in_a_minute_than_its_pace() {
    let mut world = World::new();
    for i in 0..120 {
        world.want(&format!("server-{i:03}"), DesiredState::Running);
    }
    let started = now(&world.clock);
    let first = world.tick();
    assert_eq!((first.steps.len(), first.stop), (50, Some(Stop::Paced)));
    assert_eq!(first.next, started.after(60_000));
    world.after(59_999);
    assert_eq!(world.tick().steps.len(), 0);
    world.after(1);
    assert_eq!(world.tick().steps.len(), 50);
}

#[test]
fn steps_a_new_desired_state_before_a_look_that_is_overdue() {
    let mut world = World::with(
        Pace {
            steps_per_minute: 1,
            ..PACE
        },
        Faults::default(),
    );
    world.want("server-a", DesiredState::Running);
    world.until(20, converged);
    // server-a's look again was due a quarter of an hour ago when server-b is wanted
    world.after(2 * PACE.recheck_ms);
    let new = world.want("server-b", DesiredState::Running);
    let tick = world.tick();
    assert_eq!(tick.steps.len(), 1, "{tick:?}");
    assert_eq!(tick.steps[0].desired.allocation, new);
}

#[test]
fn steps_the_allocation_that_waited_longest_first() {
    let mut world = World::with(
        Pace {
            steps_per_minute: 1,
            ..PACE
        },
        Faults::default(),
    );
    world.want("server-b", DesiredState::Running);
    let first = world.tick();
    world.want("server-a", DesiredState::Running);
    let second = world.tick_at(first.next);
    // server-b was due again when server-a was first listed; it waited longer, so it goes first despite its name
    assert_eq!(second.steps[0].desired.allocation, AllocationId("server-b".into()));
    let third = world.tick_at(second.next);
    assert_eq!(third.steps[0].desired.allocation, AllocationId("server-a".into()));
}

/// The provider as one controller reaches it, with the allocations whose lookup fails.
struct Failing {
    provider: FakeProvider,
    unreachable: HashSet<AllocationId>,
}

impl Provider for Failing {
    fn lookup(&mut self, allocation: &AllocationId) -> Result<Lookup, Unreachable> {
        if self.unreachable.contains(allocation) {
            return Err(Unreachable);
        }
        self.provider.lookup(allocation)
    }

    fn send(&mut self, intent: &Intent) -> Answer {
        self.provider.send(intent)
    }

    fn outcome(&mut self, reinstall: &Intent) -> Result<Answer, Unreachable> {
        self.provider.outcome(reinstall)
    }
}

#[test]
fn holds_back_only_the_allocation_whose_call_fails_and_longer_each_time() {
    let mut world = World::new();
    let bad = world.want("server-0-bad", DesiredState::Running);
    let good = world.want("server-1", DesiredState::Running);
    let clock = world.clock.clone();
    let mut provider = Failing {
        provider: FakeProvider::new(clock.clone(), 7, Faults::default(), SETTLE_MS),
        unreachable: HashSet::from([bad.clone()]),
    };
    let first = world
        .runner
        .tick(&mut world.journal, &mut provider, || now(&clock), go_on);
    assert_eq!(first.stop, None, "{first:?}");
    assert!(matches!(first.steps[0].step, Step::ProviderDown { .. }));
    assert!(matches!(first.steps[1].step, Step::Sent { .. }));
    assert_eq!(provider.provider.orders(&good), 1);
    // the next tick, at once, steps the healthy allocation and not the one that failed
    let second = world
        .runner
        .tick(&mut world.journal, &mut provider, || now(&clock), go_on);
    assert!(second.steps.iter().all(|s| s.desired.allocation == good), "{second:?}");
    // its wait doubles with each fault in a row: 60 s, then 120 s
    let first_wait = POLICY.first_wait_ms;
    clock.advance(first_wait + first_wait / 10);
    let third = world
        .runner
        .tick(&mut world.journal, &mut provider, || now(&clock), go_on);
    assert!(third.steps.iter().any(|s| s.desired.allocation == bad), "{third:?}");
    let failed_again = now(&clock);
    clock.advance(2 * first_wait - 1);
    let fourth = world
        .runner
        .tick(&mut world.journal, &mut provider, || now(&clock), go_on);
    assert!(fourth.steps.iter().all(|s| s.desired.allocation != bad), "{fourth:?}");
    clock.advance(1 + 2 * first_wait / 10);
    let fifth = world
        .runner
        .tick(&mut world.journal, &mut provider, || now(&clock), go_on);
    assert!(
        fifth.steps.iter().any(|s| s.desired.allocation == bad),
        "{fifth:?} after {failed_again:?}"
    );
}

#[test]
fn pauses_when_three_steps_in_a_row_find_the_door_down() {
    let down = Faults {
        unreachable: 1_000,
        ..Faults::default()
    };
    let mut world = World::with(PACE, down);
    for i in 0..5 {
        world.want(&format!("server-{i}"), DesiredState::Running);
    }
    let started = now(&world.clock);
    let clock = world.clock.clone();
    let mut heard = 0;
    let tick = world.runner.tick(
        &mut world.journal,
        &mut world.provider,
        || now(&clock),
        |_| {
            heard += 1;
            ControlFlow::Continue(())
        },
    );
    // every step is told, the one that pauses the runner too
    assert_eq!((tick.steps.len(), heard, tick.stop), (3, 3, Some(Stop::FaultsInARow)));
    assert!(tick.next >= started.after(POLICY.first_wait_ms), "{tick:?}");
    world.after(POLICY.first_wait_ms - 1);
    assert_eq!(world.tick().steps, vec![]);
}

/// The journal, with a work list that fails to read or leaves some allocations out, and answers it does not take down.
struct Listing {
    journal: MemoryJournal,
    unreadable: bool,
    unwritable: bool,
    hidden: HashSet<AllocationId>,
    reads: u32,
}

impl Journal for Listing {
    fn read(&mut self, allocation: &AllocationId) -> Result<Option<Snapshot<OnJournal>>, JournalFault> {
        self.journal.read(allocation)
    }

    fn reserve(&mut self, intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<Reservation, JournalFault> {
        self.journal.reserve(intent, holder, lease_ms)
    }

    fn settle(&mut self, ticket: Ticket, outcome: Settle) -> Result<bool, JournalFault> {
        if self.unwritable {
            return Err(UNREAD);
        }
        self.journal.settle(ticket, outcome)
    }

    fn reclaim(&mut self, intent_id: u64, holder: &Holder, lease_ms: u64) -> Result<Option<Ticket>, JournalFault> {
        self.journal.reclaim(intent_id, holder, lease_ms)
    }
}

impl Desires for Listing {
    fn desires(&mut self, after: Option<&AllocationId>, limit: usize) -> Result<Vec<Desired>, JournalFault> {
        self.reads += 1;
        if self.unreadable {
            return Err(UNREAD);
        }
        let mut listed = self.journal.desires(after, usize::MAX)?;
        listed.retain(|d| !self.hidden.contains(&d.allocation));
        listed.truncate(limit);
        Ok(listed)
    }

    fn waits(&mut self, desired: &Desired, reason: Option<ReviewReason>) -> Result<bool, JournalFault> {
        if self.unwritable {
            return Err(UNREAD);
        }
        self.journal.waits(desired, reason)
    }
}

/// Why `Listing` could not be read or written, as the tick must say it.
const UNREAD: JournalFault = JournalFault::Unavailable(Unanswered::Connect);

fn listing(world: &mut World) -> Listing {
    Listing {
        journal: std::mem::replace(&mut world.journal, MemoryJournal::new(world.clock.clone())),
        unreadable: false,
        unwritable: false,
        hidden: HashSet::new(),
        reads: 0,
    }
}

#[test]
fn pauses_when_the_work_list_cannot_be_read() {
    // it reads the list every ten seconds when nothing is wrong
    let mut world = World::with(
        Pace {
            list_every_ms: 10_000,
            ..PACE
        },
        Faults::default(),
    );
    world.want("server-1", DesiredState::Running);
    let mut store = listing(&mut world);
    store.unreadable = true;
    let clock = world.clock.clone();
    let started = now(&clock);
    let tick = world
        .runner
        .tick(&mut store, &mut world.provider, || now(&clock), go_on);
    assert_eq!(
        (tick.steps.len(), tick.stop, tick.listed),
        (0, Some(Stop::ListUnread(UNREAD)), 0)
    );
    assert!(tick.next >= started.after(POLICY.first_wait_ms), "{tick:?}");
    // woken early, it does not ask the database again before the pause ends
    clock.advance(POLICY.first_wait_ms - 1);
    world
        .runner
        .tick(&mut store, &mut world.provider, || now(&clock), go_on);
    assert_eq!(store.reads, 1);
}

#[test]
fn pauses_when_three_answers_in_a_row_could_not_be_written_down() {
    let mut world = World::with(PACE, Faults::default());
    for i in 0..5 {
        world.want(&format!("server-{i}"), DesiredState::Running);
    }
    let mut store = listing(&mut world);
    store.unwritable = true;

    let tick = tick_on(&mut world, &mut store);

    // each of the three was ordered, and no more are while the journal cannot say so
    assert_eq!((tick.steps.len(), tick.stop), (3, Some(Stop::FaultsInARow)));
}

#[test]
fn writes_on_the_wish_that_a_person_is_waited_for_and_takes_it_back() {
    let mut world = World::new();
    let allocation = world.want("server-1", DesiredState::Running);
    world.provider.hold_account(true);
    world.until(20, |step| matches!(step, Step::Planned(Decision::NeedsReview(_))));
    assert_eq!(
        world.journal.waits_for(&allocation),
        Some(ReviewReason::ProviderNeedsAction)
    );
    world.provider.hold_account(false);
    world.until(20, converged);
    assert_eq!(world.journal.waits_for(&allocation), None);
}

#[test]
fn takes_a_step_again_soon_when_the_journal_did_not_take_that_a_person_is_waited_for() {
    let mut world = World::new();
    let allocation = world.want("server-1", DesiredState::Running);
    world.provider.hold_account(true);
    world.tick();
    let mut store = listing(&mut world);
    store.unwritable = true;
    let mut tick = tick_on(&mut world, &mut store);
    while tick.steps.is_empty() {
        world.after(PACE.list_every_ms);
        tick = tick_on(&mut world, &mut store);
    }
    assert_eq!(tick.steps[0].step, Step::JournalDown(UNREAD));
    store.unwritable = false;
    world.after(2 * POLICY.first_wait_ms);
    tick_on(&mut world, &mut store);
    assert_eq!(
        store.journal.waits_for(&allocation),
        Some(ReviewReason::ProviderNeedsAction)
    );
}

#[test]
fn starts_its_wait_over_once_a_call_goes_through() {
    let mut world = World::new();
    let allocation = world.want("server-1", DesiredState::Running);
    let clock = world.clock.clone();
    let mut provider = Failing {
        provider: FakeProvider::new(clock.clone(), 7, Faults::default(), SETTLE_MS),
        unreachable: HashSet::from([allocation.clone()]),
    };
    let wait_and_jitter = POLICY.first_wait_ms + POLICY.first_wait_ms / 10;
    let failed = world
        .runner
        .tick(&mut world.journal, &mut provider, || now(&clock), go_on);
    assert!(matches!(failed.steps[0].step, Step::ProviderDown { .. }));
    clock.advance(wait_and_jitter);
    provider.unreachable.clear();
    let went_through = world
        .runner
        .tick(&mut world.journal, &mut provider, || now(&clock), go_on);
    assert!(
        matches!(went_through.steps[0].step, Step::Sent { .. }),
        "{went_through:?}"
    );
    provider.unreachable.insert(allocation);
    let failed_again = world
        .runner
        .tick(&mut world.journal, &mut provider, || now(&clock), go_on);
    assert!(matches!(failed_again.steps[0].step, Step::ProviderDown { .. }));
    // the first wait again, not the second fault's double
    clock.advance(wait_and_jitter);
    let after_one_wait = world
        .runner
        .tick(&mut world.journal, &mut provider, || now(&clock), go_on);
    assert_eq!(after_one_wait.steps.len(), 1, "{after_one_wait:?}");
}

#[test]
fn forgets_an_allocation_no_longer_listed() {
    let mut world = World::new();
    let gone = world.want("server-1", DesiredState::Running);
    let mut store = listing(&mut world);
    let clock = world.clock.clone();
    world
        .runner
        .tick(&mut store, &mut world.provider, || now(&clock), go_on);
    store.hidden.insert(gone);
    let tick = world
        .runner
        .tick(&mut store, &mut world.provider, || now(&clock), go_on);
    assert_eq!((tick.steps.len(), tick.listed), (0, 0));
}

/// One tick of the world's runner on a journal whose work list the test shapes.
fn tick_on(world: &mut World, store: &mut Listing) -> Tick {
    let clock = world.clock.clone();
    world
        .runner
        .tick(store, &mut world.provider, move || now(&clock), go_on)
}

#[test]
fn steps_again_an_allocation_that_left_the_list_and_came_back() {
    let mut world = World::new();
    let back = world.want("server-1", DesiredState::Ended);
    world.until(5, converged);
    let mut store = listing(&mut world);
    store.hidden.insert(back);
    tick_on(&mut world, &mut store);
    store.hidden.clear();
    // retired while it was listed, it is new once it is back: the read that missed it forgot it
    assert_eq!(tick_on(&mut world, &mut store).steps.len(), 1);
}

#[test]
fn forgets_what_a_read_past_the_end_of_the_list_reached_and_did_not_list() {
    let mut world = World::with(
        Pace {
            max_allocations: 2,
            ..PACE
        },
        Faults::default(),
    );
    for name in ["server-a", "server-b", "server-c", "server-d"] {
        world.want(name, DesiredState::Ended);
    }
    let mut store = listing(&mut world);
    // server-a and server-b, then server-c and server-d: each read once, and retired
    tick_on(&mut world, &mut store);
    tick_on(&mut world, &mut store);
    let gone = AllocationId("server-a".into());
    store.hidden.insert(gone.clone());
    // the third read goes on past the end of the list, from its start through server-c
    let third = tick_on(&mut world, &mut store);
    assert_eq!((third.steps.len(), third.cut), (0, true), "{third:?}");
    store.hidden.clear();
    let fourth = tick_on(&mut world, &mut store);
    assert!(fourth.steps.iter().any(|s| s.desired.allocation == gone), "{fourth:?}");
}

#[test]
fn waits_for_its_next_read_to_step_what_its_last_read_did_not_reach() {
    let mut world = World::with(
        Pace {
            max_allocations: 1,
            ..PACE
        },
        Faults::default(),
    );
    world.want("server-a", DesiredState::Running);
    world.want("server-b", DesiredState::Running);
    let first = world.tick();
    let second = world.tick_at(first.next);
    let third = world.tick_at(second.next);
    // server-b is due since its order, out of this read: the next tick comes when what this read holds is due or the
    // list is read again, not at once, so a list longer than one read costs one read a minute
    assert!(third.next > now(&world.clock), "{third:?}");
}

#[test]
fn counts_each_allocation_once_when_the_list_shrinks_under_one_read() {
    let mut world = World::with(
        Pace {
            max_allocations: 3,
            ..PACE
        },
        Faults::default(),
    );
    for name in ["server-a", "server-b", "server-c", "server-d", "server-e"] {
        world.want(name, DesiredState::Running);
    }
    let mut store = listing(&mut world);
    assert!(tick_on(&mut world, &mut store).cut);
    store
        .hidden
        .extend(["server-a", "server-b"].map(|name| AllocationId(name.into())));
    let second = tick_on(&mut world, &mut store);
    assert_eq!((second.listed, second.cut), (3, false), "{second:?}");
}

#[test]
fn reads_on_from_where_it_stopped_after_a_read_that_failed() {
    let mut world = World::with(
        Pace {
            max_allocations: 2,
            ..PACE
        },
        Faults::default(),
    );
    for name in ["server-a", "server-b", "server-c"] {
        world.want(name, DesiredState::Running);
    }
    let mut store = listing(&mut world);
    tick_on(&mut world, &mut store);
    store.unreadable = true;
    let failed = tick_on(&mut world, &mut store);
    store.unreadable = false;
    world.after(failed.next.since(now(&world.clock)));
    let after = tick_on(&mut world, &mut store);
    assert!(
        after.steps.iter().any(|s| s.desired.allocation.0 == "server-c"),
        "{after:?}"
    );
}

/// A limit that is full empties again, and a door that is down comes back: the wish stands meanwhile, asked for ever
/// more rarely and under one number, so no count of tries runs out on it.
#[test]
fn asks_for_a_command_turned_down_before_it_left_until_it_is_taken() {
    let turned_down = Faults {
        turned_down: 1_000,
        ..Faults::default()
    };
    let mut world = World::with(PACE, turned_down);
    let server = world.want("server-1", DesiredState::Running);
    let first = Intent {
        allocation: server.clone(),
        generation: Generation(1),
        kind: CommandKind::Create,
        attempt: 1,
    };
    let sent = |step: &Step| matches!(step, Step::Sent { .. });
    let (_, mut asked) = world.until(1, sent);
    for minutes in [1, 2, 4, 8, 16, 32, 60, 60, 60] {
        let (tick, again) = world.until(100, sent);
        let waited = again.since(asked);
        let wait = minutes * 60_000;
        let jitter = (wait / 10).min(30_000);
        assert!((wait..=wait + jitter).contains(&waited), "{minutes} min: {waited} ms");
        assert_eq!(
            tick.steps[0].step,
            Step::Sent {
                intent: first.clone(),
                answer: Answer::TurnedDown("ceiling".into()),
                written: Written::Yes,
            }
        );
        asked = again;
    }

    world.provider.set_faults(Faults::default());
    let (tick, _) = world.until(100, sent);
    assert!(
        matches!(&tick.steps[0].step, Step::Sent { intent, answer: Answer::Accepted(_), .. } if *intent == first),
        "{tick:?}"
    );
    assert_eq!(world.provider.orders(&server), 1);
}

/// Under one wish: a new wish begins its waits anew by itself.
#[test]
fn starts_that_wait_over_once_the_provider_has_answered() {
    let turned_down = Faults {
        turned_down: 1_000,
        ..Faults::default()
    };
    let refused = Faults {
        refused: 1_000,
        ..Faults::default()
    };
    let mut world = World::with(PACE, turned_down);
    let sent = |step: &Step| matches!(step, Step::Sent { .. });
    world.want("server-1", DesiredState::Running);
    for _ in 0..4 {
        world.until(100, sent);
    }
    world.provider.set_faults(refused);
    world.until(100, sent);

    world.provider.set_faults(turned_down);
    let (tick, asked) = world.until(100, sent);
    assert!(
        matches!(&tick.steps[0].step, Step::Sent { intent, answer: Answer::TurnedDown(_), .. } if intent.attempt == 2),
        "{tick:?}"
    );
    let (_, again) = world.until(100, sent);
    let wait = POLICY.first_wait_ms;
    assert!(
        (wait..=wait + wait / 10).contains(&again.since(asked)),
        "{} ms",
        again.since(asked)
    );
}

#[test]
fn keeps_the_planners_wait_after_a_refusal() {
    let refusing = Faults {
        refused: 1_000,
        ..Faults::default()
    };
    let mut world = World::with(PACE, refusing);
    world.want("server-1", DesiredState::Running);
    let refused = world.tick();
    assert!(matches!(
        refused.steps[0].step,
        Step::Sent {
            answer: Answer::Refused,
            ..
        }
    ));
    let planned = world.tick_at(refused.next);
    let Step::Planned(Decision::WaitUntil { at }) = planned.steps[0].step else {
        panic!("{planned:?}");
    };
    assert_eq!(at.since(now(&world.clock)), POLICY.shows_within_ms);
    world.after(at.since(now(&world.clock)) - 1);
    assert_eq!(world.tick().steps, vec![]);
}

#[test]
fn reads_no_more_than_its_ceiling_and_says_so() {
    let mut world = World::with(
        Pace {
            max_allocations: 2,
            ..PACE
        },
        Faults::default(),
    );
    for name in ["server-a", "server-b", "server-c"] {
        world.want(name, DesiredState::Running);
    }
    let tick = world.tick();
    assert_eq!((tick.listed, tick.cut), (2, true));
    assert!(tick.steps.iter().all(|s| s.desired.allocation.0 != "server-c"));
}

#[test]
fn steps_the_first_allocation_past_its_ceiling_on_the_next_tick() {
    let mut world = World::with(
        Pace {
            max_allocations: 2,
            ..PACE
        },
        Faults::default(),
    );
    for name in ["server-a", "server-b", "server-c"] {
        world.want(name, DesiredState::Running);
    }
    let first = world.tick();
    let second = world.tick_at(first.next);
    assert!(
        second.steps.iter().any(|s| s.desired.allocation.0 == "server-c"),
        "{second:?}"
    );
    assert_eq!(world.provider.orders(&AllocationId("server-c".into())), 1);
}

#[test]
fn reaches_every_allocation_within_as_many_ticks_as_its_list_holds_reads() {
    for ceiling in [1, 2, 3, 5] {
        for count in [1_usize, 2, 3, 7, 10, 23] {
            let mut world = World::with(
                Pace {
                    max_allocations: ceiling,
                    ..PACE
                },
                Faults::default(),
            );
            for i in 0..count {
                world.want(&format!("server-{i:02}"), DesiredState::Running);
            }
            let mut stepped = HashSet::new();
            let mut next = now(&world.clock);
            for _ in 0..count.div_ceil(ceiling) {
                let tick = world.tick_at(next);
                assert_eq!(
                    (tick.listed, tick.cut),
                    (count.min(ceiling), count > ceiling),
                    "{count} under {ceiling}: {tick:?}"
                );
                stepped.extend(tick.steps.iter().map(|s| s.desired.allocation.clone()));
                next = tick.next;
            }
            assert_eq!(stepped.len(), count, "{count} under {ceiling}");
        }
    }
}

#[test]
fn keeps_the_wait_of_an_allocation_its_last_read_did_not_reach() {
    let mut world = World::with(
        Pace {
            max_allocations: 2,
            ..PACE
        },
        Faults::default(),
    );
    world.want("server-a", DesiredState::Running);
    let bad = world.want("server-b-bad", DesiredState::Running);
    world.want("server-c", DesiredState::Running);
    let clock = world.clock.clone();
    let mut provider = Failing {
        provider: FakeProvider::new(clock.clone(), 7, Faults::default(), SETTLE_MS),
        unreachable: HashSet::from([bad.clone()]),
    };
    let mut ticks = Vec::new();
    for _ in 0..3 {
        // each at once: every allocation it steps is due again at once
        ticks.push(
            world
                .runner
                .tick(&mut world.journal, &mut provider, || now(&clock), go_on),
        );
    }
    // server-b-bad failed in the first read, was out of the second, and is back in the third before its wait ends
    assert!(
        matches!(ticks[0].steps[1].step, Step::ProviderDown { .. }),
        "{:?}",
        ticks[0]
    );
    assert!(
        ticks[2].steps.iter().all(|s| s.desired.allocation != bad),
        "{:?}",
        ticks[2]
    );
}

#[test]
fn steps_an_allocation_only_on_the_desired_state_it_has_just_read() {
    let mut world = World::with(
        Pace {
            max_allocations: 2,
            ..PACE
        },
        Faults::default(),
    );
    world.want("server-a", DesiredState::Running);
    let changed = world.want("server-b", DesiredState::Running);
    world.want("server-c", DesiredState::Running);
    let first = world.tick();
    assert!(first.steps.iter().any(|s| s.desired.allocation == changed));
    world.journal.desire(&changed, Generation(1), DesiredState::Ended);
    // the second read does not reach server-b, due again since its order: what it holds of it may be old
    let second = world.tick_at(first.next);
    assert!(
        second.steps.iter().all(|s| s.desired.allocation != changed),
        "{second:?}"
    );
    let third = world.tick_at(second.next);
    let stepped = third
        .steps
        .iter()
        .find(|s| s.desired.allocation == changed)
        .unwrap_or_else(|| panic!("{third:?}"));
    assert_eq!(stepped.desired.state, DesiredState::Ended);
}

#[test]
fn reads_a_long_work_list_in_pages() {
    let mut world = World::with(
        Pace {
            max_allocations: 2_000,
            ..PACE
        },
        Faults::default(),
    );
    for i in 0..1_201 {
        world.want(&format!("server-{i:04}"), DesiredState::Running);
    }
    let tick = world.tick();
    assert_eq!((tick.listed, tick.cut), (1_201, false));
}

#[test]
fn refuses_a_pace_that_would_stop_it_without_a_word() {
    for pace in [
        Pace {
            steps_per_minute: 0,
            ..PACE
        },
        Pace {
            max_allocations: 0,
            ..PACE
        },
        Pace {
            list_every_ms: 999,
            ..PACE
        },
        Pace {
            recheck_ms: 999,
            ..PACE
        },
    ] {
        assert!(Runner::new(controller(), pace, 1).is_err(), "{pace:?}");
    }
}

type Shared<T> = Rc<RefCell<T>>;

/// One runner's connection to the journal both runners share.
struct SharedJournal(Shared<MemoryJournal>);

impl Journal for SharedJournal {
    fn read(&mut self, allocation: &AllocationId) -> Result<Option<Snapshot<OnJournal>>, JournalFault> {
        self.0.borrow_mut().read(allocation)
    }

    fn reserve(&mut self, intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<Reservation, JournalFault> {
        self.0.borrow_mut().reserve(intent, holder, lease_ms)
    }

    fn settle(&mut self, ticket: Ticket, outcome: Settle) -> Result<bool, JournalFault> {
        self.0.borrow_mut().settle(ticket, outcome)
    }

    fn reclaim(&mut self, intent_id: u64, holder: &Holder, lease_ms: u64) -> Result<Option<Ticket>, JournalFault> {
        self.0.borrow_mut().reclaim(intent_id, holder, lease_ms)
    }
}

impl Desires for SharedJournal {
    fn desires(&mut self, after: Option<&AllocationId>, limit: usize) -> Result<Vec<Desired>, JournalFault> {
        self.0.borrow_mut().desires(after, limit)
    }

    fn waits(&mut self, desired: &Desired, reason: Option<ReviewReason>) -> Result<bool, JournalFault> {
        self.0.borrow_mut().waits(desired, reason)
    }
}

struct SharedProvider(Shared<FakeProvider>);

impl Provider for SharedProvider {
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

const SEEDS: u64 = 120;
const CHAOS_TICKS: usize = 300;
const ALLOCATIONS: usize = 6;
/// Long enough for a refused order's last attempt (1 + 2 minutes of backoff), an order shown late (10 minutes), and
/// the recheck after it, many times over.
const CALM_MS: u64 = 6 * 3_600_000;
const CHAOS: Faults = Faults {
    lost_before: 40,
    silent: 100,
    lost_after: 40,
    turned_down: 80,
    refused: 80,
    unreachable: 50,
    slow: 20,
    slow_ms: 200_000,
    late: 150,
    late_ms: 600_000,
};

#[derive(Debug, Default)]
struct Seen {
    lost: u32,
    refused: u32,
    given_back: u32,
    provider_down: u32,
    fenced: u32,
    retired: u32,
    converged: u32,
    reviews: u32,
}

struct Two {
    clock: ManualClock,
    journal: Shared<MemoryJournal>,
    provider: Shared<FakeProvider>,
    runners: [Runner; 2],
    next: [At<OnController>; 2],
    last: BTreeMap<AllocationId, Step>,
}

impl Two {
    fn new(seed: u64) -> Two {
        let clock = ManualClock::starting_at(START_MS);
        let mut journal = MemoryJournal::new(clock.clone());
        for i in 0..ALLOCATIONS {
            let allocation = AllocationId(format!("server-{i}"));
            let generation = journal.adopt(&allocation);
            journal.desire(&allocation, generation, DesiredState::Running);
        }
        let runner = |name: &str, seed: u64| {
            let me = Controller {
                holder: Holder(name.into()),
                ..controller()
            };
            Runner::new(me, PACE, seed).unwrap_or_else(|e| panic!("pace: {e:?}"))
        };
        Two {
            provider: Rc::new(RefCell::new(
                FakeProvider::new(clock.clone(), seed ^ 0xA5A5, CHAOS, SETTLE_MS).running_on_for(RUNS_ON_MS),
            )),
            journal: Rc::new(RefCell::new(journal)),
            runners: [runner("ops-a", seed ^ 1), runner("ops-b", seed ^ 2)],
            next: [now(&clock); 2],
            last: BTreeMap::new(),
            clock,
        }
    }

    /// The runner whose wake-up comes first ticks, at that moment or now if it is past.
    fn tick(&mut self, seen: &mut Seen, seed: u64) {
        let r = usize::from(self.next[1] < self.next[0]);
        self.clock
            .advance(self.next[r].ms().saturating_sub(self.clock.now_ms()));
        let clock = self.clock.clone();
        let mut journal = SharedJournal(Rc::clone(&self.journal));
        let mut provider = SharedProvider(Rc::clone(&self.provider));
        let tick = self.runners[r].tick(&mut journal, &mut provider, || now(&clock), go_on);
        // a wake-up in the past would tick at once and forever: the runner never asks for one
        assert!(
            tick.next >= now(&self.clock) || !tick.steps.is_empty(),
            "seed {seed}: {tick:?}"
        );
        self.next[r] = tick.next.max(now(&self.clock));
        for stepped in tick.steps {
            match &stepped.step {
                Step::Sent {
                    answer: Answer::Lost, ..
                } => seen.lost += 1,
                Step::Sent {
                    answer: Answer::Refused,
                    ..
                } => seen.refused += 1,
                Step::GivenBack { .. }
                | Step::Sent {
                    answer: Answer::TurnedDown(_),
                    ..
                } => seen.given_back += 1,
                Step::ProviderDown { .. } => seen.provider_down += 1,
                Step::Sent {
                    written: Written::Fenced,
                    ..
                } => seen.fenced += 1,
                _ => {}
            }
            // while one runner holds a command nobody can speak for, the other's step says only that
            if !matches!(stepped.step, Step::Occupied { .. }) {
                self.last.insert(stepped.desired.allocation, stepped.step);
            }
        }
        for i in 0..ALLOCATIONS {
            let orders = self.provider.borrow().orders(&AllocationId(format!("server-{i}")));
            assert!(orders <= 1, "seed {seed}: server-{i} was ordered {orders} times");
        }
    }

    /// A contract ends: its desired state is written under the generation it holds now.
    fn end_one(&mut self, rng: &mut SplitMix64) {
        let allocation = AllocationId(format!("server-{}", rng.below(ALLOCATIONS as u64)));
        let mut journal = self.journal.borrow_mut();
        let generation = journal.read(&allocation).ok().flatten().map(|s| s.generation);
        if let Some(generation) = generation {
            journal.desire(&allocation, generation, DesiredState::Ended);
        }
    }

    fn where_it_should_be(&self, seed: u64, seen: &mut Seen) {
        let wanted = self.journal.borrow_mut().desires(None, ALLOCATIONS).unwrap_or_default();
        for desired in wanted {
            let live = self.provider.borrow().live(&desired.allocation);
            let unending = self.provider.borrow().unending(&desired.allocation);
            match (self.last.get(&desired.allocation), desired.state) {
                (Some(Step::Planned(Decision::Converged)), DesiredState::Running) if live == 1 && unending == 1 => {
                    seen.converged += 1
                }
                (Some(Step::Planned(Decision::Converged)), DesiredState::Ended) if unending == 0 => seen.retired += 1,
                (Some(Step::Planned(Decision::NeedsReview(_))), _) => seen.reviews += 1,
                (last, state) => panic!(
                    "seed {seed}: {:?} ended on {last:?} with {live} live and {unending} unending, wanted {state:?}",
                    desired.allocation
                ),
            }
        }
    }
}

#[test]
fn two_runners_order_each_server_once_and_bring_every_allocation_where_it_should_be_or_to_a_person() {
    let mut seen = Seen::default();
    for seed in 0..SEEDS {
        let mut two = Two::new(seed);
        let mut rng = SplitMix64::new(seed ^ 0xD15C);
        for _ in 0..CHAOS_TICKS {
            if rng.chance(30) {
                two.end_one(&mut rng);
            }
            two.tick(&mut seen, seed);
        }
        two.provider.borrow_mut().set_faults(Faults::default());
        let calm_ends = two.clock.now_ms() + CALM_MS;
        // a tick a minute at least for each runner, and a bound so a runner that never sleeps fails here
        for _ in 0..2 * (CALM_MS / 60_000 + 1) * 4 {
            if two.clock.now_ms() >= calm_ends {
                break;
            }
            two.tick(&mut seen, seed);
        }
        assert!(
            two.clock.now_ms() >= calm_ends,
            "seed {seed}: the runners did not get through the calm"
        );
        two.where_it_should_be(seed, &mut seen);
    }
    let total = SEEDS as u32 * ALLOCATIONS as u32;
    for (what, count) in [
        ("lost answers", seen.lost),
        ("refusals", seen.refused),
        ("attempts given back", seen.given_back),
        ("unreachable lookups", seen.provider_down),
        ("writes fenced by a lease that ended", seen.fenced),
        ("retired allocations", seen.retired),
    ] {
        assert!(count >= 20, "only {count} {what} in {SEEDS} seeds: {seen:?}");
    }
    assert!(
        (seen.converged + seen.retired) * 10 >= total * 8,
        "fewer than 8 in 10 allocations where they should be: {seen:?}"
    );
}
