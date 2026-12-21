//! A handover as Rust Ops conducts it (ADR-198, `NewVisionRust/MASTER-PLAN.md` §6): an orchestrated saga whose state
//! is the server's authority in the journal. The product does its own part, freezing its intake and settling its work
//! in flight, and reports each fact to the journal (`Reports`); Rust Ops reads where the server stands and what the
//! product reported there, and alone moves the server on (`Authorities`). `next` decides and calls nothing;
//! `conduct` is one step on one server.

use crate::authority::{Authority, Event, Export, Fact, Stage};
use crate::journal::{Authorities, AuthorityMoved, JournalFault, Reports};
use crate::state::AllocationId;

/// The product's part that a handover waits for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Awaited {
    /// Its intake of new work for the server's installations frozen.
    Freeze,
    /// Its work in flight settled, and what stayed unknown counted.
    Drain,
    /// The export of the managed server's approved state, built and verified or waived by the owner: the drain left
    /// nothing unknown.
    Export,
}

/// On whom a server waits where Rust Ops sends nothing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Waiting {
    Product(Awaited),
    /// Only the owner's ask moves the server from here: a handover asked, a restore approved, management resumed.
    Owner,
    /// A person reviews what a step left.
    Person,
    /// The next step is Rust Ops' own and is not conducted yet: the company's access revoked, the customer's host
    /// verified, a reinstall and its checks (`W-220` (٣)). The server stays where it stands.
    Unconducted,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Next {
    /// The event the product's report stands behind.
    Move(Event),
    Wait(Waiting),
}

/// The next step of a handover from where the server stands and the fact the product reported at its revision: a fact
/// its stage does not await is no report.
pub fn next(authority: &Authority, reported: Option<Fact>) -> Next {
    let reported = reported.filter(|fact| fact.is_awaited_at(authority.stage));
    match (authority.stage, reported) {
        (
            _,
            Some(Fact::Drained {
                unknown_effects: 0,
                export: Export::Missing,
            }),
        ) => Next::Wait(Waiting::Product(Awaited::Export)),
        (_, Some(fact)) => Next::Move(fact.event()),
        (stage, None) => Next::Wait(waiting_at(stage)),
    }
}

/// On whom a server waits at `stage` while the product has reported nothing there.
fn waiting_at(stage: Stage) -> Waiting {
    match stage {
        Stage::HandoverRequested => Waiting::Product(Awaited::Freeze),
        Stage::Draining => Waiting::Product(Awaited::Drain),
        Stage::Managed | Stage::SelfManaged | Stage::ReadyPaused => Waiting::Owner,
        Stage::NeedsReview(_) => Waiting::Person,
        Stage::Sealed | Stage::CustomerSetup | Stage::RestoreApproved | Stage::Rebuilding | Stage::Verifying => {
            Waiting::Unconducted
        }
    }
}

/// What one step of a handover did.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Conducted {
    /// Nothing was sent.
    Waits(Waiting),
    /// The event sent, and the journal's answer: a word other than `Moved` (`Stale`, `Unsettled`, `Unreported`) is met
    /// by reading again at the next step.
    Asked(Event, AuthorityMoved),
}

/// One step of a server's handover: reads where it stands, and the product's report there when its stage awaits one,
/// then sends the event `next` chooses from the revision read. None for a server not in the journal.
pub fn conduct<S: Authorities + Reports>(
    store: &mut S,
    allocation: &AllocationId,
) -> Result<Option<Conducted>, JournalFault> {
    let Some(authority) = store.authority(allocation)? else {
        return Ok(None);
    };
    let reported = match waiting_at(authority.stage) {
        Waiting::Product(_) => store.reported(allocation, authority.revision)?,
        Waiting::Owner | Waiting::Person | Waiting::Unconducted => None,
    };
    let conducted = match next(&authority, reported) {
        Next::Wait(waiting) => Conducted::Waits(waiting),
        Next::Move(event) => Conducted::Asked(event, store.move_authority(allocation, authority.revision, event)?),
    };
    Ok(Some(conducted))
}
