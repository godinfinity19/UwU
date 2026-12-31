//! The lane that steps every server on its way back to the company (ADR-209): a page of them a round, a few steps each
//! round, and a server that can only wait takes no place from one that can move.

mod persons;
mod returning;

use std::ops::ControlFlow;

use returning::{approve_return, moved, rebuild_begun};
use uwu_ops::{
    AllocationId, Answer, At, Authorities, BadPace, CommandKind, Controller, Decision, Event, FakeProvider, Faults,
    Generation, Holder, HostSeen, Intent, Journal, ManualClock, MemoryJournal, Policy, Provider, Reservation,
    RestoreStep, RestoreTick, Restorer, ReviewReason, Stage, Step, Stop,
};

const START: u64 = 1_797_750_000_000;
const MINUTE: u64 = 60_000;
const ALWAYS: u32 = 1_000;
const POLICY: Policy = Policy {
    max_attempts: 2,
    max_orders: 2,
    first_wait_ms: MINUTE,
    longest_wait_ms: 60 * MINUTE,
    shows_within_ms: 60 * MINUTE,
};
const PAGE: usize = 100;
const STEPS: usize = 5;

struct World {
    clock: ManualClock,
    journal: MemoryJournal,
    provider: FakeProvider,
    restorer: Restorer,
}

impl World {
    fn new() -> Self {
        let clock = ManualClock::starting_at(START);
        World {
            journal: MemoryJournal::new(clock.clone()),
            provider: FakeProvider::new(clock.clone(), 7, Faults::default(), MINUTE),
            restorer: restorer(PAGE, STEPS).unwrap_or_else(|pace| panic!("{pace:?}")),
            clock,
        }
    }

    /// Servers `name-01` to `name-<count>`, each running at the provider and its owner's return approved.
    fn returning(&mut self, name: &str, count: usize) -> Vec<AllocationId> {
        (1..=count)
            .map(|n| {
                let server = self.running(&format!("{name}-{n:02}"));
                approve_return(&mut self.journal, &server);
                server
            })
            .collect()
    }

    /// Servers on their way back that wait for a cancel another controller holds.
    fn held(&mut self, name: &str, count: usize) {
        for server in self.returning(name, count) {
            let cancel = Intent {
                allocation: server,
                generation: Generation(3),
                kind: CommandKind::Cancel,
                attempt: 1,
            };
            let held = self.journal.reserve(&cancel, &Holder("ops-b".into()), 15 * MINUTE);
            assert!(matches!(held, Ok(Reservation::Reserved(_))), "{held:?}");
        }
    }

    /// A managed server the provider made.
    fn running(&mut self, name: &str) -> AllocationId {
        let server = AllocationId(name.into());
        self.journal.adopt(&server);
        let order = Intent {
            allocation: server.clone(),
            generation: Generation(1),
            kind: CommandKind::Create,
            attempt: 1,
        };
        assert!(matches!(self.provider.send(&order), Answer::Accepted(_)));
        server
    }

    fn round(&mut self) -> RestoreTick {
        let clock = self.clock.clone();
        let now = || At::from_ms(clock.now_ms());
        self.restorer.tick(
            &mut self.journal,
            &mut self.provider,
            now,
            |_| ControlFlow::Continue(()),
        )
    }

    /// Rounds a minute apart.
    fn rounds(&mut self, count: usize) -> Vec<RestoreTick> {
        (0..count)
            .map(|_| {
                let round = self.round();
                self.clock.advance(MINUTE);
                round
            })
            .collect()
    }

    fn stage(&mut self, server: &AllocationId) -> Stage {
        match self.journal.authority(server) {
            Ok(Some(authority)) => authority.stage,
            other => panic!("{server:?}: {other:?}"),
        }
    }
}

fn restorer(page: usize, steps: usize) -> Result<Restorer, BadPace> {
    let me = Controller {
        holder: Holder("ops-a".into()),
        policy: POLICY,
        lease_ms: 2 * MINUTE,
    };
    Restorer::new(me, page, steps)
}

fn stepped(round: &RestoreTick) -> Vec<&str> {
    round
        .steps
        .iter()
        .map(|returning| returning.handover.allocation.0.as_str())
        .collect()
}

#[test]
fn reinstalls_each_server_whose_return_was_approved_and_touches_no_other() {
    let mut world = World::new();
    let back = world.returning("back", 1).remove(0);
    let managed = world.running("managed");
    let leaving = world.running("leaving");
    moved(&mut world.journal, &leaving, Event::RequestHandover);

    let rounds = world.rounds(3);

    assert_eq!(stepped(&rounds[0]), ["back-01"]);
    assert_eq!(stepped(&rounds[1]), ["back-01"]);
    // its new host has not shown itself, which takes no step
    assert_eq!((rounds[2].listed, rounds[2].steps.len()), (1, 0));
    assert_eq!(world.stage(&back), Stage::Rebuilding);
    assert_eq!(world.provider.reinstalls(&back), [Generation(3)]);
    assert!(world.provider.reinstalls(&managed).is_empty() && world.provider.reinstalls(&leaving).is_empty());
}

#[test]
fn brings_a_server_whose_new_host_shows_itself_back_to_its_owner() {
    let mut world = World::new();
    let back = world.returning("back", 1).remove(0);
    world.rounds(3);

    assert_eq!(world.journal.host_asks(&back), Some(HostSeen::Heard));
    world.rounds(1);
    assert_eq!(world.stage(&back), Stage::Verifying);
    assert_eq!(world.journal.host_asks(&back), Some(HostSeen::LetIn));
    world.rounds(1);

    // paused, and off the lane: only its owner resumes it
    assert_eq!(world.stage(&back), Stage::ReadyPaused);
    assert_eq!(world.rounds(1)[0].listed, 0);
    assert_eq!(world.provider.reinstalls(&back), [Generation(3)]);
}

#[test]
fn servers_whose_new_hosts_are_awaited_take_no_place_from_one_that_can_move() {
    let mut world = World::new();
    for n in 1..=20 {
        rebuild_begun(&mut world.journal, &AllocationId(format!("a-awaited-{n:02}")));
    }
    let good = world.returning("z-good", 1).remove(0);

    let round = world.round();

    assert_eq!((round.listed, stepped(&round)), (21, vec!["z-good-01"]));
    assert_eq!(world.provider.reinstalls(&good), [Generation(3)]);
}

#[test]
fn asks_the_provider_of_a_server_not_ready_yet_no_more_than_once_a_minute() {
    let mut world = World::new();
    let back = world.returning("back", 1).remove(0);
    // its provider says that it installs for a minute from its reinstall on
    world.round();
    world.round();
    assert_eq!(world.journal.host_asks(&back), Some(HostSeen::Heard));

    let asked = world.round();
    assert!(
        matches!(asked.steps[0].step, RestoreStep::HostUnready { .. }),
        "{asked:?}"
    );
    world.clock.advance(MINUTE / 2);
    assert_eq!(world.round().steps, []);
    world.clock.advance(MINUTE / 2);
    world.round();
    assert_eq!(world.stage(&back), Stage::Verifying);
}

#[test]
fn takes_a_few_steps_a_round_and_comes_to_every_server() {
    let mut world = World::new();
    let servers = world.returning("back", 12);

    let rounds = world.rounds(8);

    assert!(rounds.iter().all(|round| round.steps.len() <= STEPS));
    assert_eq!(rounds[0].stop, Some(Stop::Paced));
    for server in &servers {
        assert_eq!(world.provider.reinstalls(server), [Generation(3)], "{server:?}");
        assert_eq!(world.stage(server), Stage::Rebuilding, "{server:?}");
    }
}

#[test]
fn a_server_that_can_only_wait_takes_no_place_from_one_that_can_move() {
    let mut world = World::new();
    // every attempt of these was refused, and only their owners can ask again
    world.returning("a-spent", 20);
    world.provider.set_faults(Faults {
        refused: ALWAYS,
        ..Faults::default()
    });
    world.rounds(20);
    world.provider.set_faults(Faults::default());
    world.held("b-held", 20);
    world.rounds(8);
    let head = world.rounds(1).remove(0);
    assert_eq!((head.listed, head.steps.len()), (40, 0));

    let good = world.returning("z-good", 1).remove(0);
    world.rounds(1);

    assert_eq!(world.provider.reinstalls(&good), [Generation(3)]);
}

#[test]
fn reads_on_past_a_whole_page_of_servers_that_can_only_wait() {
    let mut world = World::new();
    world.restorer = restorer(3, STEPS).unwrap_or_else(|pace| panic!("{pace:?}"));
    world.held("a-held", 6);
    // two rounds find that they wait, and the third passes the first page over
    world.rounds(3);

    let good = world.returning("z-good", 1).remove(0);
    let rounds = world.rounds(2);

    let steps: Vec<usize> = rounds.iter().map(|round| round.steps.len()).collect();
    assert_eq!(steps, [0, 1]);
    assert_eq!(world.provider.reinstalls(&good), [Generation(3)]);
}

#[test]
fn says_that_a_person_is_needed_once_an_hour_and_not_once_a_minute() {
    let mut world = World::new();
    let server = world.returning("back", 1).remove(0);
    world.provider.set_faults(Faults {
        refused: ALWAYS,
        ..Faults::default()
    });
    world.rounds(5);

    let spent = RestoreStep::Reinstall(Step::Planned(Decision::NeedsReview(ReviewReason::AttemptsSpent(
        CommandKind::Reinstall,
    ))));
    let said = |rounds: &[RestoreTick]| {
        let steps = rounds.iter().flat_map(|round| &round.steps);
        steps.filter(|returning| returning.step == spent).count()
    };
    assert_eq!(said(&world.rounds(120)), 2);

    // the owner took it back and approved it again: it is not the server the lane said that of
    moved(&mut world.journal, &server, Event::Cancel);
    moved(&mut world.journal, &server, Event::ApproveRestore);
    world.provider.set_faults(Faults::default());
    world.rounds(1);
    assert_eq!(world.provider.reinstalls(&server), [Generation(4)]);
}

/// The gateway turns every wipe down until wipes are opened there: the approved return stands meanwhile, asked for ever
/// more rarely, and its first reinstall is the one that is made.
#[test]
fn asks_for_a_reinstall_turned_down_before_it_left_until_it_is_taken() {
    let mut world = World::new();
    let server = world.returning("back", 1).remove(0);
    world.provider.set_faults(Faults {
        turned_down: ALWAYS,
        ..Faults::default()
    });

    let asked: Vec<usize> = world
        .rounds(250)
        .iter()
        .enumerate()
        .filter(|(_, round)| !round.steps.is_empty())
        .map(|(minute, _)| minute)
        .collect();
    assert_eq!(asked, [0, 1, 3, 7, 15, 31, 63, 123, 183, 243]);

    world.provider.set_faults(Faults::default());
    world.rounds(60);
    assert_eq!(world.provider.reinstalls(&server), [Generation(3)]);
}

#[test]
fn ends_a_round_when_the_door_does_not_answer_for_three_servers_in_a_row() {
    let mut world = World::new();
    world.returning("back", 5);
    world.provider.set_faults(Faults {
        lost_after: ALWAYS,
        ..Faults::default()
    });
    world.rounds(1);
    world.provider.set_faults(Faults {
        unreachable: ALWAYS,
        ..Faults::default()
    });
    world.clock.advance(2 * MINUTE);

    let round = world.round();

    assert_eq!((round.steps.len(), round.stop), (3, Some(Stop::FaultsInARow)));
}

#[test]
fn a_lane_that_could_never_step_is_refused() {
    assert!(restorer(0, STEPS).is_err() && restorer(PAGE, 0).is_err());
}
