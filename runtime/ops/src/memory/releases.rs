//! The releases of the memory journal, by the rules of migrations `0053_ops_releases.sql` and
//! `0054_ops_releases_refused.sql`. It takes a release's word for what it says: that a manifest names the row it is kept
//! in is the database's to hold, and so is why a host refused one.

use crate::journal::{AttemptState, JournalFault};
use crate::releases::{takes_releases, Offered, ReleaseEnded, ReleaseKept, ReleaseReserved, Releases, SignedRelease};
use crate::state::{AllocationId, CommandKind, Generation};

use super::MemoryJournal;

/// One number of a server's, and what became of it. Its place in the list is the number.
#[derive(Debug)]
pub(super) struct Given {
    generation: Generation,
    /// The release it goes back to, as its number came with it.
    way_back: Option<u64>,
    signed: Option<SignedRelease>,
    offered: Offered,
    ended: Option<ReleaseEnded>,
}

/// Why the journal takes no release for a server now.
enum NotNow {
    Stale,
    Held,
    Unadopted,
}

impl MemoryJournal {
    fn takes_release(&self, allocation: &AllocationId, seen: Generation) -> Result<(), NotNow> {
        let authority = self.authorities.get(allocation).ok_or(NotNow::Unadopted)?;
        if authority.generation != seen {
            Err(NotNow::Stale)
        } else if takes_releases(authority.stage) {
            Ok(())
        } else {
            Err(NotNow::Held)
        }
    }

    /// Whether the server's host said that the newest release kept under `generation` is healthy. True when none was:
    /// there is nothing to run.
    pub(super) fn runs_its_newest(&self, allocation: &AllocationId, generation: Generation) -> bool {
        let mut given = self.releases.get(allocation).into_iter().flatten().rev();
        given
            .find(|one| one.generation == generation && one.signed.is_some())
            .is_none_or(|newest| newest.ended == Some(ReleaseEnded::Healthy))
    }

    /// The generation whose reinstall emptied the server's disk last.
    fn wiped_under(&self, allocation: &AllocationId) -> Option<Generation> {
        self.attempts
            .iter()
            .filter(|one| one.intent.allocation == *allocation && one.intent.kind == CommandKind::Reinstall)
            .filter(|one| one.state == AttemptState::Accepted)
            .map(|one| one.intent.generation)
            .max()
    }

    /// The release the server's next one goes back to: the last its host said is healthy, of those its disk may still
    /// hold. Not one from before a reinstall emptied it, nor one no newer than what its host would not go back to.
    fn way_back(&self, allocation: &AllocationId) -> Option<u64> {
        let given = self.releases.get(allocation)?;
        let wiped_under = self.wiped_under(allocation);
        let would_not = given.iter().filter(|one| one.ended == Some(ReleaseEnded::NoWayBack));
        let refused = would_not.filter_map(|one| one.way_back).max();
        (1u64..)
            .zip(given)
            .filter(|(_, one)| one.ended == Some(ReleaseEnded::Healthy) && Some(one.generation) >= wiped_under)
            .map(|(sequence, _)| sequence)
            .filter(|sequence| Some(*sequence) > refused)
            .last()
    }

    fn given(&mut self, allocation: &AllocationId, sequence: u64) -> Option<&mut Given> {
        let place = usize::try_from(sequence).ok()?.checked_sub(1)?;
        self.releases.get_mut(allocation)?.get_mut(place)
    }

    /// When the product offers the release kept under `sequence`; none when nothing is.
    pub fn offers(&self, allocation: &AllocationId, sequence: u64) -> Option<Offered> {
        let place = usize::try_from(sequence).ok()?.checked_sub(1)?;
        let given = self.releases.get(allocation)?.get(place)?;
        given.signed.as_ref().map(|_| given.offered)
    }

    /// `ops_release_report` and `ops_release_refuse`, for the host that is in, and `ops_release_put_off`: the first word on
    /// a kept release stands. Whether this one does. A host is heard of any it may have had, since its disk was emptied;
    /// the product puts off what it offers, which is the present generation's.
    pub fn release_ends(&mut self, allocation: &AllocationId, sequence: u64, ended: ReleaseEnded) -> bool {
        let since = if ended == ReleaseEnded::CustomerBusy {
            self.generation(allocation)
        } else {
            self.wiped_under(allocation)
        };
        match self.given(allocation, sequence) {
            Some(given) if given.signed.is_some() && Some(given.generation) >= since => {
                *given.ended.get_or_insert(ended) == ended
            }
            _ => false,
        }
    }
}

impl Releases for MemoryJournal {
    fn reserve_release(
        &mut self,
        allocation: &AllocationId,
        seen: Generation,
    ) -> Result<ReleaseReserved, JournalFault> {
        match self.takes_release(allocation, seen) {
            Err(NotNow::Stale) => return Ok(ReleaseReserved::Stale),
            Err(NotNow::Held) => return Ok(ReleaseReserved::Held),
            Err(NotNow::Unadopted) => return Ok(ReleaseReserved::Unadopted),
            Ok(()) => {}
        }
        let healthy = self.way_back(allocation);
        let given = self.releases.entry(allocation.clone()).or_default();
        given.push(Given {
            generation: seen,
            way_back: healthy,
            signed: None,
            offered: Offered::OnceQuiet,
            ended: None,
        });
        Ok(ReleaseReserved::Reserved {
            sequence: given.len() as u64,
            healthy,
        })
    }

    fn keep_release(
        &mut self,
        allocation: &AllocationId,
        seen: Generation,
        sequence: u64,
        release: &SignedRelease,
        offered: Offered,
    ) -> Result<ReleaseKept, JournalFault> {
        match self.takes_release(allocation, seen) {
            Err(NotNow::Stale) => return Ok(ReleaseKept::Stale),
            Err(NotNow::Held) => return Ok(ReleaseKept::Held),
            Err(NotNow::Unadopted) => return Ok(ReleaseKept::Unadopted),
            Ok(()) => {}
        }
        Ok(match self.given(allocation, sequence) {
            Some(given) if given.generation == seen => {
                if given.signed.get_or_insert_with(|| release.clone()) == release {
                    // the operator's word is only ever added
                    if offered == Offered::OverWork {
                        given.offered = offered;
                    }
                    ReleaseKept::Kept
                } else {
                    ReleaseKept::Taken
                }
            }
            _ => ReleaseKept::Unreserved,
        })
    }
}
