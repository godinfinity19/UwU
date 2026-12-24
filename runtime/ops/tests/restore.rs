//! A server's return to the company (ADR-209): its reinstall, the one command that wipes a server, sent once after its
//! owner's approval, on the dry run's adapters. Its answer may be lost, its provider down or refusing, its controller
//! gone, and its owner may change their mind; no server is wiped twice, and none its owner took back.

mod persons;
mod returning;

use returning::{approve_return, moved};
use uwu_ops::{
    reconcile, restore, AllocationId, Answer, At, Authorities, Authority, AuthorityMoved, CommandKind, Controller,
    Decision, Desired, DesiredState, Event, FakeProvider, Faults, Generation, Handover, Holder, HostSeen, Intent,
    Journal, Lookup, ManualClock, MemoryJournal, Outcome, Policy, Provider, ProviderRef, Reservation, RestoreStep,
    ReviewReason, Stage, Step, Unreachable, Written,
};

const START: u64 = 1_797_750_000_000;
const SETTLE_MS: u64 = 180_000;
const LEASE: u64 = 120_000;
const MINUTE: u64 = 60_000;
const ALWAYS: u32 = 1_000;
const POLICY: Policy = Policy {
    max_attempts: 3,
    first_wait_ms: MINUTE,
    longest_wait_ms: 3_600_000,
    order_shows_within_ms: 3_600_000,
};

struct Rig {
    clock: ManualClock,
    journal: MemoryJournal,
    provider: FakeProvider,
}

impl Rig {
    /// A server that runs at its provider and whose owner approved its return.
    fn new() -> Self {
        let clock = ManualClock::starting_at(START);
        let mut journal = MemoryJournal::new(clock.clone());
        journal.adopt(&server());
        let mut rig = Rig {
            provider: FakeProvider::new(clock.clone(), 7, Faults::default(), SETTLE_MS),
            clock,
            journal,
        };
        assert!(matches!(rig.keep_running(Generation(1)), Step::Sent { .. }));
        rig.clock.advance(SETTLE_MS);
        assert_eq!(rig.keep_running(Generation(1)), Step::Planned(Decision::Converged));
        approve_return(&mut rig.journal, &server());
        rig
    }

    /// One step of the return, by the controller `name`, on the server as its list would read it now.
    fn step_by(&mut self, name: &str) -> RestoreStep {
        let listed = Handover {
            allocation: server(),
            authority: self.stands(),
            reported: None,
        };
        self.step_on(name, &listed)
    }

    fn step(&mut self) -> RestoreStep {
        self.step_by("ops-a")
    }

    /// One step on the server as an earlier read listed it.
    fn step_on(&mut self, name: &str, listed: &Handover) -> RestoreStep {
        let now = At::from_ms(self.clock.now_ms());
        restore(listed, &mut self.journal, &mut self.provider, &controller(name), now)
    }

    /// The desired-state runner's own step on the same server.
    fn keep_running(&mut self, generation: Generation) -> Step {
        let desired = Desired {
            allocation: server(),
            generation,
            state: DesiredState::Running,
        };
        let now = At::from_ms(self.clock.now_ms());
        reconcile(
            &desired,
            &mut self.journal,
            &mut self.provider,
            &controller("ops-a"),
            now,
        )
    }

    fn stands(&mut self) -> Authority {
        match self.journal.authority(&server()) {
            Ok(Some(authority)) => authority,
            other => panic!("{other:?}"),
        }
    }

    /// The generations whose reinstall the provider did, in order.
    fn wiped(&self) -> Vec<Generation> {
        self.provider.reinstalls(&server())
    }
}

fn server() -> AllocationId {
    AllocationId("server-1".into())
}

fn controller(name: &str) -> Controller {
    Controller {
        holder: Holder(name.into()),
        policy: POLICY,
        lease_ms: LEASE,
    }
}

/// The server's `attempt`-th reinstall of `generation`: 3 on its first return.
fn reinstall(generation: u64, attempt: u32) -> Intent {
    Intent {
        allocation: server(),
        generation: Generation(generation),
        kind: CommandKind::Reinstall,
        attempt,
    }
}

fn sent(attempt: u32, answer: Answer) -> RestoreStep {
    RestoreStep::Reinstall(Step::Sent {
        intent: reinstall(3, attempt),
        answer,
        written: Written::Yes,
    })
}

fn settled(attempt: u32, outcome: Outcome) -> RestoreStep {
    RestoreStep::Reinstall(Step::Settled {
        intent: reinstall(3, attempt),
        outcome,
    })
}

fn began(answer: AuthorityMoved) -> RestoreStep {
    RestoreStep::Asked(Event::ReinstallSubmitted, answer)
}

fn its_server() -> ProviderRef {
    ProviderRef("fake-1".into())
}

#[test]
fn reinstalls_a_server_once_its_owner_approved_its_return_and_begins_the_rebuild() {
    let mut rig = Rig::new();
    let approved = rig.stands();
    assert_eq!(
        (approved.stage, approved.generation),
        (Stage::RestoreApproved, Generation(3))
    );

    assert_eq!(rig.step(), sent(1, Answer::Accepted(its_server())));
    let rebuilding = Authority {
        stage: Stage::Rebuilding,
        revision: approved.revision + 1,
        ..approved
    };
    assert_eq!(rig.step(), began(AuthorityMoved::Moved(rebuilding)));

    assert_eq!(rig.wiped(), [Generation(3)]);
}

#[test]
fn asks_the_provider_what_became_of_a_lost_reinstall_once_its_lease_ended() {
    let mut rig = Rig::new();
    rig.provider.set_faults(Faults {
        lost_after: ALWAYS,
        ..Faults::default()
    });
    assert_eq!(rig.step(), sent(1, Answer::Lost));

    // whoever sent it may still be sending it
    let until = At::from_ms(rig.clock.now_ms() + LEASE);
    assert_eq!(rig.step(), RestoreStep::Reinstall(Step::Occupied { until }));
    rig.clock.advance(LEASE);

    assert_eq!(rig.step_by("ops-b"), settled(1, Outcome::Accepted));
    assert!(matches!(
        rig.step(),
        RestoreStep::Asked(
            Event::ReinstallSubmitted,
            AuthorityMoved::Moved(Authority {
                stage: Stage::Rebuilding,
                ..
            })
        )
    ));
    assert_eq!(rig.wiped(), [Generation(3)]);
}

#[test]
fn sends_a_reinstall_again_only_once_the_provider_says_the_first_never_reached_it() {
    let mut rig = Rig::new();
    rig.provider.set_faults(Faults {
        lost_before: ALWAYS,
        ..Faults::default()
    });
    assert_eq!(rig.step(), sent(1, Answer::Lost));
    rig.provider.set_faults(Faults::default());
    rig.clock.advance(LEASE);

    assert_eq!(rig.step(), settled(1, Outcome::Refused));
    let at = At::from_ms(rig.clock.now_ms() + MINUTE);
    assert_eq!(
        rig.step(),
        RestoreStep::Reinstall(Step::Planned(Decision::WaitUntil { at }))
    );
    rig.clock.advance(MINUTE);
    assert_eq!(rig.step(), sent(2, Answer::Accepted(its_server())));
    assert_eq!(rig.wiped(), [Generation(3)]);
}

/// A provider whose record never names the reinstall it was handed, or that cannot be asked, and that counts what
/// reaches it.
struct Speechless {
    says: Result<Answer, Unreachable>,
    sends: usize,
    /// When it was asked what became of the reinstall.
    asked_at: Vec<u64>,
    clock: ManualClock,
}

impl Provider for Speechless {
    fn lookup(&mut self, _: &AllocationId) -> Result<Lookup, Unreachable> {
        panic!("a return looks nothing up: no server says that it was reinstalled")
    }

    fn send(&mut self, _: &Intent) -> Answer {
        self.sends += 1;
        Answer::Lost
    }

    fn outcome(&mut self, _: &Intent) -> Result<Answer, Unreachable> {
        self.asked_at.push(self.clock.now_ms());
        self.says.clone()
    }
}

impl Speechless {
    fn saying(says: Result<Answer, Unreachable>, clock: &ManualClock) -> Self {
        Speechless {
            says,
            sends: 0,
            asked_at: Vec::new(),
            clock: clock.clone(),
        }
    }
}

/// The steps of a day of a return, one a minute, at a provider that answers `says`.
fn a_day_of(says: Result<Answer, Unreachable>) -> (Vec<RestoreStep>, Speechless, Rig) {
    let mut rig = Rig::new();
    let mut provider = Speechless::saying(says, &rig.clock);
    let listed = Handover {
        allocation: server(),
        authority: rig.stands(),
        reported: None,
    };
    let steps = (0..24 * 60)
        .map(|_| {
            let now = At::from_ms(rig.clock.now_ms());
            let step = restore(&listed, &mut rig.journal, &mut provider, &controller("ops-a"), now);
            rig.clock.advance(MINUTE);
            step
        })
        .collect();
    (steps, provider, rig)
}

#[test]
fn never_resends_a_reinstall_nobody_can_speak_for_and_asks_about_it_less_and_less_often() {
    let (steps, provider, mut rig) = a_day_of(Ok(Answer::Lost));

    let review = RestoreStep::Reinstall(Step::Planned(Decision::NeedsReview(ReviewReason::UnknownOutcome(
        CommandKind::Reinstall,
    ))));
    assert_eq!(provider.sends, 1);
    // every answer goes to a person, and between two the server only waits
    assert_eq!(
        steps.iter().filter(|step| **step == review).count(),
        provider.asked_at.len()
    );
    let waits: Vec<u64> = provider.asked_at.windows(2).map(|w| w[1] - w[0]).collect();
    assert_eq!(waits[..5], [2, 2, 4, 8, 15].map(|minutes| minutes * MINUTE));
    assert!(waits[5..].iter().all(|wait| *wait == 15 * MINUTE), "{waits:?}");
    assert_eq!(rig.stands().stage, Stage::RestoreApproved);
}

/// The host brought the token only its reinstall carried, so the server was wiped, whatever its provider says or cannot
/// say of it.
#[test]
fn takes_the_new_hosts_word_that_the_reinstall_ran_over_the_providers() {
    for says in [Ok(Answer::Lost), Ok(Answer::Refused), Err(Unreachable)] {
        let mut rig = Rig::new();
        let mut provider = Speechless::saying(says.clone(), &rig.clock);
        let mut step = |rig: &mut Rig| {
            let listed = Handover {
                allocation: server(),
                authority: rig.stands(),
                reported: None,
            };
            let now = At::from_ms(rig.clock.now_ms());
            restore(&listed, &mut rig.journal, &mut provider, &controller("ops-a"), now)
        };
        assert_eq!(step(&mut rig), sent(1, Answer::Lost));
        assert_eq!(rig.journal.host_asks(&server()), Some(HostSeen::Heard));

        // whoever sent it may still be sending it
        assert!(matches!(step(&mut rig), RestoreStep::Reinstall(Step::Occupied { .. })));
        rig.clock.advance(LEASE);
        assert_eq!(step(&mut rig), settled(1, Outcome::Accepted), "{says:?}");
        assert!(matches!(
            step(&mut rig),
            RestoreStep::Asked(Event::ReinstallSubmitted, AuthorityMoved::Moved(_))
        ));
        assert_eq!((provider.sends, provider.asked_at.len()), (1, 0));
    }
}

#[test]
fn settles_nothing_while_the_provider_cannot_be_asked() {
    let (steps, provider, mut rig) = a_day_of(Err(Unreachable));

    assert_eq!(provider.sends, 1);
    let down = |step: &&RestoreStep| matches!(step, RestoreStep::Reinstall(Step::ProviderDown { .. }));
    assert_eq!(steps.iter().filter(down).count(), provider.asked_at.len());
    assert!(provider.asked_at.len() > 90, "{}", provider.asked_at.len());
    // what is still open holds the way back to the customer: the server may have been wiped
    let approved = rig.stands();
    assert_eq!(
        rig.journal.person_moves(&server(), approved.revision, Event::Cancel),
        AuthorityMoved::Unsettled
    );
}

#[test]
fn takes_over_from_a_controller_that_vanished_and_learns_whether_it_had_sent() {
    let mut rig = Rig::new();
    let vanished = Holder("ops-gone".into());
    let reserved = rig.journal.reserve(&reinstall(3, 1), &vanished, LEASE);
    assert!(matches!(reserved, Ok(Reservation::Reserved(_))), "{reserved:?}");

    let until = At::from_ms(rig.clock.now_ms() + LEASE);
    assert_eq!(rig.step(), RestoreStep::Reinstall(Step::Occupied { until }));
    rig.clock.advance(LEASE);
    assert_eq!(rig.step(), settled(1, Outcome::Refused));
    rig.clock.advance(MINUTE);
    assert_eq!(rig.step(), sent(2, Answer::Accepted(its_server())));
    assert_eq!(rig.wiped(), [Generation(3)]);
}

#[test]
fn lets_one_of_two_controllers_begin_the_rebuild_of_one_wipe() {
    let mut rig = Rig::new();
    let listed = Handover {
        allocation: server(),
        authority: rig.stands(),
        reported: None,
    };

    assert_eq!(rig.step_on("ops-a", &listed), sent(1, Answer::Accepted(its_server())));
    assert!(matches!(
        rig.step_on("ops-b", &listed),
        RestoreStep::Asked(Event::ReinstallSubmitted, AuthorityMoved::Moved(_))
    ));
    // the first controller still holds the server as it read it before the rebuild began
    assert_eq!(rig.step_on("ops-a", &listed), began(AuthorityMoved::Stale));
    assert_eq!(rig.wiped(), [Generation(3)]);
}

#[test]
fn wipes_nothing_for_an_owner_who_took_the_server_back_before_the_reinstall() {
    let mut rig = Rig::new();
    let listed = Handover {
        allocation: server(),
        authority: rig.stands(),
        reported: None,
    };
    let kept = moved(&mut rig.journal, &server(), Event::Cancel);
    assert_eq!((kept.stage, kept.generation), (Stage::SelfManaged, Generation(4)));

    let refused = RestoreStep::Reinstall(Step::Held {
        intent: reinstall(3, 1),
        reservation: Reservation::Stale,
    });
    assert_eq!(rig.step_on("ops-a", &listed), refused);
    // nor once they approve another return: that one is asked for under its own generation
    moved(&mut rig.journal, &server(), Event::ApproveRestore);
    assert_eq!(rig.step_on("ops-a", &listed), refused);
    assert_eq!(rig.wiped(), []);
    assert!(matches!(rig.step(), RestoreStep::Reinstall(Step::Sent { .. })));
    assert_eq!(rig.wiped(), [Generation(4)]);
}

#[test]
fn leaves_a_return_whose_every_attempt_was_refused_to_a_person_until_it_is_approved_again() {
    let mut rig = Rig::new();
    rig.provider.set_faults(Faults {
        refused: ALWAYS,
        ..Faults::default()
    });
    for attempt in 1..=POLICY.max_attempts {
        assert_eq!(rig.step(), sent(attempt, Answer::Refused));
        rig.clock.advance(POLICY.longest_wait_ms);
    }

    let spent = Decision::NeedsReview(ReviewReason::AttemptsSpent(CommandKind::Reinstall));
    assert_eq!(rig.step(), RestoreStep::Reinstall(Step::Planned(spent)));
    rig.provider.set_faults(Faults::default());
    moved(&mut rig.journal, &server(), Event::Cancel);
    moved(&mut rig.journal, &server(), Event::ApproveRestore);
    assert!(matches!(rig.step(), RestoreStep::Reinstall(Step::Sent { .. })));
    assert_eq!(rig.wiped(), [Generation(4)]);
}

#[test]
fn waits_for_another_command_on_the_server_without_asking_about_it() {
    let mut rig = Rig::new();
    let ending = Intent {
        kind: CommandKind::Cancel,
        ..reinstall(3, 1)
    };
    let reserved = rig.journal.reserve(&ending, &Holder("ops-b".into()), LEASE);
    assert!(matches!(reserved, Ok(Reservation::Reserved(_))), "{reserved:?}");

    let until = At::from_ms(rig.clock.now_ms() + LEASE);
    assert_eq!(rig.step(), RestoreStep::Reinstall(Step::Occupied { until }));
    // its own lease over, it is the desired state's to settle, by a lookup
    rig.clock.advance(LEASE);
    let until = At::from_ms(rig.clock.now_ms() + MINUTE);
    assert_eq!(rig.step(), RestoreStep::Reinstall(Step::Occupied { until }));
    assert_eq!(rig.wiped(), []);
}

#[test]
fn a_desired_state_leaves_a_reinstall_in_flight_to_the_return() {
    let mut rig = Rig::new();
    rig.provider.set_faults(Faults {
        lost_after: ALWAYS,
        ..Faults::default()
    });
    assert_eq!(rig.step(), sent(1, Answer::Lost));

    let until = At::from_ms(rig.clock.now_ms() + LEASE);
    assert_eq!(rig.keep_running(Generation(3)), Step::Occupied { until });
    // a server that runs says nothing of whether it was wiped, and no lookup is asked to
    rig.clock.advance(LEASE);
    rig.provider.set_faults(Faults {
        unreachable: ALWAYS,
        ..Faults::default()
    });
    let until = At::from_ms(rig.clock.now_ms() + MINUTE);
    assert_eq!(rig.keep_running(Generation(3)), Step::Occupied { until });
}
