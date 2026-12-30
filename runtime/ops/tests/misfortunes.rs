//! Two months of a server whose provider answers and does not do as it says, loses a name, or lags behind itself: what
//! is wanted is brought about in the end, or a person is asked. Nothing here is ever taken for done on an answer alone.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::ops::ControlFlow;

use uwu_ops::{
    AllocationId, Answer, At, Authorities, CommandKind, Controller, Decision, DesiredState, Event, FakeProvider,
    Faults, Holder, Intent, Lookup, ManualClock, MemoryJournal, OnController, Outcome, Pace, Policy, Provider,
    ProviderRef, ReviewReason, Runner, Step, Unreachable,
};

const HOUR: u64 = 3_600_000;
const DAY: u64 = 24 * HOUR;

/// As the program sets them (`src/program.rs`).
const POLICY: Policy = Policy {
    max_attempts: 5,
    max_orders: 2,
    first_wait_ms: 60_000,
    longest_wait_ms: HOUR,
    shows_within_ms: HOUR,
};
const PACE: Pace = Pace {
    steps_per_minute: 50,
    recheck_ms: 15 * 60_000,
    list_every_ms: 60_000,
    max_allocations: 10_000,
};

/// The fake provider behind one misfortune at a time.
struct Unlucky {
    provider: FakeProvider,
    /// It shows no server by the allocation's name: the name was changed, or the list came back empty.
    nameless: bool,
    /// It places an order and answers that it did not.
    denies_its_orders: bool,
    /// It answers that a server will end, and ends nothing.
    ends_nothing: bool,
    /// It answers nobody who asks how a command ended.
    says_no_outcome: bool,
    cancels: usize,
}

impl Provider for Unlucky {
    fn lookup(&mut self, allocation: &AllocationId) -> Result<Lookup, Unreachable> {
        if self.nameless {
            return Ok(Lookup::Nothing);
        }
        self.provider.lookup(allocation)
    }

    fn send(&mut self, intent: &Intent) -> Answer {
        self.cancels += usize::from(intent.kind == CommandKind::Cancel);
        if self.ends_nothing && intent.kind == CommandKind::Cancel {
            return Answer::Accepted(ProviderRef("fake-1".into()));
        }
        let answer = self.provider.send(intent);
        if self.denies_its_orders && intent.kind == CommandKind::Create {
            return Answer::Refused;
        }
        answer
    }

    fn outcome(&mut self, intent: &Intent) -> Result<Answer, Unreachable> {
        if self.says_no_outcome {
            return Ok(Answer::Lost);
        }
        self.provider.outcome(intent)
    }
}

struct World {
    clock: ManualClock,
    journal: MemoryJournal,
    provider: Unlucky,
    runner: Runner,
    server: AllocationId,
}

impl World {
    /// A server that runs, two hours after it was wanted.
    fn with_a_server() -> Self {
        let mut world = World::new(Faults::default());
        world.want(DesiredState::Running);
        world.run_for(2 * HOUR);
        assert_eq!(world.provider.provider.unending(&world.server), 1);
        world
    }

    fn new(faults: Faults) -> Self {
        let clock = ManualClock::starting_at(1_797_750_000_000);
        World {
            journal: MemoryJournal::new(clock.clone()),
            provider: Unlucky {
                provider: FakeProvider::new(clock.clone(), 7, faults, 180_000).running_on_for(30 * DAY),
                nameless: false,
                denies_its_orders: false,
                ends_nothing: false,
                says_no_outcome: false,
                cancels: 0,
            },
            runner: Runner::new(
                Controller {
                    holder: Holder("ops".into()),
                    policy: POLICY,
                    lease_ms: 120_000,
                },
                PACE,
                11,
            )
            .unwrap(),
            clock,
            server: AllocationId("server-1".into()),
        }
    }

    fn want(&mut self, state: DesiredState) {
        let generation = self.journal.adopt(&self.server);
        self.journal.desire(&self.server, generation, state);
    }

    /// A look a minute for this long: every step it took.
    fn run_for(&mut self, ms: u64) -> Vec<Step> {
        let until = self.clock.now_ms() + ms;
        let mut steps = Vec::new();
        while self.clock.now_ms() < until {
            let clock = self.clock.clone();
            let now = move || At::<OnController>::from_ms(clock.now_ms());
            let tick = self.runner.tick(
                &mut self.journal,
                &mut self.provider,
                now,
                |_| ControlFlow::Continue(()),
            );
            steps.extend(tick.steps.into_iter().map(|step| step.step));
            self.clock.advance(60_000);
        }
        steps
    }

    fn still_billed(&self) -> usize {
        self.provider.provider.unending(&self.server)
    }
}

fn asks_a_person(steps: &[Step], reason: ReviewReason) -> bool {
    steps.contains(&Step::Planned(Decision::NeedsReview(reason)))
}

fn settled_as_accepted(steps: &[Step], kind: CommandKind) -> bool {
    steps
        .iter()
        .any(|step| matches!(step, Step::Settled { intent, outcome: Outcome::Accepted } if intent.kind == kind))
}

#[test]
fn ends_a_server_whose_name_was_missing_for_a_while() {
    let mut world = World::with_a_server();
    world.provider.nameless = true;
    world.want(DesiredState::Ended);
    let steps = world.run_for(3 * HOUR);
    assert!(!steps.contains(&Step::Planned(Decision::Converged)), "{steps:?}");
    assert!(asks_a_person(&steps, ReviewReason::OrderNotSeen), "{steps:?}");

    world.provider.nameless = false;
    world.run_for(HOUR);
    assert_eq!((world.provider.cancels, world.still_billed()), (1, 0));
}

#[test]
fn takes_no_missing_name_for_the_end_of_a_server_whose_cancel_was_lost() {
    let mut world = World::with_a_server();
    world.provider.provider.set_faults(Faults {
        lost_before: 1_000,
        ..Faults::default()
    });
    world.want(DesiredState::Ended);
    world.run_for(60_000);
    world.provider.provider.set_faults(Faults::default());
    (world.provider.nameless, world.provider.says_no_outcome) = (true, true);
    let steps = world.run_for(60 * DAY);
    assert!(!settled_as_accepted(&steps, CommandKind::Cancel), "{steps:?}");
    assert!(
        asks_a_person(&steps, ReviewReason::UnknownOutcome(CommandKind::Cancel)),
        "{steps:?}"
    );
}

#[test]
fn asks_a_person_about_an_end_that_was_accepted_and_does_not_show() {
    let mut world = World::with_a_server();
    world.provider.ends_nothing = true;
    world.want(DesiredState::Ended);
    let steps = world.run_for(DAY);
    assert_eq!((world.provider.cancels, world.still_billed()), (1, 1));
    assert!(asks_a_person(&steps, ReviewReason::EndNotSeen), "{steps:?}");
}

/// How often a server wanted for sixty days is ordered from a provider that denies every order it places and shows the
/// server this much later, and what a person hears of it.
fn orders_denied_and_shown_after(late_ms: u64) -> (usize, bool) {
    let mut world = World::new(Faults {
        late: 1_000,
        late_ms,
        ..Faults::default()
    });
    world.provider.denies_its_orders = true;
    world.want(DesiredState::Running);
    let steps = world.run_for(60 * DAY);
    (
        world.provider.provider.orders(&world.server),
        asks_a_person(&steps, ReviewReason::AttemptsSpent(CommandKind::Create)),
    )
}

#[test]
fn orders_no_second_server_while_the_first_may_still_show() {
    assert_eq!(orders_denied_and_shown_after(HOUR / 2), (1, false));
}

#[test]
fn orders_twice_at_the_most_and_then_asks_a_person() {
    assert_eq!(orders_denied_and_shown_after(DAY), (2, true));
}

#[test]
fn an_end_asked_for_before_the_generation_grew_is_carried_out() {
    let mut world = World::with_a_server();
    world.want(DesiredState::Ended);
    let revision = |world: &mut World| world.journal.authority(&world.server).unwrap().unwrap().revision;
    let asked = revision(&mut world);
    world.journal.person_moves(&world.server, asked, Event::RequestHandover);
    let called_off = revision(&mut world);
    world.journal.person_moves(&world.server, called_off, Event::Cancel);
    world.run_for(HOUR);
    assert_eq!((world.provider.cancels, world.still_billed()), (1, 0));
}
