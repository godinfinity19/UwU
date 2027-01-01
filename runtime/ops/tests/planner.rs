//! Rust Ops' planner at its public seam (V5 slice 5): converge without two mutations, never retry a lost answer
//! blind, refuse an old generation, stop after the attempts the policy allows. Pure: who sends is the journal's call
//! (`tests/reconcile.rs`).

use uwu_ops::{
    plan, AllocationId, At, CommandKind, Decision, Desired, DesiredState, Generation, Intent, Observed, OnController,
    Outcome, Pending, Policy, ReviewReason, ServerStatus,
};

const NOW_MS: u64 = 1_797_750_000_000;
const NOW: At<OnController> = At::from_ms(NOW_MS);
const POLICY: Policy = Policy {
    max_attempts: 3,
    max_orders: 2,
    first_wait_ms: 60_000,
    longest_wait_ms: 3_600_000,
    shows_within_ms: 6 * 3_600_000,
};

fn at(ms: u64) -> At<OnController> {
    At::from_ms(ms)
}

fn desired(state: DesiredState) -> Desired {
    Desired {
        allocation: AllocationId("alloc-1".into()),
        generation: Generation(4),
        state,
    }
}

fn intent(kind: CommandKind, attempt: u32) -> Intent {
    Intent {
        allocation: AllocationId("alloc-1".into()),
        generation: Generation(4),
        kind,
        attempt,
    }
}

fn pending(kind: CommandKind, attempts: u32, last: Outcome) -> Pending<OnController> {
    Pending {
        kind,
        generation: Generation(4),
        attempts,
        last,
        last_at: at(NOW_MS - 1_000),
    }
}

#[test]
fn plans_the_first_order_for_an_allocation_with_no_server() {
    let decision = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        &[],
        &POLICY,
        NOW,
    );
    assert_eq!(decision, Decision::Send(intent(CommandKind::Create, 1)));
}

fn earlier(kind: CommandKind, attempts: u32, last: Outcome) -> Pending<OnController> {
    Pending {
        generation: Generation(3),
        ..pending(kind, attempts, last)
    }
}

fn running_without_a_server(pending: &[Pending<OnController>]) -> Decision {
    plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        pending,
        &POLICY,
        NOW,
    )
}

#[test]
fn starts_the_attempts_again_under_a_new_authority() {
    let spent = earlier(CommandKind::Create, POLICY.max_orders, Outcome::Refused);
    assert_eq!(
        running_without_a_server(&[spent]),
        Decision::Send(intent(CommandKind::Create, 1))
    );
}

#[test]
fn never_orders_again_once_an_earlier_authority_ordered() {
    let ordered = earlier(CommandKind::Create, 1, Outcome::Accepted);
    assert_eq!(
        running_without_a_server(&[ordered]),
        Decision::WaitUntil {
            at: at(NOW_MS + POLICY.first_wait_ms)
        }
    );
}

#[test]
fn never_retries_an_answer_an_earlier_authority_lost() {
    let lost = earlier(CommandKind::Create, 1, Outcome::Unknown);
    assert_eq!(
        running_without_a_server(&[lost]),
        Decision::NeedsReview(ReviewReason::UnknownOutcome(CommandKind::Create))
    );
}

#[test]
fn hands_an_order_that_never_shows_to_a_person() {
    let ordered = Pending {
        last_at: at(NOW_MS - POLICY.shows_within_ms),
        ..pending(CommandKind::Create, 1, Outcome::Accepted)
    };
    assert_eq!(
        running_without_a_server(&[ordered]),
        Decision::NeedsReview(ReviewReason::OrderNotSeen)
    );
}

/// The provider took the cancellation and names no day yet: it is never sent again, and the server that may run on is a
/// person's to look at once the provider had its time.
#[test]
fn never_ends_a_server_twice_and_hands_one_that_shows_no_end_to_a_person() {
    let ended = |cancelled_at_ms: u64| {
        plan(
            &desired(DesiredState::Ended),
            Generation(4),
            Observed::Server(ServerStatus::Stopped),
            &[Pending {
                last_at: at(cancelled_at_ms),
                ..earlier(CommandKind::Cancel, 1, Outcome::Accepted)
            }],
            &POLICY,
            NOW,
        )
    };
    assert_eq!(
        ended(NOW_MS - 1_000),
        Decision::WaitUntil {
            at: at(NOW_MS + POLICY.first_wait_ms)
        }
    );
    assert_eq!(
        ended(NOW_MS - POLICY.shows_within_ms),
        Decision::NeedsReview(ReviewReason::EndNotSeen)
    );
}

/// A server that waits on the account, or never came up, is paid for like any other.
#[test]
fn ends_a_server_that_never_came_up() {
    for status in [
        ServerStatus::NeedsAction,
        ServerStatus::Failed,
        ServerStatus::Provisioning,
    ] {
        let decision = plan(
            &desired(DesiredState::Ended),
            Generation(4),
            Observed::Server(status),
            &[pending(CommandKind::Create, 1, Outcome::Accepted)],
            &POLICY,
            NOW,
        );
        assert_eq!(decision, Decision::Send(intent(CommandKind::Cancel, 1)), "{status:?}");
    }
}

#[test]
fn tries_a_refused_cancellation_again_after_the_doubling_wait() {
    let refused = |attempts: u32| {
        plan(
            &desired(DesiredState::Ended),
            Generation(4),
            Observed::Server(ServerStatus::Running),
            &[pending(CommandKind::Cancel, attempts, Outcome::Refused)],
            &POLICY,
            NOW,
        )
    };
    for (attempts, waits) in [(1, 1), (2, 2)] {
        assert_eq!(
            refused(attempts),
            Decision::WaitUntil {
                at: at(NOW_MS - 1_000 + waits * POLICY.first_wait_ms)
            }
        );
    }
    assert_eq!(
        refused(POLICY.max_attempts),
        Decision::NeedsReview(ReviewReason::AttemptsSpent(CommandKind::Cancel))
    );
}

/// The provider says that the server it ordered is not there: whoever pays for one is asked before another is bought.
#[test]
fn never_orders_another_for_a_server_that_is_gone() {
    let gone = |ordered_at_ms: u64| {
        plan(
            &desired(DesiredState::Running),
            Generation(4),
            Observed::Gone,
            &[Pending {
                last_at: at(ordered_at_ms),
                ..pending(CommandKind::Create, 1, Outcome::Accepted)
            }],
            &POLICY,
            NOW,
        )
    };
    assert_eq!(
        gone(NOW_MS - 1_000),
        Decision::WaitUntil {
            at: at(NOW_MS + POLICY.first_wait_ms)
        }
    );
    assert_eq!(
        gone(NOW_MS - POLICY.shows_within_ms),
        Decision::NeedsReview(ReviewReason::OrderNotSeen)
    );
}

/// A server whose provider names the day it ends: cancelled, by this controller or by anyone, it runs on until then.
#[test]
fn converges_on_a_server_its_provider_ends_once_its_allocation_has_ended() {
    for pending in [
        vec![],
        vec![pending(CommandKind::Create, 1, Outcome::Accepted)],
        vec![pending(CommandKind::Cancel, 1, Outcome::Refused)],
        vec![pending(CommandKind::Cancel, POLICY.max_attempts, Outcome::Refused)],
    ] {
        let decision = plan(
            &desired(DesiredState::Ended),
            Generation(4),
            Observed::Ending,
            &pending,
            &POLICY,
            NOW,
        );
        assert_eq!(decision, Decision::Converged, "{pending:?}");
    }
}

#[test]
fn hands_a_server_its_provider_ends_to_a_person_while_it_should_run() {
    let decision = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::Ending,
        &[pending(CommandKind::Create, 1, Outcome::Accepted)],
        &POLICY,
        NOW,
    );
    assert_eq!(decision, Decision::NeedsReview(ReviewReason::ServerEnding));
}

#[test]
fn names_an_intent_by_allocation_generation_command_and_retry() {
    assert_eq!(intent(CommandKind::Create, 1).to_string(), "alloc-1:4:create");
    assert_eq!(intent(CommandKind::Cancel, 3).to_string(), "alloc-1:4:cancel#3");
}

#[test]
fn does_nothing_once_the_provider_reports_what_is_wanted() {
    let running = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::Server(ServerStatus::Running),
        &[pending(CommandKind::Create, 1, Outcome::Accepted)],
        &POLICY,
        NOW,
    );
    let ended = plan(
        &desired(DesiredState::Ended),
        Generation(4),
        Observed::NoServer,
        &[],
        &POLICY,
        NOW,
    );
    assert_eq!(running, Decision::Converged);
    assert_eq!(ended, Decision::Converged);
}

#[test]
fn never_orders_again_after_an_order_whose_answer_was_lost() {
    let decision = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        &[pending(CommandKind::Create, 1, Outcome::Unknown)],
        &POLICY,
        NOW,
    );
    assert_eq!(
        decision,
        Decision::NeedsReview(ReviewReason::UnknownOutcome(CommandKind::Create))
    );
}

#[test]
fn converges_when_the_lost_order_shows_up_at_the_provider() {
    let decision = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::Server(ServerStatus::Provisioning),
        &[pending(CommandKind::Create, 1, Outcome::Unknown)],
        &POLICY,
        NOW,
    );
    assert_eq!(
        decision,
        Decision::WaitUntil {
            at: at(NOW_MS + POLICY.first_wait_ms)
        }
    );
}

#[test]
fn refuses_a_plan_made_under_an_older_generation() {
    let decision = plan(
        &desired(DesiredState::Running),
        Generation(5),
        Observed::NoServer,
        &[],
        &POLICY,
        NOW,
    );
    assert_eq!(decision, Decision::StaleGeneration { current: Generation(5) });
}

#[test]
fn tries_a_refused_order_again_later_and_stops_after_the_allowed_attempts() {
    let again = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        &[pending(CommandKind::Create, 1, Outcome::Refused)],
        &POLICY,
        NOW,
    );
    let wait_over = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        &[Pending {
            last_at: at(NOW_MS - POLICY.shows_within_ms),
            ..pending(CommandKind::Create, 1, Outcome::Refused)
        }],
        &POLICY,
        NOW,
    );
    let spent = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        &[pending(CommandKind::Create, POLICY.max_orders, Outcome::Refused)],
        &POLICY,
        NOW,
    );
    assert_eq!(
        again,
        Decision::WaitUntil {
            at: at(NOW_MS - 1_000 + POLICY.shows_within_ms)
        }
    );
    assert_eq!(wait_over, Decision::Send(intent(CommandKind::Create, 2)));
    assert_eq!(
        spent,
        Decision::NeedsReview(ReviewReason::AttemptsSpent(CommandKind::Create))
    );
}

#[test]
fn hands_a_server_the_provider_holds_on_the_account_to_a_person() {
    let on_hold = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::Server(ServerStatus::NeedsAction),
        &[],
        &POLICY,
        NOW,
    );
    let failed = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::Server(ServerStatus::Failed),
        &[],
        &POLICY,
        NOW,
    );
    assert_eq!(on_hold, Decision::NeedsReview(ReviewReason::ProviderNeedsAction));
    assert_eq!(failed, Decision::NeedsReview(ReviewReason::ProviderFailed));
}

#[test]
fn ends_a_server_once_its_allocation_has_ended() {
    let decision = plan(
        &desired(DesiredState::Ended),
        Generation(4),
        Observed::Server(ServerStatus::Running),
        &[],
        &POLICY,
        NOW,
    );
    assert_eq!(decision, Decision::Send(intent(CommandKind::Cancel, 1)));
}

#[test]
fn waits_for_a_server_the_provider_cannot_describe_yet() {
    let decision = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::Server(ServerStatus::Unknown),
        &[],
        &POLICY,
        NOW,
    );
    assert_eq!(
        decision,
        Decision::WaitUntil {
            at: at(NOW_MS + POLICY.first_wait_ms)
        }
    );
}

/// Where an ended allocation stands whose order was taken at `ordered_at_ms`, with the commands `after` it.
fn ended_after_its_order(observed: Observed, ordered_at_ms: u64, after: &[Pending<OnController>]) -> Decision {
    let ordered = Pending {
        last_at: at(ordered_at_ms),
        ..earlier(CommandKind::Create, 1, Outcome::Accepted)
    };
    let pending: Vec<_> = std::iter::once(ordered).chain(after.iter().cloned()).collect();
    plan(
        &desired(DesiredState::Ended),
        Generation(4),
        observed,
        &pending,
        &POLICY,
        NOW,
    )
}

#[test]
fn keeps_an_ended_allocation_open_while_its_order_may_still_show() {
    for observed in [Observed::NoServer, Observed::Gone] {
        assert_eq!(
            ended_after_its_order(observed, NOW_MS - 1_000, &[]),
            Decision::WaitUntil {
                at: at(NOW_MS + POLICY.first_wait_ms)
            },
            "{observed:?}"
        );
    }
}

/// Neither a name nobody answers to nor a server that is not shown is proof that nothing is paid for: a reader that may
/// not see a server is answered as if it were gone. The provider's yes to our end is, once the server is gone too.
#[test]
fn closes_an_ended_allocation_that_was_ordered_only_once_its_end_was_taken_and_its_server_is_gone() {
    let shown = NOW_MS - POLICY.shows_within_ms;
    for observed in [Observed::NoServer, Observed::Gone] {
        assert_eq!(
            ended_after_its_order(observed, shown, &[]),
            Decision::NeedsReview(ReviewReason::OrderNotSeen),
            "{observed:?}"
        );
    }
    let cancelled = [pending(CommandKind::Cancel, 1, Outcome::Accepted)];
    assert_eq!(
        ended_after_its_order(Observed::Gone, NOW_MS - 1_000, &cancelled),
        Decision::Converged
    );
    assert_eq!(
        ended_after_its_order(Observed::NoServer, shown, &cancelled),
        Decision::NeedsReview(ReviewReason::OrderNotSeen)
    );
}

#[test]
fn hands_an_ended_allocation_whose_order_was_lost_to_a_person() {
    let decision = plan(
        &desired(DesiredState::Ended),
        Generation(4),
        Observed::NoServer,
        &[earlier(CommandKind::Create, 1, Outcome::Unknown)],
        &POLICY,
        NOW,
    );
    assert_eq!(
        decision,
        Decision::NeedsReview(ReviewReason::UnknownOutcome(CommandKind::Create))
    );
}

#[test]
fn stops_at_the_journals_last_attempt_whatever_the_policy_allows() {
    let generous = Policy {
        max_attempts: 50,
        max_orders: 50,
        ..POLICY
    };
    let twentieth = Pending {
        last_at: at(0),
        ..pending(CommandKind::Create, 20, Outcome::Refused)
    };
    let decision = plan(
        &desired(DesiredState::Running),
        Generation(4),
        Observed::NoServer,
        &[twentieth],
        &generous,
        NOW,
    );
    assert_eq!(
        decision,
        Decision::NeedsReview(ReviewReason::AttemptsSpent(CommandKind::Create))
    );
}

#[test]
fn hands_two_servers_for_one_allocation_to_a_person_whatever_is_wanted() {
    for state in [DesiredState::Running, DesiredState::Ended] {
        let decision = plan(&desired(state), Generation(4), Observed::Several, &[], &POLICY, NOW);
        assert_eq!(decision, Decision::NeedsReview(ReviewReason::SeveralServers));
    }
}
