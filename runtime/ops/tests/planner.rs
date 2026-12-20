//! Rust Ops' planner at its public seam (V5 slice 5): converge without two mutations, never retry a lost answer
//! blind, refuse an old generation, stop after the attempts the policy allows.

use std::collections::HashSet;

use uwu_ops::{
    plan, AllocationId, CommandKind, Decision, Desired, DesiredState, Generation, IntentKey, Journal, Observed,
    Outcome, Pending, Policy, ReviewReason, ServerStatus,
};

#[derive(Default)]
struct MemoryJournal(HashSet<IntentKey>);

impl Journal for MemoryJournal {
    fn reserve(&mut self, key: &IntentKey) -> bool {
        self.0.insert(key.clone())
    }
}

const NOW: u64 = 1_797_750_000_000;
const POLICY: Policy = Policy {
    max_attempts: 3,
    first_wait_ms: 60_000,
    longest_wait_ms: 3_600_000,
};

fn desired(state: DesiredState) -> Desired {
    Desired {
        allocation: AllocationId("alloc-1".into()),
        generation: Generation(4),
        state,
    }
}

fn pending(kind: CommandKind, attempts: u32, last: Outcome) -> Pending {
    Pending {
        kind,
        generation: Generation(4),
        attempts,
        last,
        last_at_ms: NOW - 1_000,
    }
}

#[test]
fn orders_a_server_once_when_two_controllers_plan_the_same_step() {
    let mut journal = MemoryJournal::default();
    let first = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        None,
        &POLICY,
        NOW,
        &mut journal,
    );
    let second = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        None,
        &POLICY,
        NOW,
        &mut journal,
    );
    assert_eq!(
        first,
        Decision::Issue {
            kind: CommandKind::Create,
            key: IntentKey("alloc-1:4:create".into())
        }
    );
    assert_eq!(
        second,
        Decision::WaitUntil {
            at_ms: NOW + POLICY.first_wait_ms
        }
    );
}

#[test]
fn does_nothing_once_the_provider_reports_what_is_wanted() {
    let mut journal = MemoryJournal::default();
    let running = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::Server(ServerStatus::Running),
        Some(&pending(CommandKind::Create, 1, Outcome::Accepted)),
        &POLICY,
        NOW,
        &mut journal,
    );
    let ended = plan(
        &desired(DesiredState::Ended),
        Generation(4),
        Observed::NoServer,
        None,
        &POLICY,
        NOW,
        &mut journal,
    );
    assert_eq!(running, Decision::Converged);
    assert_eq!(ended, Decision::Converged);
    assert!(journal.0.is_empty());
}

#[test]
fn never_orders_again_after_an_order_whose_answer_was_lost() {
    let mut journal = MemoryJournal::default();
    let decision = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        Some(&pending(CommandKind::Create, 1, Outcome::Unknown)),
        &POLICY,
        NOW,
        &mut journal,
    );
    assert_eq!(
        decision,
        Decision::NeedsReview(ReviewReason::UnknownOutcome(CommandKind::Create))
    );
    assert!(journal.0.is_empty());
}

#[test]
fn converges_when_the_lost_order_shows_up_at_the_provider() {
    let mut journal = MemoryJournal::default();
    let decision = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::Server(ServerStatus::Provisioning),
        Some(&pending(CommandKind::Create, 1, Outcome::Unknown)),
        &POLICY,
        NOW,
        &mut journal,
    );
    assert_eq!(
        decision,
        Decision::WaitUntil {
            at_ms: NOW + POLICY.first_wait_ms
        }
    );
}

#[test]
fn refuses_a_plan_made_under_an_older_generation() {
    let mut journal = MemoryJournal::default();
    let decision = plan(
        &desired(DesiredState::Running),
        Generation(5),
        Observed::NoServer,
        None,
        &POLICY,
        NOW,
        &mut journal,
    );
    assert_eq!(decision, Decision::StaleGeneration { current: Generation(5) });
    assert!(journal.0.is_empty());
}

#[test]
fn tries_a_refused_order_again_later_and_stops_after_the_allowed_attempts() {
    let mut journal = MemoryJournal::default();
    let again = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        Some(&pending(CommandKind::Create, 1, Outcome::Refused)),
        &POLICY,
        NOW,
        &mut journal,
    );
    let wait_over = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        Some(&Pending {
            last_at_ms: NOW - 10 * POLICY.first_wait_ms,
            ..pending(CommandKind::Create, 1, Outcome::Refused)
        }),
        &POLICY,
        NOW,
        &mut journal,
    );
    let spent = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        Some(&pending(CommandKind::Create, POLICY.max_attempts, Outcome::Refused)),
        &POLICY,
        NOW,
        &mut journal,
    );
    assert_eq!(
        again,
        Decision::WaitUntil {
            at_ms: NOW - 1_000 + POLICY.first_wait_ms
        }
    );
    assert_eq!(
        wait_over,
        Decision::Issue {
            kind: CommandKind::Create,
            key: IntentKey("alloc-1:4:create#2".into())
        }
    );
    assert_eq!(
        spent,
        Decision::NeedsReview(ReviewReason::AttemptsSpent(CommandKind::Create))
    );
}

#[test]
fn hands_a_server_the_provider_holds_on_the_account_to_a_person() {
    let mut journal = MemoryJournal::default();
    let on_hold = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::Server(ServerStatus::NeedsAction),
        None,
        &POLICY,
        NOW,
        &mut journal,
    );
    let failed = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::Server(ServerStatus::Failed),
        None,
        &POLICY,
        NOW,
        &mut journal,
    );
    assert_eq!(on_hold, Decision::NeedsReview(ReviewReason::ProviderNeedsAction));
    assert_eq!(failed, Decision::NeedsReview(ReviewReason::ProviderFailed));
}

#[test]
fn ends_a_server_once_its_allocation_has_ended() {
    let mut journal = MemoryJournal::default();
    let decision = plan(
        &desired(DesiredState::Ended),
        Generation(4),
        Observed::Server(ServerStatus::Running),
        None,
        &POLICY,
        NOW,
        &mut journal,
    );
    assert_eq!(
        decision,
        Decision::Issue {
            kind: CommandKind::Cancel,
            key: IntentKey("alloc-1:4:cancel".into())
        }
    );
}

#[test]
fn waits_for_a_server_the_provider_cannot_describe_yet() {
    let mut journal = MemoryJournal::default();
    let decision = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::Server(ServerStatus::Unknown),
        None,
        &POLICY,
        NOW,
        &mut journal,
    );
    assert_eq!(
        decision,
        Decision::WaitUntil {
            at_ms: NOW + POLICY.first_wait_ms
        }
    );
}
