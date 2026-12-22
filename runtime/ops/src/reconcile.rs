//! One step of the controller for one allocation: read the journal, ask the provider, settle what an earlier step left
//! open, plan, and send at most one command, reserved first. The deep module of this crate: everything a runner does
//! for an allocation is this call, and nothing in it is sent twice whatever a provider or another controller does.
//! Every time it takes or answers is on the controller's own clock, `now`: the journal's are moved onto it at the
//! read, so a clock that runs ahead or behind the database's neither skips a wait nor holds back a lease that ended.

use crate::clock::{At, OnController};
use crate::journal::{Holder, Journal, JournalFault, OpenIntent, Reservation, Settle, Ticket};
use crate::plan::{plan, Decision, Policy, ReviewReason};
use crate::provider::{Answer, Lookup, Provider};
use crate::state::{CommandKind, Desired, Intent, Observed, Outcome};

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
    /// The claim moved or the lease ended first: the next holder reclaims the intent and settles it by a lookup.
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
    /// What became of a command an earlier step left open was read at the provider and written. A lookup finds only
    /// what the provider took, so an order or a cancel is settled as accepted; a reinstall is as its provider says.
    Settled { intent: Intent, outcome: Outcome },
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
    let lookup = match provider.lookup(&desired.allocation) {
        Ok(found) => found,
        Err(_) => {
            return Step::ProviderDown {
                retry_at: now.after(me.policy.first_wait_ms),
            }
        }
    };
    if let Some(open) = &snapshot.open {
        return resolve_open(open, &lookup, journal, me, now);
    }
    let observed = match lookup {
        Lookup::Nothing => Observed::NoServer,
        Lookup::Server { ending: true, .. } => Observed::Ending,
        Lookup::Server { status, .. } => Observed::Server(status),
        Lookup::Several => Observed::Several,
    };
    match plan(desired, snapshot.generation, observed, &snapshot.last, &me.policy, now) {
        Decision::Send(intent) => send(intent, journal, provider, me),
        other => Step::Planned(other),
    }
}

/// A command is in flight or its answer was lost. Nothing new is planned until it is settled, from what the provider
/// holds now, by the controller that holds it (taking it over once its lease ended): an order by the server it made, a
/// cancel by no server or by one whose end the provider named (`W-231`). An unknown answer no lookup can settle goes to
/// a person, and any controller may say so without writing; it is never sent again.
fn resolve_open<J: Journal>(
    open: &OpenIntent<OnController>,
    lookup: &Lookup,
    journal: &mut J,
    me: &Controller,
    now: At<OnController>,
) -> Step {
    let review = Step::Planned(Decision::NeedsReview(ReviewReason::UnknownOutcome(open.intent.kind)));
    let found = match (open.intent.kind, lookup) {
        (CommandKind::Create, Lookup::Server { reference, .. }) => Some(Settle::Accepted(Some(reference.clone()))),
        (CommandKind::Cancel, Lookup::Nothing) => Some(Settle::Accepted(None)),
        // cancelled, a server runs on until the day its provider named
        (
            CommandKind::Cancel,
            Lookup::Server {
                reference,
                ending: true,
                ..
            },
        ) => Some(Settle::Accepted(Some(reference.clone()))),
        _ => None,
    };
    if found.is_none() && open.unknown {
        return review;
    }
    let ticket = match take(open, journal, me, now) {
        Ok(ticket) => ticket,
        Err(step) => return step,
    };
    let Some(outcome) = found else {
        // its holder vanished before writing: say what is known
        return match journal.settle(ticket, Settle::Unknown) {
            Err(fault) => Step::JournalDown(fault),
            Ok(_) => review,
        };
    };
    match journal.settle(ticket, outcome) {
        Ok(true) => Step::Settled {
            intent: open.intent.clone(),
            outcome: Outcome::Accepted,
        },
        Ok(false) => Step::Occupied {
            until: open.leased_until,
        },
        Err(fault) => Step::JournalDown(fault),
    }
}

/// A command in flight that another step settles: a reinstall for the desired state, an order or a cancel for a return.
/// It is waited for while its lease runs, and looked at again after the policy's first wait once it ended.
pub(crate) fn left_to_its_own(open: &OpenIntent<OnController>, me: &Controller, now: At<OnController>) -> Step {
    Step::Occupied {
        until: open.leased_until.max(now.after(me.policy.first_wait_ms)),
    }
}

/// The right to write an open intent: this controller's own claim while its lease runs, a reclaimed one once it ended.
fn take<J: Journal>(
    open: &OpenIntent<OnController>,
    journal: &mut J,
    me: &Controller,
    now: At<OnController>,
) -> Result<Ticket, Step> {
    let occupied = Step::Occupied {
        until: open.leased_until,
    };
    if open.leased_until > now {
        return if open.holder == me.holder {
            Ok(Ticket {
                intent_id: open.id,
                claim: open.claim,
            })
        } else {
            Err(occupied)
        };
    }
    match journal.reclaim(open.id, &me.holder, me.lease_ms) {
        Ok(Some(ticket)) => Ok(ticket),
        Ok(None) => Err(occupied),
        Err(fault) => Err(Step::JournalDown(fault)),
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
        Answer::Accepted(reference) => Settle::Accepted(Some(reference.clone())),
        Answer::Refused => Settle::Refused,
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
