//! What comes next for a verified release, decided from the journal alone, so a reboot changes nothing but the step that
//! was running: it runs again whole (every allowlisted action is idempotent). A release is applied only once healthy;
//! one that is not, or whose step never ends, goes back once to the healthy one before it; nothing loops on its own. A
//! signature says who issued a release and not that it is the latest, so an older one is refused by its number
//! (`Sequence`), read from the same journal.

use std::cmp::Ordering;

use crate::release::{Action, Manifest, ReleaseId};
use crate::standing::{Begun, Entry, Last, Progress, Standing, Unexplained};
use crate::verify::Verified;

/// A release is issued for the deploy at hand: one signed to stay valid longer is not begun, so an old signature cannot
/// be replayed much later.
const VALIDITY_MAX_MS: u64 = 24 * 60 * 60 * 1000;

/// What the agent does next for a release: some work, or nothing more, and why.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Next {
    Do(Work),
    Rest(Verdict),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Work {
    /// Keep the artifact, then write `Begun`.
    Begin,
    /// Write `Tried`, run the action, then write `StepDone`.
    Run { step: u16, action: Action },
    /// Write `Tried`, ask whether the host answers, then write `Healthy` or `Unhealthy`.
    CheckHealth { step: u16 },
    /// The step was tried as often as it may be: write `Unhealthy`.
    GiveUp,
    /// Its generation is over: write `Withdrawn`.
    Withdraw,
    /// Write `GoingBack`, run the actions again with this healthy release's artifact, and once the host answers write
    /// `RolledBack`.
    GoBack(Begun),
}

/// Why the agent does nothing more for a release.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Verdict {
    Applied,
    /// It was unhealthy and this one was put back: a person looks at why.
    RolledBack(ReleaseId),
    /// It was unhealthy and not all of it could be taken back: an engine moved on from the release before it runs on in
    /// this one. Only a newer release, or a clean host, moves the server on.
    Stuck,
    /// Another release is half applied; it is finished or taken back first.
    Busy(ReleaseId),
    /// It was signed before one the host has already begun: a replay, or one delivered late.
    Superseded(ReleaseId),
    /// It came after its time to begin.
    Expired,
    /// It was signed to stay valid for longer than any release is.
    ValidTooLong,
    /// It goes back to a release that is not the last one healthy on this host, so an unhealthy one could not be undone.
    NoWayBack(ReleaseId),
    /// A component of it would be run by images its data is past.
    Outgrown,
    /// The journal holds something nothing here writes: a person looks.
    Unexplained,
}

/// The next thing to do for a verified release, from the journal as the disk holds it.
pub fn next_step(release: &Verified<'_>, journal: &[Entry], now_ms: u64) -> Next {
    decide(release.manifest(), journal, now_ms).unwrap_or(Next::Rest(Verdict::Unexplained))
}

/// The next thing to do for the release this host left half applied under a generation that is over. It is not gone on
/// with, however near its end it was: whoever issued it has no say over this server any more.
pub(crate) fn next_step_back(manifest: &Manifest, journal: &[Entry]) -> Next {
    decide_back(manifest, journal).unwrap_or(Next::Rest(Verdict::Unexplained))
}

fn decide_back(manifest: &Manifest, journal: &[Entry]) -> Result<Next, Unexplained> {
    let standing = Standing::of(journal)?;
    let last = standing.last.ok_or(Unexplained)?;
    if manifest.sequence != last.begun.sequence || !is_the_one(manifest, last.begun) {
        return Err(Unexplained);
    }
    match last.progress {
        Progress::Running { .. } => Ok(Next::Do(Work::Withdraw)),
        _ => go_on(manifest, &standing, last),
    }
}

/// Whether the release begun under this number is this very one.
fn is_the_one(manifest: &Manifest, begun: &Begun) -> bool {
    manifest.release == begun.release && manifest.digest == begun.digest
}

fn decide(manifest: &Manifest, journal: &[Entry], now_ms: u64) -> Result<Next, Unexplained> {
    let standing = Standing::of(journal)?;
    let Some(last) = standing.last else {
        return Ok(begin(manifest, &standing, now_ms));
    };
    match manifest.sequence.cmp(&last.begun.sequence) {
        Ordering::Less => Ok(Next::Rest(Verdict::Superseded(last.begun.release.clone()))),
        Ordering::Greater if last.is_settled() => Ok(begin(manifest, &standing, now_ms)),
        Ordering::Greater => Ok(Next::Rest(Verdict::Busy(last.begun.release.clone()))),
        Ordering::Equal if !is_the_one(manifest, last.begun) => Err(Unexplained),
        Ordering::Equal => go_on(manifest, &standing, last),
    }
}

/// Time is judged only here: a release begun in time is finished after a reboot however late.
fn begin(manifest: &Manifest, standing: &Standing<'_>, now_ms: u64) -> Next {
    let healthy = standing.healthy.map(|begun| &begun.release);
    let refusal = match &manifest.rollback {
        _ if now_ms >= manifest.expires_at_ms => Verdict::Expired,
        _ if manifest.expires_at_ms - now_ms > VALIDITY_MAX_MS => Verdict::ValidTooLong,
        Some(named) if healthy != Some(named) => Verdict::NoWayBack(named.clone()),
        _ => return Next::Do(Work::Begin),
    };
    Next::Rest(refusal)
}

fn go_on(manifest: &Manifest, standing: &Standing<'_>, last: Last<'_>) -> Result<Next, Unexplained> {
    let next = match last.progress {
        Progress::Healthy => Next::Rest(Verdict::Applied),
        Progress::RolledBack => match &last.begun.rollback {
            Some(to) => Next::Rest(Verdict::RolledBack(to.clone())),
            None => return Err(Unexplained),
        },
        Progress::GoingBack { .. } if last.is_stuck() => Next::Rest(Verdict::Stuck),
        Progress::GoingBack { .. } => Next::Do(Work::GoBack(standing.healthy.ok_or(Unexplained)?.clone())),
        Progress::Running { .. } if last.is_spent() => Next::Do(Work::GiveUp),
        Progress::Running { done, .. } => Next::Do(match manifest.actions.get(usize::from(done)) {
            Some(action) => Work::Run {
                step: done,
                action: *action,
            },
            None if usize::from(done) == manifest.actions.len() => Work::CheckHealth { step: done },
            None => return Err(Unexplained),
        }),
    };
    Ok(next)
}
