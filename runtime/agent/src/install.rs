//! Applying a verified release a step at a time, decided from the journal alone, so a reboot changes nothing but the
//! step that was running: it runs again whole (every allowlisted action is idempotent). A release is applied only once
//! healthy; an unhealthy one rolls back once; nothing loops on its own.

use crate::release::{Action, Manifest, ReleaseId};
use crate::verify::Verified;

/// One line of the agent's journal, written after the thing it names is done.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Entry {
    Begun(ReleaseId),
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

/// The next thing to do for a verified release, from the journal as the disk holds it.
pub fn next_step(release: &Verified<'_>, journal: &[Entry]) -> Next {
    let manifest = release.manifest();
    let last_begun = journal.iter().enumerate().rev().find_map(|(at, entry)| match entry {
        Entry::Begun(release) => Some((at, release)),
        _ => None,
    });
    let Some((at, current)) = last_begun else {
        return Next::Begin;
    };
    let since = journal.get(at + 1..).unwrap_or_default();
    let Some(progress) = Progress::of(current, since) else {
        return Next::NeedsReview;
    };
    if *current != manifest.release {
        return if progress.is_settled() {
            Next::Begin
        } else {
            Next::Busy(current.clone())
        };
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
