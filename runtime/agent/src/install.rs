//! Applying a verified release a step at a time, decided from the journal alone, so a reboot changes nothing but the
//! step that was running: it runs again whole (every allowlisted action is idempotent). A release is applied only once
//! healthy; an unhealthy one rolls back once; nothing loops on its own. A signature says who issued a release and not
//! that it is the latest, so an older one is refused by its number (`Sequence`), read from the same journal.

use std::cmp::Ordering;

use crate::release::{Action, Manifest, ReleaseId, Sequence};
use crate::verify::Verified;

/// One line of the agent's journal, written after the thing it names is done.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Entry {
    Begun {
        release: ReleaseId,
        sequence: Sequence,
    },
    StepDone {
        release: ReleaseId,
        step: u16,
    },
    Healthy(ReleaseId),
    Unhealthy(ReleaseId),
    /// The release was unhealthy and `to`, the last compatible one, was put back.
    RolledBack {
        from: ReleaseId,
        to: ReleaseId,
    },
}

/// What the agent does next for a release.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Next {
    /// Write `Begun`, then run step 0.
    Begin,
    Run {
        step: u16,
        action: Action,
    },
    CheckHealth,
    Applied,
    RollBack(ReleaseId),
    /// Another release is half applied; it is finished or rolled back first.
    Busy(ReleaseId),
    /// This release was signed before one the host has already begun: a replay, or one delivered late.
    Superseded(ReleaseId),
    /// The journal says something no step explains, or the rollback is spent: a person looks.
    NeedsReview,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Outcome {
    Healthy,
    Unhealthy,
    RolledBack,
}

/// How far the last begun release went, or `None` when the journal skips or mixes steps.
struct Progress {
    done: usize,
    outcome: Option<Outcome>,
}

impl Progress {
    fn of(release: &ReleaseId, since: &[Entry]) -> Option<Progress> {
        let mut progress = Progress { done: 0, outcome: None };
        for entry in since {
            match entry {
                Entry::StepDone { release: r, step }
                    if r == release && progress.outcome.is_none() && usize::from(*step) == progress.done =>
                {
                    progress.done += 1;
                }
                Entry::Healthy(r) if r == release && progress.outcome.is_none() => {
                    progress.outcome = Some(Outcome::Healthy);
                }
                Entry::Unhealthy(r) if r == release && progress.outcome.is_none() => {
                    progress.outcome = Some(Outcome::Unhealthy);
                }
                Entry::RolledBack { from, .. } if from == release && progress.outcome == Some(Outcome::Unhealthy) => {
                    progress.outcome = Some(Outcome::RolledBack);
                }
                _ => return None,
            }
        }
        Some(progress)
    }

    fn is_settled(&self) -> bool {
        matches!(self.outcome, Some(Outcome::Healthy | Outcome::RolledBack))
    }
}

/// The release the journal began last, and what it says since.
struct LastBegun<'j> {
    release: &'j ReleaseId,
    sequence: Sequence,
    since: &'j [Entry],
}

/// A release begun after one with its number or a higher one: nothing here writes that.
struct OutOfOrder;

fn last_begun(journal: &[Entry]) -> Result<Option<LastBegun<'_>>, OutOfOrder> {
    let mut last: Option<LastBegun<'_>> = None;
    for (at, entry) in journal.iter().enumerate() {
        if let Entry::Begun { release, sequence } = entry {
            if last.is_some_and(|earlier| earlier.sequence >= *sequence) {
                return Err(OutOfOrder);
            }
            last = Some(LastBegun {
                release,
                sequence: *sequence,
                since: journal.get(at + 1..).unwrap_or_default(),
            });
        }
    }
    Ok(last)
}

/// The next thing to do for a verified release, from the journal as the disk holds it.
pub fn next_step(release: &Verified<'_>, journal: &[Entry]) -> Next {
    let manifest = release.manifest();
    let last_begun = match last_begun(journal) {
        Ok(Some(begun)) => begun,
        Ok(None) => return Next::Begin,
        Err(OutOfOrder) => return Next::NeedsReview,
    };
    let current = last_begun.release;
    let Some(progress) = Progress::of(current, last_begun.since) else {
        return Next::NeedsReview;
    };
    match manifest.sequence.cmp(&last_begun.sequence) {
        Ordering::Less => return Next::Superseded(current.clone()),
        Ordering::Greater if progress.is_settled() => return Next::Begin,
        Ordering::Greater => return Next::Busy(current.clone()),
        Ordering::Equal if manifest.release != *current => return Next::NeedsReview,
        Ordering::Equal => {}
    }
    match progress.outcome {
        Some(Outcome::Healthy) => Next::Applied,
        Some(Outcome::RolledBack) => Next::NeedsReview,
        Some(Outcome::Unhealthy) => manifest.rollback.clone().map_or(Next::NeedsReview, Next::RollBack),
        None => run_or_check(manifest, progress.done),
    }
}

fn run_or_check(manifest: &Manifest, done: usize) -> Next {
    match (manifest.actions.get(done), u16::try_from(done)) {
        (Some(action), Ok(step)) => Next::Run { step, action: *action },
        (Some(_), Err(_)) => Next::NeedsReview,
        (None, _) => Next::CheckHealth,
    }
}
