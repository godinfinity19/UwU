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

/// How often a command its provider refuses is tried, and how long the planner waits between tries and for a command to
/// show. One turned down before it left spends no try: it is asked for again while the wish stands (`runner`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Policy {
    pub max_attempts: u32,
    /// How often an order is sent before a person looks: each may be a server that is paid for.
    pub max_orders: u32,
    pub first_wait_ms: u64,
    pub longest_wait_ms: u64,
    /// How long the provider may take to show what a command did before a person looks: the server it ordered, the end
    /// it gave one, or what became of a command whose answer was lost. An order it refused is not sent again sooner,
    /// since a server it made all the same would show by then.
    pub shows_within_ms: u64,
}

impl Policy {
    /// The journal holds no attempt past its last, whatever the policy allows.
    fn attempts_of(&self, kind: CommandKind) -> u32 {
        let allowed = match kind {
            CommandKind::Create => self.max_orders,
            CommandKind::Cancel | CommandKind::Reinstall => self.max_attempts,
        };
        allowed.min(*ATTEMPTS.end())
    }

    fn wait_after_refusal(&self, kind: CommandKind, attempts: u32) -> u64 {
        match kind {
            CommandKind::Create => self.shows_within_ms,
            CommandKind::Cancel | CommandKind::Reinstall => backoff(attempts, self),
        }
    }
}

/// Why a person must look before anything else is sent.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReviewReason {
    /// The command left and no answer came back; sending it again could buy or end a second time.
    UnknownOutcome(CommandKind),
    /// The provider refused every attempt the policy allows.
    AttemptsSpent(CommandKind),
    /// The provider took the order and still shows no server for it.
    OrderNotSeen,
    /// The provider took the cancellation and still names no day the server ends on, so it may run, and be paid for, on.
    EndNotSeen,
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

impl ReviewReason {
    /// Its word, the same in the log and on the wish a person is told of, and the kind of command it is about.
    pub fn word(self) -> (&'static str, Option<CommandKind>) {
        match self {
            ReviewReason::UnknownOutcome(kind) => ("unknown_outcome", Some(kind)),
            ReviewReason::AttemptsSpent(kind) => ("attempts_spent", Some(kind)),
            ReviewReason::OrderNotSeen => ("order_not_seen", None),
            ReviewReason::EndNotSeen => ("end_not_seen", None),
            ReviewReason::ProviderNeedsAction => ("provider_needs_action", None),
            ReviewReason::ProviderFailed => ("provider_failed", None),
            ReviewReason::ServerStopped => ("server_stopped", None),
            ReviewReason::ServerEnding => ("server_ending", None),
            ReviewReason::SeveralServers => ("several_servers", None),
        }
    }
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
        // a server that never came up is ended like any other: it is paid for until it is
        (DesiredState::Ended, Observed::Server(_)) => return ControlFlow::Continue(CommandKind::Cancel),
        (DesiredState::Ended, Observed::NoServer | Observed::Gone) => {
            ended_without_a_server(observed, pending, policy, now)
        }
        (DesiredState::Running, Observed::Server(ServerStatus::NeedsAction)) => {
            Decision::NeedsReview(ReviewReason::ProviderNeedsAction)
        }
        (DesiredState::Running, Observed::Server(ServerStatus::Failed)) => {
            Decision::NeedsReview(ReviewReason::ProviderFailed)
        }
        (DesiredState::Running, Observed::Server(ServerStatus::Running)) => Decision::Converged,
        (DesiredState::Running, Observed::Server(ServerStatus::Stopped)) => {
            Decision::NeedsReview(ReviewReason::ServerStopped)
        }
        (DesiredState::Running, Observed::Server(_)) => wait(now, policy.first_wait_ms),
        (DesiredState::Running, Observed::NoServer | Observed::Gone) => {
            return ControlFlow::Continue(CommandKind::Create)
        }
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
        // the server's return carries on from here (`restore`)
        Outcome::Accepted if kind == CommandKind::Reinstall => Decision::Converged,
        // what the provider took it shows in its own time, and until then the server looks as it did
        Outcome::Accepted if now.since(last.last_at) < policy.shows_within_ms => wait(now, policy.first_wait_ms),
        Outcome::Accepted if kind == CommandKind::Create => Decision::NeedsReview(ReviewReason::OrderNotSeen),
        Outcome::Accepted => Decision::NeedsReview(ReviewReason::EndNotSeen),
        Outcome::Refused if last.attempts >= policy.attempts_of(kind) => {
            Decision::NeedsReview(ReviewReason::AttemptsSpent(kind))
        }
        Outcome::Refused => {
            let next_at = last.last_at.after(policy.wait_after_refusal(kind, last.attempts));
            if now < next_at {
                Decision::WaitUntil { at: next_at }
            } else {
                send(last.attempts + 1)
            }
        }
    }
}

/// No server at the provider for an ended allocation. A runner stops stepping an allocation once it is converged, so one
/// whose order was taken stays open until the provider itself says that server is gone: a name nobody answers to is no
/// proof that nothing is paid for.
fn ended_without_a_server(
    observed: Observed,
    pending: &[Pending<OnController>],
    policy: &Policy,
    now: At<OnController>,
) -> Decision {
    let order = pending
        .iter()
        .find(|p| p.kind == CommandKind::Create && p.last != Outcome::Refused);
    match order {
        None => Decision::Converged,
        Some(order) if order.last == Outcome::Unknown => {
            Decision::NeedsReview(ReviewReason::UnknownOutcome(CommandKind::Create))
        }
        // it was there to be ended; one just ordered may not show under its own id yet either
        Some(_) if observed == Observed::Gone && took(pending, CommandKind::Cancel) => Decision::Converged,
        Some(order) if now.since(order.last_at) < policy.shows_within_ms => wait(now, policy.first_wait_ms),
        Some(_) if observed == Observed::Gone => Decision::Converged,
        Some(_) => Decision::NeedsReview(ReviewReason::OrderNotSeen),
    }
}

/// The provider took a command of this kind for the allocation.
fn took(pending: &[Pending<OnController>], kind: CommandKind) -> bool {
    pending.iter().any(|p| p.kind == kind && p.last == Outcome::Accepted)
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
