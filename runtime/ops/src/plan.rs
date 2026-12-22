//! The planner: one next step from desired state, observed state and the command in flight.
//!
//! Pure: it reads its inputs and sends nothing, and every time it reads or answers is on the controller's clock. Who
//! sends a `Send` is the journal's call (`reconcile`), so two controllers that plan the same step derive the same
//! intent and one of them sends it.

use std::ops::ControlFlow;

use crate::clock::{At, OnController};
use crate::journal::ATTEMPTS;
use crate::state::{
    AllocationId, CommandKind, Desired, DesiredState, Generation, Intent, Observed, Outcome, Pending, ServerStatus,
};

/// How often a refused command is tried, and how long the planner waits between tries and for an order to show.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Policy {
    pub max_attempts: u32,
    pub first_wait_ms: u64,
    pub longest_wait_ms: u64,
    /// How long an accepted order may stay out of the provider's lookup before a person looks.
    pub order_shows_within_ms: u64,
}

/// Why a person must look before anything else is sent.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ReviewReason {
    /// The command left and no answer came back; sending it again could buy or end a second time.
    UnknownOutcome(CommandKind),
    /// The provider refused every attempt the policy allows.
    AttemptsSpent(CommandKind),
    /// The provider took the order and its lookup still shows no server.
    OrderNotSeen,
    /// The provider waits on the account: a payment or an identity check.
    ProviderNeedsAction,
    ProviderFailed,
    /// The server is stopped though it should run; starting it is not a command this controller has.
    ServerStopped,
    /// The provider ends the server on a day it named though it should run: its contract was cancelled, by a person or
    /// by the provider, and taking a cancellation back is not a command this controller has.
    ServerEnding,
    /// The provider holds more than one server for the allocation; ending the wrong one cannot be taken back.
    SeveralServers,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Decision {
    /// Nothing to send: the provider reports what is wanted, or the command that gets there was accepted.
    Converged,
    /// Reserve this attempt in the journal and, if this controller gets it, send it.
    Send(Intent),
    /// Plan again at this time.
    WaitUntil {
        at: At<OnController>,
    },
    NeedsReview(ReviewReason),
    /// The desired state was written under an older generation than the server's current one: refused.
    StaleGeneration {
        current: Generation,
    },
}

/// The one next step for an allocation. `current` is the server's generation as the canonical database holds it now;
/// `pending` what the journal holds of each command for the allocation (`Snapshot::last`).
pub fn plan(
    desired: &Desired,
    current: Generation,
    observed: Observed,
    pending: &[Pending<OnController>],
    policy: &Policy,
    now: At<OnController>,
) -> Decision {
    if desired.generation != current {
        return Decision::StaleGeneration { current };
    }
    match command_for(desired.state, observed, pending, policy, now) {
        ControlFlow::Continue(kind) => next_attempt(&desired.allocation, current, kind, pending, policy, now),
        ControlFlow::Break(decision) => decision,
    }
}

/// The command the server as observed calls for, or what to do when it calls for none.
fn command_for(
    state: DesiredState,
    observed: Observed,
    pending: &[Pending<OnController>],
    policy: &Policy,
    now: At<OnController>,
) -> ControlFlow<Decision, CommandKind> {
    let decided = match (state, observed) {
        (_, Observed::Several) => Decision::NeedsReview(ReviewReason::SeveralServers),
        (DesiredState::Running, Observed::Ending) => Decision::NeedsReview(ReviewReason::ServerEnding),
        // the provider named the day it ends the server, whoever cancelled it and whatever became of our commands
        (DesiredState::Ended, Observed::Ending) => Decision::Converged,
        (_, Observed::Server(ServerStatus::NeedsAction)) => Decision::NeedsReview(ReviewReason::ProviderNeedsAction),
        (_, Observed::Server(ServerStatus::Failed)) => Decision::NeedsReview(ReviewReason::ProviderFailed),
        (DesiredState::Running, Observed::Server(ServerStatus::Running)) => Decision::Converged,
        (DesiredState::Running, Observed::Server(ServerStatus::Stopped)) => {
            Decision::NeedsReview(ReviewReason::ServerStopped)
        }
        (DesiredState::Running, Observed::Server(_)) => wait(now, policy.first_wait_ms),
        (DesiredState::Running, Observed::NoServer) => return ControlFlow::Continue(CommandKind::Create),
        (DesiredState::Ended, Observed::NoServer) => ended_without_a_server(pending, policy, now),
        (DesiredState::Ended, Observed::Server(_)) => return ControlFlow::Continue(CommandKind::Cancel),
    };
    ControlFlow::Break(decided)
}

/// Whether to send `kind` now for a server at `current`, from what became of it before. What a provider may have done
/// stands whatever authority sent it, so a server is ordered once and ended once (a reinstall's record is of one
/// generation, `Snapshot::last`); refusals count per generation, so a new authority starts its attempts again.
pub(crate) fn next_attempt(
    allocation: &AllocationId,
    current: Generation,
    kind: CommandKind,
    pending: &[Pending<OnController>],
    policy: &Policy,
    now: At<OnController>,
) -> Decision {
    let send = |attempt| {
        Decision::Send(Intent {
            allocation: allocation.clone(),
            generation: current,
            kind,
            attempt,
        })
    };
    let Some(last) = pending
        .iter()
        .filter(|p| p.kind == kind && (p.last != Outcome::Refused || p.generation == current))
        .min_by_key(|p| p.last == Outcome::Refused)
    else {
        return send(1);
    };
    match last.last {
        Outcome::Unknown => Decision::NeedsReview(ReviewReason::UnknownOutcome(kind)),
        // a created server shows at the provider in its own time; a cancelled one runs to the end of its contract
        Outcome::Accepted if kind == CommandKind::Create => {
            if now.since(last.last_at) >= policy.order_shows_within_ms {
                Decision::NeedsReview(ReviewReason::OrderNotSeen)
            } else {
                wait(now, policy.first_wait_ms)
            }
        }
        Outcome::Accepted => Decision::Converged,
        // the journal holds no attempt past its last, whatever the policy allows
        Outcome::Refused if last.attempts >= policy.max_attempts.min(*ATTEMPTS.end()) => {
            Decision::NeedsReview(ReviewReason::AttemptsSpent(kind))
        }
        Outcome::Refused => {
            let next_at = last.last_at.after(backoff(last.attempts, policy));
            if now < next_at {
                Decision::WaitUntil { at: next_at }
            } else {
                send(last.attempts + 1)
            }
        }
    }
}

/// Nothing at the provider for an ended allocation. An order it took may not show yet, and a runner stops stepping an
/// allocation once it is converged, so it stays open until such an order had its time to show or was cancelled.
fn ended_without_a_server(pending: &[Pending<OnController>], policy: &Policy, now: At<OnController>) -> Decision {
    let cancelled = pending
        .iter()
        .any(|p| p.kind == CommandKind::Cancel && p.last == Outcome::Accepted);
    let order = pending
        .iter()
        .find(|p| p.kind == CommandKind::Create && p.last != Outcome::Refused);
    match order {
        Some(order) if !cancelled && order.last == Outcome::Unknown => {
            Decision::NeedsReview(ReviewReason::UnknownOutcome(CommandKind::Create))
        }
        Some(order) if !cancelled && now.since(order.last_at) < policy.order_shows_within_ms => {
            wait(now, policy.first_wait_ms)
        }
        _ => Decision::Converged,
    }
}

/// The wait after `attempts` refusals: doubling from the first wait, never past the longest. The runner adds jitter.
pub(crate) fn backoff(attempts: u32, policy: &Policy) -> u64 {
    let doublings = attempts.saturating_sub(1).min(32);
    policy
        .first_wait_ms
        .saturating_mul(1u64 << doublings)
        .min(policy.longest_wait_ms)
}

fn wait(now: At<OnController>, ms: u64) -> Decision {
    Decision::WaitUntil { at: now.after(ms) }
}
