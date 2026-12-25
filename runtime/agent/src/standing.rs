//! Where the host stands, read from the agent's journal alone: the release it goes back to, and how far the last one it
//! began went. A line that nothing here writes after the ones before it leaves the journal unexplained, and nothing is
//! done on it.

use crate::release::{Digest, ReleaseId, Sequence};

/// How often a step is tried, however each try ended: an error, or the host going down in the middle of it. Written
/// before the try, so a release that takes the host down is counted by the boots it cost.
const TRIES: u8 = 3;

/// One line of the agent's journal.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Entry {
    /// The release's artifact is kept on the host and its first step may run.
    Begun(Begun),
    /// The step is about to run. The step after the last action is the health check.
    Tried {
        release: ReleaseId,
        step: u16,
    },
    StepDone {
        release: ReleaseId,
        step: u16,
    },
    Healthy(ReleaseId),
    /// The host did not answer after the release, or a step was tried `TRIES` times and never ended.
    Unhealthy(ReleaseId),
    /// The generation it was issued under ended while it was half applied: it is taken back, whatever its steps came to.
    Withdrawn(ReleaseId),
    /// The release is about to be taken back.
    GoingBack(ReleaseId),
    /// The release was unhealthy and `to`, the healthy one before it, was put back.
    RolledBack {
        from: ReleaseId,
        to: ReleaseId,
    },
}

/// What the journal keeps of a release it begins: its place among its server's releases, which is also where its files
/// are kept, the digest of its artifact, and the release it goes back to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Begun {
    pub release: ReleaseId,
    pub sequence: Sequence,
    pub digest: Digest,
    pub rollback: Option<ReleaseId>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Progress {
    Running { done: u16, tries: u8 },
    GoingBack { tries: u8 },
    Healthy,
    RolledBack,
}

/// The journal holds a line nothing here writes after the ones before it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Unexplained;

#[derive(Clone, Copy, Debug)]
pub(crate) struct Last<'j> {
    pub begun: &'j Begun,
    pub progress: Progress,
}

impl Last<'_> {
    /// Unhealthy with nothing to go back to, or going back was tried `TRIES` times and never ended.
    pub fn is_stuck(&self) -> bool {
        matches!(self.progress, Progress::GoingBack { tries } if tries >= TRIES || self.begun.rollback.is_none())
    }

    /// Nothing more is done for this release, so a newer one may begin.
    pub fn is_settled(&self) -> bool {
        matches!(self.progress, Progress::Healthy | Progress::RolledBack) || self.is_stuck()
    }

    /// Whether the step it stands at was tried as often as it may be.
    pub fn is_spent(&self) -> bool {
        matches!(self.progress, Progress::Running { tries, .. } if tries >= TRIES)
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Standing<'j> {
    healthy: Option<&'j Begun>,
    pub last: Option<Last<'j>>,
}

impl<'j> Standing<'j> {
    pub fn of(journal: &'j [Entry]) -> Result<Self, Unexplained> {
        journal.iter().try_fold(Standing::default(), Standing::after)
    }

    /// The healthy release the host can be put back to: none while it is left in one that failed.
    pub fn way_back(&self) -> Option<&'j Begun> {
        match self.last {
            Some(last) if last.is_stuck() => None,
            _ => self.healthy,
        }
    }

    fn after(self, entry: &'j Entry) -> Result<Self, Unexplained> {
        if let Entry::Begun(begun) = entry {
            return self.beginning(begun);
        }
        let last = self.last.ok_or(Unexplained)?;
        let progress = last.after(entry)?;
        Ok(Standing {
            healthy: if progress == Progress::Healthy {
                Some(last.begun)
            } else {
                self.healthy
            },
            last: Some(Last { progress, ..last }),
        })
    }

    fn beginning(self, begun: &'j Begun) -> Result<Self, Unexplained> {
        let follows = self
            .last
            .is_none_or(|last| last.is_settled() && last.begun.sequence < begun.sequence);
        let healthy = self.way_back();
        let goes_back_to_it = begun.rollback.is_none() || begun.rollback.as_ref() == healthy.map(|b| &b.release);
        if !follows || !goes_back_to_it {
            return Err(Unexplained);
        }
        let progress = Progress::Running { done: 0, tries: 0 };
        Ok(Standing {
            healthy,
            last: Some(Last { begun, progress }),
        })
    }
}

impl Last<'_> {
    fn after(&self, entry: &Entry) -> Result<Progress, Unexplained> {
        let is_mine = |release: &ReleaseId| *release == self.begun.release;
        match (self.progress, entry) {
            (Progress::Running { done, tries }, Entry::Tried { release, step })
                if is_mine(release) && *step == done && tries < TRIES =>
            {
                Ok(Progress::Running { done, tries: tries + 1 })
            }
            (Progress::Running { done, tries }, Entry::StepDone { release, step })
                if is_mine(release) && *step == done && tries > 0 =>
            {
                let done = done.checked_add(1).ok_or(Unexplained)?;
                Ok(Progress::Running { done, tries: 0 })
            }
            (Progress::Running { tries, .. }, Entry::Healthy(release)) if is_mine(release) && tries > 0 => {
                Ok(Progress::Healthy)
            }
            (Progress::Running { tries, .. }, Entry::Unhealthy(release)) if is_mine(release) && tries > 0 => {
                Ok(Progress::GoingBack { tries: 0 })
            }
            (Progress::Running { .. }, Entry::Withdrawn(release)) if is_mine(release) => {
                Ok(Progress::GoingBack { tries: 0 })
            }
            (Progress::GoingBack { tries }, Entry::GoingBack(release)) if is_mine(release) && !self.is_stuck() => {
                Ok(Progress::GoingBack { tries: tries + 1 })
            }
            (Progress::GoingBack { tries }, Entry::RolledBack { from, to })
                if is_mine(from) && self.begun.rollback.as_ref() == Some(to) && tries > 0 =>
            {
                Ok(Progress::RolledBack)
            }
            _ => Err(Unexplained),
        }
    }
}
