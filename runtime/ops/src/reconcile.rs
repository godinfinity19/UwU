//! One step of the controller for one allocation: read the journal, ask the provider, settle what an earlier step left
//! open, plan, and send at most one command, reserved first. The deep module of this crate: everything a runner does
//! for an allocation is this call, and nothing in it is sent twice whatever a provider or another controller does.
//! Every time it takes or answers is on the controller's own clock, `now`: the journal's are moved onto it at the
//! read, so a clock that runs ahead or behind the database's neither skips a wait nor holds back a lease that ended.

use crate::clock::{At, OnController};
use crate::journal::{Holder, Journal, JournalFault, OpenIntent, Reservation, Settle, LEASE_MS};
use crate::plan::{backoff, plan, Decision, Policy, ReviewReason};
use crate::provider::{Answer, Lookup, Provider};
use crate::state::{CommandKind, Desired, Intent, Observed, Outcome, Pending};

/// Who this controller is and how it waits.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Controller {
    pub holder: Holder,
    pub policy: Policy,
    /// Longer than the provider call's own time limit, within `LEASE_MS`.
    pub lease_ms: u64,
}

/// Whether the outcome of a sent command was written.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Written {
    Yes,
    /// The claim moved or the lease ended first: the next holder takes the intent over and asks what became of it.
    Fenced,
    /// The journal could not be reached, or refused the write; the same as fenced for whoever comes next.
    JournalDown(JournalFault),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Step {
    /// The allocation is not in the journal: nothing is done for it.
    Unadopted,
    /// The journal could not be read or written, for the reason it gave; nothing was sent.
    JournalDown(JournalFault),
    /// The provider could not be asked; nothing was sent.
    ProviderDown { retry_at: At<OnController> },
    /// Another controller holds the command in flight until then.
    Occupied { until: At<OnController> },
    /// What became of a command an earlier step left open was asked and written.
    Settled { intent: Intent, outcome: Outcome },
    /// A command an earlier step left open never left, and its attempt was given back.
    GivenBack { intent: Intent },
    /// Nothing to send: converged, a wait, a review or a stale desired state.
    Planned(Decision),
    /// The journal gave the attempt to no one here.
    Held { intent: Intent, reservation: Reservation },
    Sent {
        intent: Intent,
        answer: Answer,
        written: Written,
    },
}

impl Step {
    /// Whether the step gave its attempt back: the command never left, and is asked for again later under the same
    /// number, however often it is turned down.
    pub(crate) fn gave_back(&self) -> bool {
        matches!(
            self,
            Step::GivenBack { .. }
                | Step::Sent {
                    answer: Answer::TurnedDown(_),
                    written: Written::Yes,
                    ..
                }
        )
    }

    /// Whether the journal or the door did not answer, which says nothing of the server.
    pub(crate) fn is_fault(&self) -> bool {
        matches!(
            self,
            Step::JournalDown(_)
                | Step::ProviderDown { .. }
                | Step::Sent {
                    written: Written::JournalDown(_),
                    ..
                }
        )
    }
}

pub fn reconcile<J: Journal, P: Provider>(
    desired: &Desired,
    journal: &mut J,
    provider: &mut P,
    me: &Controller,
    now: At<OnController>,
) -> Step {
    let snapshot = match journal.read(&desired.allocation) {
        Ok(Some(snapshot)) => snapshot.on_clock(now),
        Ok(None) => return Step::Unadopted,
        Err(fault) => return Step::JournalDown(fault),
    };
    if let Some(reinstall) = snapshot
        .open
        .as_ref()
        .filter(|o| o.intent.kind == CommandKind::Reinstall)
    {
        // no server says in a lookup whether it was wiped: the return it belongs to settles it (`restore`)
        return left_to_its_own(reinstall, me, now);
    }
    if let Some(open) = &snapshot.open {
        return settle_open(open, &snapshot.last, journal, provider, me, now);
    }
    let observed = match provider.lookup(&desired.allocation) {
        Ok(Lookup::Nothing) => Observed::NoServer,
        Ok(Lookup::Gone) => Observed::Gone,
        Ok(Lookup::Server { ending: true, .. }) => Observed::Ending,
        Ok(Lookup::Server { status, .. }) => Observed::Server(status),
        Ok(Lookup::Several) => Observed::Several,
        Err(_) => {
            return Step::ProviderDown {
                retry_at: now.after(me.policy.first_wait_ms),
            }
        }
    };
    match plan(desired, snapshot.generation, observed, &snapshot.last, &me.policy, now) {
        Decision::Send(intent) => send(intent, journal, provider, me),
        other => Step::Planned(other),
    }
}

/// A command is in flight, or its answer was lost: nothing new is planned until what became of it is known, and it is
/// never sent again on a guess. The journal lets nobody take it over while its lease runs, since whoever sent it may
/// still be sending it; once it ended, this controller takes it over, which records it as unknown, and asks whoever
/// sends the commands. While nobody can say, it asks again, and once the provider had its time to show it a person
/// looks.
pub(crate) fn settle_open<J: Journal, P: Provider>(
    open: &OpenIntent<OnController>,
    last: &[Pending<OnController>],
    journal: &mut J,
    provider: &mut P,
    me: &Controller,
    now: At<OnController>,
) -> Step {
    let occupied = Step::Occupied {
        until: open.leased_until,
    };
    // each time it was taken over and stayed unknown makes the next question later, however often a controller restarts
    let taken_over = u32::try_from(open.claim).unwrap_or(u32::MAX);
    let lease_ms = backoff(taken_over, &me.policy).max(me.lease_ms).min(*LEASE_MS.end());
    let ticket = match journal.reclaim(open.id, &me.holder, lease_ms) {
        Ok(Some(ticket)) => ticket,
        Ok(None) => return occupied,
        Err(fault) => return Step::JournalDown(fault),
    };
    let settled = |outcome| Step::Settled {
        intent: open.intent.clone(),
        outcome,
    };
    let (settle, step) = match provider.outcome(&open.intent) {
        Ok(Answer::Accepted(reference)) => (Settle::Accepted(reference), settled(Outcome::Accepted)),
        Ok(Answer::Refused) => (Settle::Refused, settled(Outcome::Refused)),
        Ok(Answer::TurnedDown(_)) => {
            let intent = open.intent.clone();
            (Settle::TurnedDown, Step::GivenBack { intent })
        }
        Ok(Answer::Lost) => return Step::Planned(still_unknown(open.intent.kind, last, lease_ms, &me.policy, now)),
        Err(_) => {
            return Step::ProviderDown {
                retry_at: now.after(lease_ms),
            }
        }
    };
    match journal.settle(ticket, settle) {
        Ok(true) => step,
        Ok(false) => occupied,
        Err(fault) => Step::JournalDown(fault),
    }
}

/// What to do about an open command nobody can say more of: ask again after `lease_ms`, or have a person look once the
/// provider had its time to show it, counted from its reservation.
fn still_unknown(
    kind: CommandKind,
    last: &[Pending<OnController>],
    lease_ms: u64,
    policy: &Policy,
    now: At<OnController>,
) -> Decision {
    let sent = last
        .iter()
        .find(|p| p.kind == kind && p.last == Outcome::Unknown)
        .map(|p| p.last_at);
    match sent {
        Some(sent) if now.since(sent) < policy.shows_within_ms => Decision::WaitUntil {
            at: now.after(lease_ms),
        },
        _ => Decision::NeedsReview(ReviewReason::UnknownOutcome(kind)),
    }
}

/// A command in flight that another step settles: a reinstall for the desired state, an order or a cancel for a return.
/// It is waited for while its lease runs, and looked at again after the policy's first wait once it ended.
pub(crate) fn left_to_its_own(open: &OpenIntent<OnController>, me: &Controller, now: At<OnController>) -> Step {
    Step::Occupied {
        until: open.leased_until.max(now.after(me.policy.first_wait_ms)),
    }
}

/// Reserves `intent` and, once it is this controller's, sends it and writes what the provider answered.
pub(crate) fn send<J: Journal, P: Provider>(
    intent: Intent,
    journal: &mut J,
    provider: &mut P,
    me: &Controller,
) -> Step {
    let ticket = match journal.reserve(&intent, &me.holder, me.lease_ms) {
        Ok(Reservation::Reserved(ticket)) => ticket,
        Ok(reservation) => return Step::Held { intent, reservation },
        Err(fault) => return Step::JournalDown(fault),
    };
    let answer = provider.send(&intent);
    let outcome = match &answer {
        Answer::Accepted(reference) => Settle::Accepted(reference.clone()),
        Answer::Refused => Settle::Refused,
        Answer::TurnedDown(_) => Settle::TurnedDown,
        Answer::Lost => Settle::Unknown,
    };
    let written = match journal.settle(ticket, outcome) {
        Ok(true) => Written::Yes,
        Ok(false) => Written::Fenced,
        Err(fault) => Written::JournalDown(fault),
    };
    Step::Sent {
        intent,
        answer,
        written,
    }
}
