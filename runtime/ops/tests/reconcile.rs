//! One controller step at its public seam, on the dry run's adapters: the provider may lose an answer, refuse, be
//! unreachable or outlive a lease, and another controller may hold the command; nothing is sent twice.

mod persons;
mod retire;

use retire::retire;
use uwu_ops::{
    reconcile, AllocationId, Answer, At, CommandKind, Controller, Decision, Desired, DesiredState, FakeProvider,
    Faults, Generation, Holder, Intent, Journal, JournalFault, Lookup, ManualClock, MemoryJournal, OnJournal, Outcome,
    Policy, Provider, ProviderRef, Reservation, ReviewReason, ServerStatus, Settle, Snapshot, Step, Ticket, Unanswered,
    Unreachable, Written,
};

const START: u64 = 1_797_750_000_000;
const SETTLE_MS: u64 = 180_000;
const POLICY: Policy = Policy {
    max_attempts: 3,
    max_orders: 2,
    first_wait_ms: 60_000,
    longest_wait_ms: 3_600_000,
    shows_within_ms: 3_600_000,
};

struct Rig {
    clock: ManualClock,
    journal: MemoryJournal,
    provider: FakeProvider,
}

impl Rig {
    fn new(faults: Faults) -> Self {
        let clock = ManualClock::starting_at(START);
        let mut journal = MemoryJournal::new(clock.clone());
        journal.adopt(&server());
        let provider = FakeProvider::new(clock.clone(), 7, faults, SETTLE_MS);
        Rig {
            clock,
            journal,
            provider,
        }
    }

    fn step(&mut self, who: &Controller, state: DesiredState) -> Step {
        let now = self.clock.now_ms();
        self.step_at(who, state, now)
    }

    /// A step by a controller whose own clock reads `controller_ms` while the journal's reads `clock`.
    fn step_at(&mut self, who: &Controller, state: DesiredState, controller_ms: u64) -> Step {
        let desired = Desired {
            allocation: server(),
            generation: Generation(1),
            state,
        };
        reconcile(
            &desired,
            &mut self.journal,
            &mut self.provider,
            who,
            At::from_ms(controller_ms),
        )
    }
}

fn server() -> AllocationId {
    AllocationId("server-1".into())
}

fn controller(name: &str) -> Controller {
    Controller {
        holder: Holder(name.into()),
        policy: POLICY,
        lease_ms: 120_000,
    }
}

fn create(attempt: u32) -> Intent {
    Intent {
        allocation: server(),
        generation: Generation(1),
        kind: CommandKind::Create,
        attempt,
    }
}

fn cancel(attempt: u32) -> Intent {
    Intent {
        kind: CommandKind::Cancel,
        ..create(attempt)
    }
}

/// A command found done at the provider and written so.
fn settled(intent: Intent) -> Step {
    Step::Settled {
        intent,
        outcome: Outcome::Accepted,
    }
}

/// A command whose sender says that it never left, written as refused.
fn never_left(intent: Intent) -> Step {
    Step::Settled {
        intent,
        outcome: Outcome::Refused,
    }
}

const ALWAYS: u32 = 1_000;
const MINUTE: u64 = 60_000;

#[test]
fn orders_a_server_and_converges_once_it_runs() {
    let mut rig = Rig::new(Faults::default());
    let a = controller("ops-a");
    assert!(matches!(
        rig.step(&a, DesiredState::Running),
        Step::Sent {
            written: Written::Yes,
            ..
        }
    ));
    rig.clock.advance(SETTLE_MS);
    assert_eq!(rig.step(&a, DesiredState::Running), Step::Planned(Decision::Converged));
    assert_eq!(rig.provider.orders(&server()), 1);
}

#[test]
fn lets_one_of_two_controllers_send_the_same_order() {
    let mut rig = Rig::new(Faults::default());
    rig.step(&controller("ops-a"), DesiredState::Running);
    let second = rig.step(&controller("ops-b"), DesiredState::Running);
    assert!(matches!(second, Step::Planned(Decision::WaitUntil { .. })));
    assert_eq!(rig.provider.orders(&server()), 1);
}

#[test]
fn finds_an_order_whose_answer_was_lost_instead_of_ordering_again() {
    let mut rig = Rig::new(Faults {
        lost_after: ALWAYS,
        ..Faults::default()
    });
    let a = controller("ops-a");
    let first = rig.step(&a, DesiredState::Running);
    assert!(matches!(
        first,
        Step::Sent {
            answer: Answer::Lost,
            ..
        }
    ));
    rig.provider.set_faults(Faults::default());
    // whoever sent it may still be sending it, this controller too
    assert!(matches!(rig.step(&a, DesiredState::Running), Step::Occupied { .. }));
    rig.clock.advance(a.lease_ms);
    assert_eq!(rig.step(&a, DesiredState::Running), settled(create(1)));
    assert_eq!(rig.provider.orders(&server()), 1);
}

/// Whoever sends the commands says that it never left: it counts as a refusal, and the next order is the last.
#[test]
fn orders_again_after_a_lost_order_that_never_left_once_the_provider_had_its_time() {
    let mut rig = Rig::new(Faults {
        lost_before: ALWAYS,
        ..Faults::default()
    });
    let a = controller("ops-a");
    rig.step(&a, DesiredState::Running);
    rig.provider.set_faults(Faults::default());
    rig.clock.advance(a.lease_ms);
    assert_eq!(rig.step(&a, DesiredState::Running), never_left(create(1)));
    rig.clock.advance(POLICY.shows_within_ms - 1);
    assert!(matches!(
        rig.step(&a, DesiredState::Running),
        Step::Planned(Decision::WaitUntil { .. })
    ));
    rig.clock.advance(1);
    assert!(matches!(rig.step(&a, DesiredState::Running), Step::Sent { intent, .. } if intent == create(2)));
    assert_eq!(rig.provider.orders(&server()), 1);
}

/// The steps of `minutes` at one a minute, once a command of `state` was sent and nobody can say what became of it.
fn minutes_of_silence(rig: &mut Rig, state: DesiredState, minutes: u64) -> Vec<Step> {
    let a = controller("ops-a");
    let lost = rig.step(&a, state);
    assert!(matches!(
        lost,
        Step::Sent {
            answer: Answer::Lost,
            ..
        }
    ));
    rig.provider.set_faults(Faults::default());
    (0..minutes)
        .map(|_| {
            rig.clock.advance(MINUTE);
            rig.step(&a, state)
        })
        .collect()
}

/// Nobody can say what became of the command: it is asked about, never sent again, and a person looks once the provider
/// had its time to show it.
#[test]
fn never_resends_a_command_nobody_can_speak_for_and_hands_it_to_a_person_in_time() {
    for (state, kind) in [
        (DesiredState::Running, CommandKind::Create),
        (DesiredState::Ended, CommandKind::Cancel),
    ] {
        let mut rig = Rig::new(Faults::default());
        if state == DesiredState::Ended {
            rig.step(&controller("ops-a"), DesiredState::Running);
            rig.clock.advance(SETTLE_MS);
        }
        let ordered = rig.provider.orders(&server());
        rig.provider.set_faults(Faults {
            lost_before: ALWAYS,
            silent: ALWAYS,
            ..Faults::default()
        });
        let steps = minutes_of_silence(&mut rig, state, 180);

        let review = Step::Planned(Decision::NeedsReview(ReviewReason::UnknownOutcome(kind)));
        let hour = usize::try_from(POLICY.shows_within_ms / MINUTE).unwrap_or(usize::MAX) - 1;
        assert!(!steps[..hour].contains(&review), "{kind:?}: {steps:?}");
        assert!(steps[hour..].contains(&review), "{kind:?}: {steps:?}");
        for step in &steps {
            assert!(
                *step == review || matches!(step, Step::Occupied { .. } | Step::Planned(Decision::WaitUntil { .. })),
                "{kind:?}: {step:?}"
            );
        }
        assert_eq!(rig.provider.orders(&server()), ordered);
        let asked = steps.iter().filter(|s| !matches!(s, Step::Occupied { .. })).count();
        assert!(asked < 20, "{kind:?} was asked about {asked} times in three hours");
    }
}

#[test]
fn waits_while_another_controller_holds_the_command_in_flight() {
    let mut rig = Rig::new(Faults {
        lost_after: ALWAYS,
        ..Faults::default()
    });
    rig.step(&controller("ops-a"), DesiredState::Running);
    let other = rig.step(&controller("ops-b"), DesiredState::Running);
    assert!(matches!(other, Step::Occupied { .. }));
}

#[test]
fn takes_over_a_command_whose_holder_outlived_its_lease() {
    let mut rig = Rig::new(Faults {
        slow: ALWAYS,
        slow_ms: 200_000,
        ..Faults::default()
    });
    let slow = rig.step(&controller("ops-a"), DesiredState::Running);
    assert!(matches!(
        slow,
        Step::Sent {
            written: Written::Fenced,
            ..
        }
    ));
    rig.provider.set_faults(Faults::default());
    let next = rig.step(&controller("ops-b"), DesiredState::Running);
    assert_eq!(next, settled(create(1)));
    assert_eq!(rig.provider.orders(&server()), 1);
}

const HOUR: u64 = 3_600_000;

#[test]
fn takes_over_once_the_journal_says_the_lease_ended_though_this_clock_runs_behind() {
    let mut rig = Rig::new(Faults {
        lost_after: ALWAYS,
        ..Faults::default()
    });
    rig.step(&controller("ops-a"), DesiredState::Running);
    rig.provider.set_faults(Faults::default());
    rig.clock.advance(controller("ops-a").lease_ms);
    let behind = rig.clock.now_ms() - HOUR;
    let next = rig.step_at(&controller("ops-b"), DesiredState::Running, behind);
    assert_eq!(next, settled(create(1)));
}

#[test]
fn waits_out_a_refusal_on_the_journals_time_though_this_clock_runs_ahead() {
    let mut rig = Rig::new(Faults {
        refused: ALWAYS,
        ..Faults::default()
    });
    let a = controller("ops-a");
    rig.step(&a, DesiredState::Running);
    rig.provider.set_faults(Faults::default());
    let ahead = rig.clock.now_ms() + HOUR;
    let next = rig.step_at(&a, DesiredState::Running, ahead);
    assert_eq!(
        next,
        Step::Planned(Decision::WaitUntil {
            at: At::from_ms(ahead + POLICY.shows_within_ms)
        })
    );
}

#[test]
fn keeps_an_ended_allocation_open_while_its_order_may_still_show_though_this_clock_runs_ahead() {
    let mut rig = Rig::new(Faults {
        late: ALWAYS,
        late_ms: 600_000,
        ..Faults::default()
    });
    let a = controller("ops-a");
    rig.step(&a, DesiredState::Running);
    let ahead = rig.clock.now_ms() + 2 * HOUR;
    let next = rig.step_at(&a, DesiredState::Ended, ahead);
    assert_eq!(
        next,
        Step::Planned(Decision::WaitUntil {
            at: At::from_ms(ahead + POLICY.first_wait_ms)
        })
    );
}

#[test]
fn tries_a_refused_order_again_as_a_new_attempt_after_the_wait() {
    let mut rig = Rig::new(Faults {
        refused: ALWAYS,
        ..Faults::default()
    });
    let a = controller("ops-a");
    rig.step(&a, DesiredState::Running);
    rig.provider.set_faults(Faults::default());
    assert!(matches!(
        rig.step(&a, DesiredState::Running),
        Step::Planned(Decision::WaitUntil { .. })
    ));
    rig.clock.advance(POLICY.shows_within_ms);
    let again = rig.step(&a, DesiredState::Running);
    assert!(matches!(again, Step::Sent { intent, .. } if intent == create(2)));
}

#[test]
fn sends_nothing_while_the_provider_cannot_be_asked() {
    let mut rig = Rig::new(Faults {
        unreachable: ALWAYS,
        ..Faults::default()
    });
    let step = rig.step(&controller("ops-a"), DesiredState::Running);
    assert!(matches!(step, Step::ProviderDown { .. }));
    assert_eq!(rig.provider.orders(&server()), 0);
}

#[test]
fn refuses_to_act_for_a_generation_that_moved() {
    let mut rig = Rig::new(Faults::default());
    retire(&mut rig.journal, &server());
    let step = rig.step(&controller("ops-a"), DesiredState::Running);
    assert_eq!(
        step,
        Step::Planned(Decision::StaleGeneration { current: Generation(2) })
    );
}

#[test]
fn ends_a_server_once_and_converges_when_it_is_gone() {
    let mut rig = Rig::new(Faults::default());
    let a = controller("ops-a");
    rig.step(&a, DesiredState::Running);
    rig.clock.advance(SETTLE_MS);
    let cancel = rig.step(&a, DesiredState::Ended);
    assert!(matches!(cancel, Step::Sent { intent, .. } if intent.kind == CommandKind::Cancel));
    assert_eq!(rig.step(&a, DesiredState::Ended), Step::Planned(Decision::Converged));
    rig.clock.advance(SETTLE_MS);
    assert_eq!(rig.step(&a, DesiredState::Ended), Step::Planned(Decision::Converged));
    assert_eq!(rig.provider.live(&server()), 0);
}

/// A rig whose server runs, for a controller to end with `faults` on the cancel.
fn running_then_ending(faults: Faults) -> (Rig, Controller, Step) {
    let mut rig = Rig::new(Faults::default());
    let a = controller("ops-a");
    rig.step(&a, DesiredState::Running);
    rig.clock.advance(SETTLE_MS);
    rig.provider.set_faults(faults);
    let sent = rig.step(&a, DesiredState::Ended);
    rig.provider.set_faults(Faults::default());
    (rig, a, sent)
}

// a provider ends a cancelled server at the end of its contract, not at once: the day it names is the cancel taken
#[test]
fn settles_a_cancel_whose_answer_was_lost_once_the_provider_names_the_day_it_ends() {
    let (mut rig, a, sent) = running_then_ending(Faults {
        lost_after: ALWAYS,
        ..Faults::default()
    });
    assert!(matches!(sent, Step::Sent { answer: Answer::Lost, ref intent, .. } if *intent == cancel(1)));
    rig.clock.advance(a.lease_ms);
    assert_eq!(rig.step(&a, DesiredState::Ended), settled(cancel(1)));
    assert_eq!(rig.step(&a, DesiredState::Ended), Step::Planned(Decision::Converged));
    assert_eq!(rig.provider.orders(&server()), 1);
}

#[test]
fn sends_a_lost_cancel_that_never_left_again_after_the_wait() {
    let (mut rig, a, sent) = running_then_ending(Faults {
        lost_before: ALWAYS,
        ..Faults::default()
    });
    assert!(matches!(
        sent,
        Step::Sent {
            answer: Answer::Lost,
            ..
        }
    ));
    rig.clock.advance(a.lease_ms);
    assert_eq!(rig.step(&a, DesiredState::Ended), never_left(cancel(1)));
    rig.clock.advance(POLICY.first_wait_ms);
    assert!(matches!(rig.step(&a, DesiredState::Ended), Step::Sent { intent, .. } if intent == cancel(2)));
}

#[test]
fn the_dry_run_s_provider_runs_a_cancelled_server_on_and_names_its_end_until_it_is_gone() {
    let (mut rig, _, _) = running_then_ending(Faults::default());
    let ending = Lookup::Server {
        reference: ProviderRef("fake-1".into()),
        status: ServerStatus::Running,
        ending: true,
    };
    assert_eq!(rig.provider.lookup(&server()), Ok(ending));
    rig.clock.advance(SETTLE_MS);
    assert_eq!(rig.provider.lookup(&server()), Ok(Lookup::Gone));
}

#[test]
fn the_dry_run_s_provider_runs_a_cancelled_server_on_for_as_long_as_it_is_told() {
    let clock = ManualClock::starting_at(START);
    let mut provider = FakeProvider::new(clock.clone(), 7, Faults::default(), SETTLE_MS).running_on_for(10 * SETTLE_MS);
    assert!(matches!(provider.send(&create(1)), Answer::Accepted(_)));
    clock.advance(SETTLE_MS);
    assert_eq!(provider.unending(&server()), 1);
    assert!(matches!(provider.send(&cancel(1)), Answer::Accepted(_)));
    clock.advance(10 * SETTLE_MS - 1);
    assert!(matches!(
        provider.lookup(&server()),
        Ok(Lookup::Server { ending: true, .. })
    ));
    assert_eq!((provider.live(&server()), provider.unending(&server())), (1, 0));
    clock.advance(1);
    assert_eq!(provider.lookup(&server()), Ok(Lookup::Gone));
    assert_eq!(provider.live(&server()), 0);
}

/// A server running for the controller that a person, or the provider, cancels where the controller does not.
fn cancelled_behind_its_back() -> (Rig, Controller) {
    let mut rig = Rig::new(Faults::default());
    let a = controller("ops-a");
    rig.step(&a, DesiredState::Running);
    rig.clock.advance(SETTLE_MS);
    assert!(matches!(rig.provider.send(&cancel(1)), Answer::Accepted(_)));
    (rig, a)
}

#[test]
fn hands_a_server_cancelled_behind_its_back_to_a_person_while_it_should_run() {
    let (mut rig, a) = cancelled_behind_its_back();
    assert_eq!(
        rig.step(&a, DesiredState::Running),
        Step::Planned(Decision::NeedsReview(ReviewReason::ServerEnding))
    );
}

#[test]
fn converges_on_a_server_cancelled_behind_its_back_without_cancelling_it_again() {
    let (mut rig, a) = cancelled_behind_its_back();
    assert_eq!(rig.step(&a, DesiredState::Ended), Step::Planned(Decision::Converged));
}

#[test]
fn never_orders_again_in_a_generation_whose_order_was_accepted() {
    let mut rig = Rig::new(Faults::default());
    let a = controller("ops-a");
    rig.step(&a, DesiredState::Running);
    rig.clock.advance(SETTLE_MS);
    rig.step(&a, DesiredState::Ended);
    rig.clock.advance(SETTLE_MS);
    let after = rig.step(&a, DesiredState::Running);
    assert!(matches!(after, Step::Planned(Decision::WaitUntil { .. })));
    assert_eq!(rig.provider.orders(&server()), 1);
}

/// A provider whose lookup finds two servers under one allocation, and that counts what it is sent.
struct TwoServers {
    sent: usize,
}

impl Provider for TwoServers {
    fn lookup(&mut self, _: &AllocationId) -> Result<Lookup, Unreachable> {
        Ok(Lookup::Several)
    }

    fn send(&mut self, _: &Intent) -> Answer {
        self.sent += 1;
        Answer::Refused
    }

    fn outcome(&mut self, _: &Intent) -> Result<Answer, Unreachable> {
        Err(Unreachable)
    }
}

#[test]
fn sends_nothing_and_asks_a_person_when_one_allocation_has_two_servers() {
    for state in [DesiredState::Running, DesiredState::Ended] {
        let clock = ManualClock::starting_at(START);
        let mut journal = MemoryJournal::new(clock.clone());
        journal.adopt(&server());
        let mut provider = TwoServers { sent: 0 };
        let desired = Desired {
            allocation: server(),
            generation: Generation(1),
            state,
        };
        let step = reconcile(
            &desired,
            &mut journal,
            &mut provider,
            &controller("a"),
            At::from_ms(START),
        );
        assert_eq!(step, Step::Planned(Decision::NeedsReview(ReviewReason::SeveralServers)));
        assert_eq!(provider.sent, 0);
    }
}

/// The kinds of call a step makes of its journal.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Call {
    Read,
    Reserve,
    Settle,
    Reclaim,
}

/// The rig's journal, but every call of one kind fails with one fault.
struct Failing<'a> {
    journal: &'a mut MemoryJournal,
    call: Call,
    fault: JournalFault,
}

impl Failing<'_> {
    fn fails(&self, call: Call) -> Result<(), JournalFault> {
        if self.call == call {
            Err(self.fault)
        } else {
            Ok(())
        }
    }
}

impl Journal for Failing<'_> {
    fn read(&mut self, allocation: &AllocationId) -> Result<Option<Snapshot<OnJournal>>, JournalFault> {
        self.fails(Call::Read)?;
        self.journal.read(allocation)
    }

    fn reserve(&mut self, intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<Reservation, JournalFault> {
        self.fails(Call::Reserve)?;
        self.journal.reserve(intent, holder, lease_ms)
    }

    fn settle(&mut self, ticket: Ticket, outcome: Settle) -> Result<bool, JournalFault> {
        self.fails(Call::Settle)?;
        self.journal.settle(ticket, outcome)
    }

    fn reclaim(&mut self, intent_id: u64, holder: &Holder, lease_ms: u64) -> Result<Option<Ticket>, JournalFault> {
        self.fails(Call::Reclaim)?;
        self.journal.reclaim(intent_id, holder, lease_ms)
    }
}

impl Rig {
    fn step_failing(&mut self, who: &Controller, call: Call, fault: JournalFault) -> Step {
        let desired = Desired {
            allocation: server(),
            generation: Generation(1),
            state: DesiredState::Running,
        };
        let mut journal = Failing {
            journal: &mut self.journal,
            call,
            fault,
        };
        let now = At::from_ms(self.clock.now_ms());
        reconcile(&desired, &mut journal, &mut self.provider, who, now)
    }
}

/// Each way a step reaches its journal, and the fault it hands on when that call fails: an operator reads why in the
/// step's line, so no call's fault may be lost on the way.
#[test]
fn hands_on_why_its_journal_did_not_answer_from_every_call_it_makes() {
    let (a, b) = (controller("ops-a"), controller("ops-b"));
    let lost_after = Faults {
        lost_after: ALWAYS,
        ..Faults::default()
    };
    let refused = JournalFault::Refused("the journal refused a value outside its rules");
    // the read; the reservation; the outcome of a command just sent
    let mut rig = Rig::new(Faults::default());
    let fault = JournalFault::Unavailable(Unanswered::Connect);
    assert_eq!(rig.step_failing(&a, Call::Read, fault), Step::JournalDown(fault));
    let fault = JournalFault::Unavailable(Unanswered::LockLimit);
    assert_eq!(rig.step_failing(&a, Call::Reserve, fault), Step::JournalDown(fault));
    let fault = JournalFault::Unavailable(Unanswered::StatementLimit);
    assert!(matches!(
        rig.step_failing(&a, Call::Settle, fault),
        Step::Sent { written: Written::JournalDown(written), .. } if written == fault
    ));
    // the outcome of an order whose answer was lost, asked about once its lease ended
    let mut rig = Rig::new(lost_after);
    rig.step(&a, DesiredState::Running);
    rig.provider.set_faults(Faults::default());
    rig.clock.advance(a.lease_ms);
    assert_eq!(rig.step_failing(&a, Call::Settle, refused), Step::JournalDown(refused));
    // the claim on an order whose holder's lease ended
    let mut rig = Rig::new(lost_after);
    rig.step(&a, DesiredState::Running);
    rig.provider.set_faults(Faults::default());
    rig.clock.advance(a.lease_ms);
    let fault = JournalFault::Unavailable(Unanswered::CallLimit);
    assert_eq!(rig.step_failing(&b, Call::Reclaim, fault), Step::JournalDown(fault));
    // the outcome of an order that never left, whose holder wrote nothing before its lease ended
    let mut rig = Rig::new(Faults {
        lost_before: ALWAYS,
        ..Faults::default()
    });
    let down = JournalFault::Unavailable(Unanswered::Connect);
    assert!(matches!(
        rig.step_failing(&a, Call::Settle, down),
        Step::Sent {
            answer: Answer::Lost,
            written: Written::JournalDown(_),
            ..
        }
    ));
    rig.clock.advance(a.lease_ms);
    let fault = JournalFault::Unavailable(Unanswered::Lost);
    assert_eq!(rig.step_failing(&b, Call::Settle, fault), Step::JournalDown(fault));
}
