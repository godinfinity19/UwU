//! The newest release a component of this host was installed from, as Root keeps it beside the component's stack file
//! (`<component>.newest`). The agent's journal says as much, and only to an agent that asks it: this is what Root goes
//! by when the agent hands over a release that is signed and was replaced since. One for each component, because the
//! service manager runs one install of a component at a time and two components' side by side.

use crate::release::{Manifest, ReleaseId, Sequence, NONE};

#[derive(Debug)]
pub(crate) struct Newest {
    sequence: Sequence,
    /// The release it goes back to, as its signed manifest names it.
    rollback: Option<ReleaseId>,
}

impl Newest {
    pub fn of(manifest: &Manifest) -> Self {
        Newest {
            sequence: manifest.sequence,
            rollback: manifest.rollback.clone(),
        }
    }

    /// Whether the component may be installed from this release: as new or newer, or the one way back from the newest.
    pub fn admits(&self, manifest: &Manifest) -> bool {
        manifest.sequence >= self.sequence || self.rollback.as_ref() == Some(&manifest.release)
    }

    pub fn is_before(&self, manifest: &Manifest) -> bool {
        self.sequence < manifest.sequence
    }

    /// What `line` wrote, and no other spelling.
    pub fn read(text: &str) -> Option<Self> {
        let (sequence, rollback) = text.strip_suffix('\n')?.split_once(' ')?;
        let newest = Newest {
            sequence: Sequence(sequence.parse().ok()?),
            rollback: match rollback {
                NONE => None,
                name => Some(ReleaseId::parse(name).ok()?),
            },
        };
        (newest.line() == text).then_some(newest)
    }

    pub fn line(&self) -> String {
        let rollback = self.rollback.as_ref().map_or(NONE, ReleaseId::as_str);
        format!("{} {rollback}\n", self.sequence.0)
    }
}
