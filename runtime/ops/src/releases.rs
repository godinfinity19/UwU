//! The port to what each managed server is to run (migration `0053_ops_releases.sql`, W-221). A host tells an old release
//! from a new one by its number alone, so a number is given once, before anything is signed, and never again; what was
//! signed is kept under it once, for the server's present generation. Its host is offered it by the product, once the
//! customer's work leaves room for it or its operator said not to wait, and says there how it ended, or that it would not
//! apply it (migration `0054_ops_releases_refused.sql`, W-321).

use crate::authority::Stage;
use crate::journal::JournalFault;
use crate::state::{AllocationId, Generation};

/// A release as it travels to its host: the manifest's very bytes, the signature over them, and the artifact they name
/// by its digest.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SignedRelease {
    pub manifest: String,
    pub signature: [u8; 64],
    pub artifact: String,
}

/// When the product offers a release to its host, which stops whatever a component it changes is in the middle of.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Offered {
    /// Once no work of the customer's is under way; and when there always is, the release is put off, never applied.
    OnceQuiet,
    /// At once, over that work: its operator's word, given as the release is issued.
    OverWork,
}

/// The journal's answer when a number is asked for, the words of `ops_release_reserve`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReleaseReserved {
    /// The number is the caller's, to sign under or to leave unused.
    Reserved {
        sequence: u64,
        /// The release it goes back to: the last the server's host said is healthy, of those its disk may still hold.
        healthy: Option<u64>,
    },
    /// The generation moved since the one the caller saw.
    Stale,
    /// The server is its customer's, or on its way there or back.
    Held,
    /// The server is not in the journal.
    Unadopted,
}

/// The journal's answer when a signed release is to be kept, the words of `ops_release_keep`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReleaseKept {
    /// Kept under its number, now or before.
    Kept,
    /// Another release was kept under the number.
    Taken,
    /// The number was never given under this generation.
    Unreserved,
    Stale,
    Held,
    Unadopted,
}

/// How a release ended: on its host, in the host's word, or before it, in the product's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReleaseEnded {
    Healthy,
    /// It did not take, and the host runs the one before it.
    RolledBack,
    /// It did not take, and the host could not go back with all of it. What works of it runs on there, the engine too.
    Stuck,
    /// The host would not apply it, and nothing ran for it.
    Refused,
    /// It would not apply it since the release it goes back to is not the last healthy one that host holds.
    NoWayBack,
    /// The product put it off: work of the customer's was under way for as long as a release may wait.
    CustomerBusy,
}

/// What each managed server is to run, one number a release.
pub trait Releases {
    /// The server's next number, under the generation the caller saw.
    fn reserve_release(&mut self, allocation: &AllocationId, seen: Generation)
        -> Result<ReleaseReserved, JournalFault>;
    /// Keeps what was signed under `sequence`, and when it is to be offered. Asked again with the same release it answers
    /// the same, so a lost answer is asked for again.
    fn keep_release(
        &mut self,
        allocation: &AllocationId,
        seen: Generation,
        sequence: u64,
        release: &SignedRelease,
        offered: Offered,
    ) -> Result<ReleaseKept, JournalFault>;
}

/// The stages a release may be issued in, as `ops_takes_releases` has them: the server is the company's, and its host is
/// one it prepared.
pub(crate) fn takes_releases(stage: Stage) -> bool {
    matches!(
        stage,
        Stage::Managed | Stage::Rebuilding | Stage::Verifying | Stage::ReadyPaused
    )
}
