//! The check of a rebuilt server (ADR-220): the provider took its reinstall, and the server is verified, then restored,
//! only on what the journal saw of the host that reinstall installed, with the provider's word beside it. A host that
//! never shows goes to a person, and a provider that does not answer proves nothing either way.

mod persons;
mod returning;

use returning::{moved, rebuild_begun};
use uwu_ops::{
    restore, AllocationId, Answer, At, Authorities, Authority, AuthorityMoved, Controller, Cursor, Event, Handover,
    Holder, HostSeen, Intent, Lookup, ManualClock, MemoryJournal, Offered, OnController, Policy, Provider, ProviderRef,
    ReleaseEnded, ReleaseReserved, Releases, RestoreStep, ServerStatus, SignedRelease, Stage, Step, Unreachable,
};

const START: u64 = 1_797_750_000_000;
const MINUTE: u64 = 60_000;
const LIMIT: u64 = 180 * MINUTE;
const POLICY: Policy = Policy {
    max_attempts: 3,
    max_orders: 2,
    first_wait_ms: MINUTE,
    longest_wait_ms: 60 * MINUTE,
    shows_within_ms: 60 * MINUTE,
};

/// A provider that says one thing of the server, and counts how often it was asked. The check commands nothing.
struct Witness {
    says: Result<Lookup, Unreachable>,
    asked: usize,
}

impl Provider for Witness {
    fn lookup(&mut self, allocation: &AllocationId) -> Result<Lookup, Unreachable> {
        assert_eq!(*allocation, server());
        self.asked += 1;
        self.says.clone()
    }

    fn send(&mut self, intent: &Intent) -> Answer {
        panic!("a rebuilt server is sent {intent:?}")
    }

    fn outcome(&mut self, reinstall: &Intent) -> Result<Answer, Unreachable> {
        panic!("the journal already holds what became of {reinstall:?}")
    }
}

struct Rig {
    clock: ManualClock,
    journal: MemoryJournal,
    provider: Witness,
}

impl Rig {
    /// A server its provider just reinstalled, and whose one server the provider says it runs.
    fn new() -> Self {
        let clock = ManualClock::starting_at(START);
        let mut journal = MemoryJournal::new(clock.clone());
        rebuild_begun(&mut journal, &server());
        Rig {
            clock,
            journal,
            provider: Witness {
                says: Ok(one_server(ServerStatus::Running, false)),
                asked: 0,
            },
        }
    }

    /// The same server with its rebuild verified, its new host still to be let in.
    fn verifying() -> Self {
        let mut rig = Rig::new();
        rig.host_asks(HostSeen::Heard);
        moved(&mut rig.journal, &server(), Event::ReinstallVerified);
        rig
    }

    fn host_asks(&mut self, told: HostSeen) {
        assert_eq!(self.journal.host_asks(&server()), Some(told));
    }

    fn stands(&mut self) -> Authority {
        match self.journal.authority(&server()) {
            Ok(Some(authority)) => authority,
            other => panic!("{other:?}"),
        }
    }

    fn step(&mut self) -> RestoreStep {
        let listed = Handover {
            allocation: server(),
            authority: self.stands(),
            reported: None,
        };
        self.step_on(&listed)
    }

    fn step_on(&mut self, listed: &Handover) -> RestoreStep {
        let me = Controller {
            holder: Holder("ops-a".into()),
            policy: POLICY,
            lease_ms: 2 * MINUTE,
        };
        let now = At::from_ms(self.clock.now_ms());
        restore(listed, &mut self.journal, &mut self.provider, &me, now)
    }

    /// The step moves the server by `event`, to `stage`.
    fn moves(&mut self, event: Event, stage: Stage) {
        let before = self.stands();
        let after = Authority {
            stage,
            generation: before.generation,
            revision: before.revision + 1,
        };
        assert_eq!(self.step(), RestoreStep::Asked(event, AuthorityMoved::Moved(after)));
        assert_eq!(self.stands(), after);
    }

    fn in_a_minute(&self) -> At<OnController> {
        At::from_ms(self.clock.now_ms() + MINUTE)
    }
}

fn server() -> AllocationId {
    AllocationId("server-1".into())
}

fn one_server(status: ServerStatus, ending: bool) -> Lookup {
    Lookup::Server {
        reference: ProviderRef("9002".into()),
        status,
        ending,
    }
}

/// Everything a provider can say of a server but that it runs one, for good.
fn not_yet() -> Vec<Lookup> {
    let mut said = vec![
        Lookup::Nothing,
        Lookup::Several,
        one_server(ServerStatus::Running, true),
    ];
    said.extend(
        [
            ServerStatus::Provisioning,
            ServerStatus::Stopped,
            ServerStatus::NeedsAction,
            ServerStatus::Failed,
            ServerStatus::Unknown,
        ]
        .map(|status| one_server(status, false)),
    );
    said
}

#[test]
fn brings_a_rebuilt_server_back_to_its_owner_as_its_new_host_shows_itself() {
    let mut rig = Rig::new();
    // the provider shows a server running, which may be the one it is about to wipe
    assert_eq!(rig.step(), RestoreStep::HostUnseen);
    assert_eq!(rig.provider.asked, 0);

    rig.host_asks(HostSeen::Heard);
    rig.moves(Event::ReinstallVerified, Stage::Verifying);
    assert_eq!(rig.provider.asked, 1);

    assert_eq!(rig.step(), RestoreStep::HostUnseen);
    rig.host_asks(HostSeen::LetIn);
    rig.moves(Event::Restored, Stage::ReadyPaused);
    assert_eq!(rig.provider.asked, 1);
}

/// A release issued to the server under its present generation. Its number.
fn issued(rig: &mut Rig) -> u64 {
    let generation = rig.stands().generation;
    let release = SignedRelease {
        manifest: "signed".into(),
        signature: [0; 64],
        artifact: "stack".into(),
    };
    match rig.journal.reserve_release(&server(), generation) {
        Ok(ReleaseReserved::Reserved { sequence, .. }) => {
            assert!(rig
                .journal
                .keep_release(&server(), generation, sequence, &release, Offered::OnceQuiet)
                .is_ok());
            sequence
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn waits_for_the_release_its_new_host_was_given_and_leaves_one_that_never_takes_to_a_person() {
    let mut rig = Rig::verifying();
    rig.host_asks(HostSeen::LetIn);
    let release = issued(&mut rig);
    assert_eq!(rig.step(), RestoreStep::HostUnseen);
    rig.clock.advance(LIMIT - 1);
    assert!(rig.journal.release_ends(&server(), release, ReleaseEnded::RolledBack));
    assert_eq!(rig.step(), RestoreStep::HostUnseen);
    rig.clock.advance(1);
    rig.moves(Event::RestoreFailed, Stage::NeedsReview(Cursor::Verifying));

    let mut rig = Rig::verifying();
    rig.host_asks(HostSeen::LetIn);
    let release = issued(&mut rig);
    assert!(rig.journal.release_ends(&server(), release, ReleaseEnded::Healthy));
    rig.moves(Event::Restored, Stage::ReadyPaused);
}

#[test]
fn verifies_no_rebuild_the_provider_does_not_say_one_running_server_of() {
    for said in not_yet() {
        let mut rig = Rig::new();
        rig.host_asks(HostSeen::Heard);
        rig.provider.says = Ok(said.clone());
        let until = rig.in_a_minute();
        assert_eq!(rig.step(), RestoreStep::HostUnready { until }, "{said:?}");
        assert_eq!(rig.stands().stage, Stage::Rebuilding, "{said:?}");

        rig.clock.advance(LIMIT);
        rig.moves(Event::RebuildFailed, Stage::NeedsReview(Cursor::Rebuilding));
    }
}

#[test]
fn leaves_a_server_whose_new_host_never_shows_to_a_person_once_its_time_is_out() {
    let stages = [
        (Rig::new as fn() -> Rig, Event::RebuildFailed, Cursor::Rebuilding),
        (Rig::verifying, Event::RestoreFailed, Cursor::Verifying),
    ];
    for (rig, failed, cursor) in stages {
        let mut rig = rig();
        let asked = rig.provider.asked;
        rig.clock.advance(LIMIT - 1);
        assert_eq!(rig.step(), RestoreStep::HostUnseen, "{cursor:?}");
        rig.clock.advance(1);
        rig.moves(failed, Stage::NeedsReview(cursor));
        assert_eq!(rig.provider.asked, asked);

        // a person says it goes on: its host has the whole time again
        moved(&mut rig.journal, &server(), Event::ResumeFromReview);
        assert_eq!(rig.step(), RestoreStep::HostUnseen, "{cursor:?}");
    }
}

#[test]
fn never_takes_a_provider_that_cannot_be_asked_for_a_rebuild_that_failed() {
    let mut rig = Rig::new();
    rig.host_asks(HostSeen::Heard);
    rig.provider.says = Err(Unreachable);
    rig.clock.advance(10 * LIMIT);

    let retry_at = rig.in_a_minute();
    assert_eq!(rig.step(), RestoreStep::Reinstall(Step::ProviderDown { retry_at }));
    assert_eq!(rig.stands().stage, Stage::Rebuilding);

    // late, and seen at last: what is there is what counts
    rig.provider.says = Ok(one_server(ServerStatus::Running, false));
    rig.moves(Event::ReinstallVerified, Stage::Verifying);
}

#[test]
fn moves_nothing_for_a_server_the_journal_does_not_hold() {
    let mut rig = Rig::new();
    let listed = Handover {
        allocation: AllocationId("stranger".into()),
        authority: rig.stands(),
        reported: None,
    };
    assert_eq!(rig.step_on(&listed), RestoreStep::Reinstall(Step::Unadopted));
}
