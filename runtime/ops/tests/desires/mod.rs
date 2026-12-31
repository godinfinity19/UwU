//! The work list's rules at its port (`Desires`, ADR-191), the same as `app/src/test/sql/ops-desires.test.ts` holds for
//! migration 0036's door. Each rule is one function over a `DesiresBench`, and `desires_contract!` runs every one on an
//! adapter: `tests/journal.rs` on the memory journal, `tests/postgres_journal.rs` on Postgres. A rule holds whatever
//! else the store lists, since the Postgres one is shared by every test of its run. A generation retires through the
//! diagram (`retire`), by its owner's moves (W-256).

use uwu_ops::{AllocationId, CommandKind, DesireWritten, Desired, DesiredState, Desires, Generation, ReviewReason};

use crate::persons::Persons;
use crate::retire::retire;

/// Enough to read every row a test run makes in one page.
const ALL: usize = 100_000;

/// A store that lists desired states and moves who holds a server, and the doors that adopt one and write its desired
/// state.
pub trait DesiresBench {
    type Store: Desires + Persons;
    fn store(&mut self) -> &mut Self::Store;
    /// A new allocation in the journal, at generation 1, with no desired state.
    fn adopt(&mut self) -> AllocationId;
    /// The id of a server that exists and is not in the journal.
    fn stranger(&mut self) -> AllocationId;
    /// `ops_desire`.
    fn desire(&mut self, allocation: &AllocationId, seen: Generation, state: DesiredState) -> DesireWritten;
}

/// Runs every rule below on the bench the expression builds, one test each.
#[macro_export]
macro_rules! desires_contract {
    ($bench:expr) => {
        desires_contract!(@each $bench;
            lists_an_allocation_only_once_its_desired_state_is_written,
            lists_in_the_allocations_order_after_the_one_given,
            lists_no_more_than_asked,
            writes_a_desired_state_only_under_the_generation_it_saw,
            keeps_the_generation_a_wish_to_run_was_written_under,
            moves_a_wish_to_end_on_with_its_generation,
            writes_no_desired_state_for_an_allocation_not_in_the_journal,
            writes_over_an_earlier_desired_state,
            writes_what_a_person_is_waited_for_with_once,
            writes_no_wait_on_a_wish_it_did_not_read,
        );
    };
    (@each $bench:expr; $($rule:ident),+ $(,)?) => {
        $(
            #[test]
            fn $rule() {
                desires::$rule($bench);
            }
        )+
    };
}

fn listed<B: DesiresBench>(bench: &mut B, after: Option<&AllocationId>) -> Vec<Desired> {
    bench
        .store()
        .desires(after, ALL)
        .unwrap_or_else(|fault| panic!("list: {fault:?}"))
}

fn desire_of<B: DesiresBench>(bench: &mut B, allocation: &AllocationId) -> Option<Desired> {
    listed(bench, None)
        .into_iter()
        .find(|desired| desired.allocation == *allocation)
}

fn wanted<B: DesiresBench>(bench: &mut B, state: DesiredState) -> AllocationId {
    let allocation = bench.adopt();
    assert_eq!(bench.desire(&allocation, Generation(1), state), DesireWritten::Written);
    allocation
}

pub fn lists_an_allocation_only_once_its_desired_state_is_written<B: DesiresBench>(mut bench: B) {
    let allocation = bench.adopt();
    assert_eq!(desire_of(&mut bench, &allocation), None);
    bench.desire(&allocation, Generation(1), DesiredState::Running);
    assert_eq!(
        desire_of(&mut bench, &allocation),
        Some(Desired {
            allocation,
            generation: Generation(1),
            state: DesiredState::Running,
        })
    );
}

pub fn lists_in_the_allocations_order_after_the_one_given<B: DesiresBench>(mut bench: B) {
    let mut mine: Vec<AllocationId> = (0..3).map(|_| wanted(&mut bench, DesiredState::Running)).collect();
    mine.sort();
    let all: Vec<AllocationId> = listed(&mut bench, None).into_iter().map(|d| d.allocation).collect();
    assert!(all.windows(2).all(|pair| pair[0] < pair[1]), "not in order: {all:?}");
    let after: Vec<AllocationId> = listed(&mut bench, Some(&mine[0]))
        .into_iter()
        .map(|d| d.allocation)
        .collect();
    assert!(after.iter().all(|allocation| *allocation > mine[0]), "{after:?}");
    assert!(after.contains(&mine[1]) && after.contains(&mine[2]), "{after:?}");
}

pub fn lists_no_more_than_asked<B: DesiresBench>(mut bench: B) {
    wanted(&mut bench, DesiredState::Running);
    wanted(&mut bench, DesiredState::Ended);
    let one = bench
        .store()
        .desires(None, 1)
        .unwrap_or_else(|fault| panic!("list: {fault:?}"));
    assert_eq!(one.len(), 1);
}

pub fn writes_a_desired_state_only_under_the_generation_it_saw<B: DesiresBench>(mut bench: B) {
    let allocation = bench.adopt();
    assert_eq!(retire(bench.store(), &allocation).generation, Generation(2));
    assert_eq!(
        bench.desire(&allocation, Generation(1), DesiredState::Ended),
        DesireWritten::Stale
    );
    assert_eq!(desire_of(&mut bench, &allocation), None);
    assert_eq!(
        bench.desire(&allocation, Generation(2), DesiredState::Ended),
        DesireWritten::Written
    );
}

pub fn keeps_the_generation_a_wish_to_run_was_written_under<B: DesiresBench>(mut bench: B) {
    let allocation = wanted(&mut bench, DesiredState::Running);
    retire(bench.store(), &allocation);
    let kept = desire_of(&mut bench, &allocation).map(|d| d.generation);
    assert_eq!(kept, Some(Generation(1)));
}

pub fn moves_a_wish_to_end_on_with_its_generation<B: DesiresBench>(mut bench: B) {
    let allocation = wanted(&mut bench, DesiredState::Ended);
    let retired = retire(bench.store(), &allocation);
    let kept = desire_of(&mut bench, &allocation).map(|d| (d.state, d.generation));
    assert_eq!(kept, Some((DesiredState::Ended, retired.generation)));
}

pub fn writes_no_desired_state_for_an_allocation_not_in_the_journal<B: DesiresBench>(mut bench: B) {
    let stranger = bench.stranger();
    assert_eq!(
        bench.desire(&stranger, Generation(1), DesiredState::Running),
        DesireWritten::Unadopted
    );
    assert_eq!(desire_of(&mut bench, &stranger), None);
}

pub fn writes_over_an_earlier_desired_state<B: DesiresBench>(mut bench: B) {
    let allocation = wanted(&mut bench, DesiredState::Running);
    bench.desire(&allocation, Generation(1), DesiredState::Ended);
    let state = desire_of(&mut bench, &allocation).map(|d| d.state);
    assert_eq!(state, Some(DesiredState::Ended));
}

/// Every reason the planner has, each a word the wish takes.
const REASONS: [ReviewReason; 13] = [
    ReviewReason::UnknownOutcome(CommandKind::Create),
    ReviewReason::UnknownOutcome(CommandKind::Cancel),
    ReviewReason::UnknownOutcome(CommandKind::Reinstall),
    ReviewReason::AttemptsSpent(CommandKind::Create),
    ReviewReason::AttemptsSpent(CommandKind::Cancel),
    ReviewReason::AttemptsSpent(CommandKind::Reinstall),
    ReviewReason::OrderNotSeen,
    ReviewReason::EndNotSeen,
    ReviewReason::ProviderNeedsAction,
    ReviewReason::ProviderFailed,
    ReviewReason::ServerStopped,
    ReviewReason::ServerEnding,
    ReviewReason::SeveralServers,
];

fn read_wish<B: DesiresBench>(bench: &mut B, allocation: &AllocationId) -> Desired {
    desire_of(bench, allocation).unwrap_or_else(|| panic!("no wish for {allocation:?}"))
}

pub fn writes_what_a_person_is_waited_for_with_once<B: DesiresBench>(mut bench: B) {
    let allocation = wanted(&mut bench, DesiredState::Running);
    let wish = read_wish(&mut bench, &allocation);
    assert_eq!(bench.store().waits(&wish, None), Ok(false), "nobody was waited for");
    for reason in REASONS {
        assert_eq!(bench.store().waits(&wish, Some(reason)), Ok(true), "{reason:?}");
        assert_eq!(bench.store().waits(&wish, Some(reason)), Ok(false), "{reason:?}, again");
    }
    assert_eq!(bench.store().waits(&wish, None), Ok(true));
    // a new wish starts with nobody waited for
    let _ = bench.store().waits(&wish, Some(ReviewReason::OrderNotSeen));
    bench.desire(&allocation, Generation(1), DesiredState::Running);
    assert_eq!(bench.store().waits(&wish, None), Ok(false));
}

pub fn writes_no_wait_on_a_wish_it_did_not_read<B: DesiresBench>(mut bench: B) {
    let allocation = wanted(&mut bench, DesiredState::Running);
    let earlier = read_wish(&mut bench, &allocation);
    retire(bench.store(), &allocation);
    bench.desire(&allocation, Generation(2), DesiredState::Running);
    let reason = Some(ReviewReason::OrderNotSeen);
    assert_eq!(bench.store().waits(&earlier, reason), Ok(false));
    let wish = read_wish(&mut bench, &allocation);
    assert_eq!(bench.store().waits(&wish, reason), Ok(true));
    let stranger = Desired {
        allocation: bench.stranger(),
        ..wish
    };
    assert_eq!(bench.store().waits(&stranger, reason), Ok(false));
}
