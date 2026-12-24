//! A server's return to the company (ADR-209, `NewVisionRust/MASTER-PLAN.md` §6): the owner approved that what stands
//! on their server is wiped, and the provider reinstalls it. `restore` is one step of that return, from the approval to
//! the server its owner may resume: it sends the reinstall, or asks the provider what became of one whose answer was
//! lost, or, once the provider took it, moves the server on, and then checks the host it installed (`check`, ADR-220).
//!
//! The reinstall is the one command that wipes a server and cannot be taken back, so it is never sent on a guess. The
//! journal reserves it only at the approval and once in a generation, and an answer lost is settled by the host it
//! installed, whose token no other host was given, or by the provider's own record of that reinstall. One that neither
//! speaks for stays unknown: it is asked about again and never resent, until a person who looked says what became of it
//! (`ops_reinstall_found`, migration `0051`).

use std::collections::BTreeMap;
use std::ops::ControlFlow;

use crate::authority::{Event, Stage};
use crate::check::check;
use crate::clock::{At, OnController};
use crate::handover::{stages_waiting, Waiting};
use crate::journal::{
    Authorities, AuthorityMoved, Handover, Handovers, HostSeen, Journal, OpenIntent, Rebuild, Rebuilds, Settle,
    LEASE_MS,
};
use crate::plan::{backoff, next_attempt, Decision, ReviewReason};
use crate::provider::{Answer, Provider};
use crate::reconcile::{left_to_its_own, send, Controller, Step};
use crate::rounds::{Round, Rounds, Turn};
use crate::runner::BadPace;
use crate::state::{AllocationId, CommandKind, Outcome};

/// What one step of a server's return did.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RestoreStep {
    /// A step on the reinstall itself, sent, settled, waited for or left to a person; or a journal or a provider that
    /// did not answer, wherever the return had come to.
    Reinstall(Step),
    /// The server's next move asked of the journal, with its answer: its rebuild begun, verified or failed, or the
    /// server restored or not.
    Asked(Event, AuthorityMoved),
    /// The host the reinstall installed has not done what the stage waits for: shown itself, been let in, or said that its
    /// newest release is healthy. The provider was asked nothing.
    HostUnseen,
    /// That host was heard, and the provider, asked, does not say yet that it runs the server.
    HostUnready { until: At<OnController> },
}

impl RestoreStep {
    fn is_fault(&self) -> bool {
        match self {
            RestoreStep::Reinstall(step) => step.is_fault(),
            RestoreStep::Asked(..) | RestoreStep::HostUnseen | RestoreStep::HostUnready { .. } => false,
        }
    }

    /// When the server's next step can say anything new, for a step that left it waiting.
    fn waits_until(&self, me: &Controller, now: At<OnController>) -> Option<At<OnController>> {
        match self {
            RestoreStep::Reinstall(Step::Occupied { until } | Step::Planned(Decision::WaitUntil { at: until })) => {
                Some(*until)
            }
            RestoreStep::HostUnready { until } => Some(*until),
            // only its owner can ask again, which moves the server
            RestoreStep::Reinstall(Step::Planned(Decision::NeedsReview(ReviewReason::AttemptsSpent(_)))) => {
                Some(now.after(me.policy.longest_wait_ms))
            }
            _ => None,
        }
    }
}

/// One step of the return of a server its list read as `listed`: at most one command, or one question, to the provider.
/// A rebuilt server is checked, and any other is stepped towards its reinstall, which the journal alone gives.
pub fn restore<S, P>(
    listed: &Handover,
    store: &mut S,
    provider: &mut P,
    me: &Controller,
    now: At<OnController>,
) -> RestoreStep
where
    S: Journal + Authorities + Rebuilds,
    P: Provider,
{
    let Handover {
        allocation, authority, ..
    } = listed;
    if matches!(authority.stage, Stage::Rebuilding | Stage::Verifying) {
        return check(listed, store, provider, me, now);
    }
    let snapshot = match store.read(allocation) {
        Ok(Some(snapshot)) => snapshot.on_clock(now),
        Ok(None) => return RestoreStep::Reinstall(Step::Unadopted),
        Err(fault) => return RestoreStep::Reinstall(Step::JournalDown(fault)),
    };
    if let Some(open) = &snapshot.open {
        return RestoreStep::Reinstall(match open.intent.kind {
            CommandKind::Reinstall => settle_open(open, store, provider, me, now),
            CommandKind::Create | CommandKind::Cancel => left_to_its_own(open, me, now),
        });
    }
    let kind = CommandKind::Reinstall;
    RestoreStep::Reinstall(
        match next_attempt(allocation, authority.generation, kind, &snapshot.last, &me.policy, now) {
            Decision::Send(intent) => send(intent, store, provider, me),
            Decision::Converged => {
                return ask(listed, store, Event::ReinstallSubmitted);
            }
            other => Step::Planned(other),
        },
    )
}

/// Asks the journal to move the server on by `event`, from the revision its list read.
pub(crate) fn ask<S: Authorities>(listed: &Handover, store: &mut S, event: Event) -> RestoreStep {
    match store.move_authority(&listed.allocation, listed.authority.revision, event) {
        Ok(answer) => RestoreStep::Asked(event, answer),
        Err(fault) => RestoreStep::Reinstall(Step::JournalDown(fault)),
    }
}

/// The server's reinstall is in flight, or its answer was lost. The journal lets nobody take it over while its lease
/// runs, since whoever sent it may still be sending it; once it ended, this controller takes it over, which records it
/// as unknown, and learns what became of it.
fn settle_open<S, P>(
    open: &OpenIntent<OnController>,
    store: &mut S,
    provider: &mut P,
    me: &Controller,
    now: At<OnController>,
) -> Step
where
    S: Journal + Rebuilds,
    P: Provider,
{
    // each time it was taken over and stayed unknown makes the next question later, however often a controller restarts
    let taken_over = u32::try_from(open.claim).unwrap_or(u32::MAX);
    let lease_ms = backoff(taken_over, &me.policy).max(me.lease_ms).min(*LEASE_MS.end());
    let ticket = match store.reclaim(open.id, &me.holder, lease_ms) {
        Ok(Some(ticket)) => ticket,
        Ok(None) => {
            return Step::Occupied {
                until: open.leased_until,
            }
        }
        Err(fault) => return Step::JournalDown(fault),
    };
    let settle = match store.rebuild(&open.intent.allocation) {
        // the host stands above the provider's record, which may name the reinstall late: a second one would wipe it
        Ok(Some(Rebuild {
            host: HostSeen::Heard, ..
        })) => Settle::Accepted(None),
        Ok(_) => match provider.outcome(&open.intent) {
            Ok(Answer::Accepted(reference)) => Settle::Accepted(Some(reference)),
            Ok(Answer::Refused) => Settle::Refused,
            Ok(Answer::Lost) => {
                return Step::Planned(Decision::NeedsReview(ReviewReason::UnknownOutcome(open.intent.kind)));
            }
            Err(_) => {
                return Step::ProviderDown {
                    retry_at: now.after(lease_ms),
                }
            }
        },
        Err(fault) => return Step::JournalDown(fault),
    };
    let outcome = if settle == Settle::Refused {
        Outcome::Refused
    } else {
        Outcome::Accepted
    };
    match store.settle(ticket, settle) {
        Ok(true) => Step::Settled {
            intent: open.intent.clone(),
            outcome,
        },
        Ok(false) => Step::Occupied {
            until: open.leased_until,
        },
        Err(fault) => Step::JournalDown(fault),
    }
}

/// One step the lane took, for the log: the server as its round read it, when the step began and what it did.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Returning {
    pub handover: Handover,
    pub at: At<OnController>,
    pub step: RestoreStep,
}

/// What one round of the lane did.
pub type RestoreTick = Round<Returning>;

/// Steps every server on its way back, a few of them a round, each step at most one request to the door. A server whose
/// step can say nothing new for now is passed over until it can, and one whose new host was not seen is passed over as
/// soon as the journal says so, so the ones that wait, however many, take no place from one that can move.
#[derive(Debug)]
pub struct Restorer {
    me: Controller,
    rounds: Rounds,
    /// Until when each server that only waits is passed over, while it stands at the revision it was stepped at.
    waiting: BTreeMap<AllocationId, (u64, At<OnController>)>,
}

impl Restorer {
    /// A lane that is `me` in the journal, reading at most `page` servers a round and stepping at most `steps`.
    pub fn new(me: Controller, page: usize, steps: usize) -> Result<Restorer, BadPace> {
        if page == 0 || steps == 0 {
            return Err(BadPace("a restorer reads and steps at least one server a round"));
        }
        let stages = stages_waiting(|waiting| waiting == Waiting::Return);
        Ok(Restorer {
            me,
            rounds: Rounds::new(stages, page, steps),
            waiting: BTreeMap::new(),
        })
    }

    /// One round over the list. `clock` is read before each step, since a step can take a minute; `told` hears each
    /// step as soon as it is taken, and a `Break` ends the round there.
    pub fn tick<S, P>(
        &mut self,
        store: &mut S,
        provider: &mut P,
        mut clock: impl FnMut() -> At<OnController>,
        told: impl FnMut(&Returning) -> ControlFlow<()>,
    ) -> RestoreTick
    where
        S: Handovers + Journal + Authorities + Rebuilds,
        P: Provider,
    {
        let started = clock();
        let (me, waiting) = (&self.me, &mut self.waiting);
        waiting.retain(|_, (_, until)| *until > started);
        let turn = |store: &mut S, handover: Handover| {
            let revision = handover.authority.revision;
            if waiting.get(&handover.allocation).is_some_and(|(at, _)| *at == revision) {
                return Turn::Passed;
            }
            let at = clock();
            let step = restore(&handover, store, provider, me, at);
            if step == RestoreStep::HostUnseen {
                return Turn::Passed;
            }
            if let Some(until) = step.waits_until(me, at) {
                waiting.insert(handover.allocation.clone(), (revision, until));
            }
            let faulted = step.is_fault();
            let returning = Returning { handover, at, step };
            if faulted {
                Turn::Faulted(returning)
            } else {
                Turn::Took(returning)
            }
        };
        self.rounds.tick(store, turn, told)
    }
}
