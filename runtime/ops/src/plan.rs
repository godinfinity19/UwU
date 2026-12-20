//! The planner: one next step from desired state, observed state and the command in flight.
//!
//! Pure: it reads its inputs and the journal's answer to one reservation, and sends nothing. The caller sends an
//! `Issue` through the provider adapter and records how it ended as the allocation's `Pending`.

use crate::journal::Journal;
use crate::state::{
    CommandKind, Desired, DesiredState, Generation, IntentKey, Observed, Outcome, Pending, ServerStatus,
};

/// How often a refused command is tried, and how long the planner waits between tries.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Policy {
    pub max_attempts: u32,
    pub first_wait_ms: u64,
    pub longest_wait_ms: u64,
}

/// Why a person must look before anything else is sent.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ReviewReason {
    /// The command left and no answer came back; sending it again could buy or end a second time.
    UnknownOutcome(CommandKind),
    /// The provider refused every attempt the policy allows.
    AttemptsSpent(CommandKind),
    /// The provider waits on the account: a payment or an identity check.
    ProviderNeedsAction,
    ProviderFailed,
    /// The server is stopped though it should run; starting it is not a command this controller has.
    ServerStopped,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Decision {
    /// Nothing to send: the provider reports what is wanted, or the command that gets there was accepted.
    Converged,
    /// Send this command now; its key is reserved for this controller.
    Issue {
        kind: CommandKind,
        key: IntentKey,
    },
    /// Plan again at this time.
    WaitUntil {
        at_ms: u64,
    },
    NeedsReview(ReviewReason),
    /// The desired state was written under an older generation than the server's current one: refused.
    StaleGeneration {
        current: Generation,
    },
}

/// The one next step for an allocation. `current` is the server's generation as the canonical database holds it now.
pub fn plan(
    desired: &Desired,
    current: Generation,
    observed: Observed,
    pending: Option<&Pending>,
    policy: &Policy,
    now_ms: u64,
    journal: &mut dyn Journal,
) -> Decision {
    if desired.generation != current {
        return Decision::StaleGeneration { current };
    }
    let kind = match (desired.state, observed) {
        (_, Observed::Server(ServerStatus::NeedsAction)) => {
            return Decision::NeedsReview(ReviewReason::ProviderNeedsAction)
        }
        (_, Observed::Server(ServerStatus::Failed)) => return Decision::NeedsReview(ReviewReason::ProviderFailed),
        (DesiredState::Running, Observed::Server(ServerStatus::Running)) => return Decision::Converged,
        (DesiredState::Running, Observed::Server(ServerStatus::Stopped)) => {
            return Decision::NeedsReview(ReviewReason::ServerStopped)
        }
        (DesiredState::Running, Observed::Server(_)) => return wait(now_ms, policy.first_wait_ms),
        (DesiredState::Running, Observed::NoServer) => CommandKind::Create,
        (DesiredState::Ended, Observed::NoServer) => return Decision::Converged,
        (DesiredState::Ended, Observed::Server(_)) => CommandKind::Cancel,
    };
    let in_flight = pending.filter(|p| p.kind == kind && p.generation == desired.generation);
    let Some(last) = in_flight else {
        return issue(desired, kind, 1, policy, now_ms, journal);
    };
    match last.last {
        Outcome::Unknown => Decision::NeedsReview(ReviewReason::UnknownOutcome(kind)),
        // a created server shows at the provider in its own time; a cancelled one runs to the end of its contract
        Outcome::Accepted if kind == CommandKind::Create => wait(now_ms, policy.first_wait_ms),
        Outcome::Accepted => Decision::Converged,
        Outcome::Refused if last.attempts >= policy.max_attempts => {
            Decision::NeedsReview(ReviewReason::AttemptsSpent(kind))
        }
        Outcome::Refused => {
            let next_at = last.last_at_ms.saturating_add(backoff(last.attempts, policy));
            if now_ms < next_at {
                Decision::WaitUntil { at_ms: next_at }
            } else {
                issue(desired, kind, last.attempts + 1, policy, now_ms, journal)
            }
        }
    }
}

/// Reserve the attempt's key and issue it, or wait when another controller holds it.
fn issue(
    desired: &Desired,
    kind: CommandKind,
    attempt: u32,
    policy: &Policy,
    now_ms: u64,
    journal: &mut dyn Journal,
) -> Decision {
    let base = IntentKey::of(&desired.allocation, desired.generation, kind);
    // a refused attempt changed nothing, so the next one is a new intent of its own
    let key = if attempt == 1 {
        base
    } else {
        IntentKey(format!("{}#{attempt}", base.0))
    };
    if journal.reserve(&key) {
        Decision::Issue { kind, key }
    } else {
        wait(now_ms, policy.first_wait_ms)
    }
}

/// The wait after `attempts` refusals: doubling from the first wait, never past the longest. The runner adds jitter.
fn backoff(attempts: u32, policy: &Policy) -> u64 {
    let doublings = attempts.saturating_sub(1).min(32);
    policy
        .first_wait_ms
        .saturating_mul(1u64 << doublings)
        .min(policy.longest_wait_ms)
}

fn wait(now_ms: u64, ms: u64) -> Decision {
    Decision::WaitUntil {
        at_ms: now_ms.saturating_add(ms),
    }
}
