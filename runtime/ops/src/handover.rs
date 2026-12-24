//! A handover as Rust Ops conducts it (ADR-198, `NewVisionRust/MASTER-PLAN.md` §6): an orchestrated saga whose state
//! is the server's authority in the journal. The product does its own part, freezing its intake and settling its work
//! in flight, and reports each fact to the journal (`Reports`); Rust Ops reads where the server stands and what the
//! product reported there, and alone moves the server on (`Authorities`). `next` decides and calls nothing;
//! `conduct` is one step on one server, and a `Conductor` steps every server whose handover waits on the product, read
//! with its reports as one list (`Handovers`).

use std::ops::ControlFlow;

use crate::authority::{Authority, Cursor, Event, Export, Fact, Stage};
use crate::journal::{Authorities, AuthorityMoved, Handover, Handovers, JournalFault, Reports};
use crate::rounds::{Round, Rounds, Turn};
use crate::runner::BadPace;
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
    /// A platform administrator's word that they looked at what the drain left unknown (ADR-201).
    Review,
}

/// On whom a server waits where Rust Ops sends nothing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Waiting {
    Product(Awaited),
    /// Only the owner's ask moves the server from here: a handover asked, a restore approved, management resumed. They
    /// make it themselves, through a door of theirs in the database (`ops_ask`, ADR-221, granted to nobody until their
    /// page exists), and the next round reads it.
    Owner,
    /// A person looks at what one of Rust Ops' own steps left, and sends the server on (`ops_resume`, ADR-221).
    Person,
    /// It is on its way back to the company: another lane sends its reinstall, then checks the host that installs
    /// (`Restorer`, ADR-209 and ADR-220).
    Return,
    /// The next step is Rust Ops' own and is not conducted yet: the company's access revoked, the customer's host
    /// verified (`W-220`). The server stays where it stands.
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
        Stage::NeedsReview(Cursor::Draining) => Waiting::Product(Awaited::Review),
        Stage::Managed | Stage::SelfManaged | Stage::ReadyPaused => Waiting::Owner,
        Stage::NeedsReview(Cursor::CustomerSetup | Cursor::Rebuilding | Cursor::Verifying) => Waiting::Person,
        Stage::RestoreApproved | Stage::Rebuilding | Stage::Verifying => Waiting::Return,
        Stage::Sealed | Stage::CustomerSetup => Waiting::Unconducted,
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
        Waiting::Owner | Waiting::Person | Waiting::Return | Waiting::Unconducted => None,
    };
    step(store, allocation, &authority, reported).map(Some)
}

/// Sends the event `next` chooses for a server read at `authority`, from that revision, so a server moved since the
/// read is answered `Stale` and moves nothing.
fn step<S: Authorities>(
    store: &mut S,
    allocation: &AllocationId,
    authority: &Authority,
    reported: Option<Fact>,
) -> Result<Conducted, JournalFault> {
    Ok(match next(authority, reported) {
        Next::Wait(waiting) => Conducted::Waits(waiting),
        Next::Move(event) => Conducted::Asked(event, store.move_authority(allocation, authority.revision, event)?),
    })
}

/// One step the conductor took, for the log: the server as its round read it, and what the step did.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HandoverStep {
    pub handover: Handover,
    pub step: Result<Conducted, JournalFault>,
}

/// What one round of the conductor did.
pub type HandoverTick = Round<HandoverStep>;

/// Steps every server whose handover waits on the product, once a round each, as the program calls it: the stages
/// it reads are those `waiting_at` puts on the product, and a server's step stands on the authority and report its
/// round read, from that revision. It sends the door nothing, so it keeps no pace beyond its page.
#[derive(Debug)]
pub struct Conductor(Rounds);

impl Conductor {
    /// A conductor reading at most `page` servers a round.
    pub fn new(page: usize) -> Result<Conductor, BadPace> {
        if page == 0 {
            return Err(BadPace("a conductor reads at least one server a round"));
        }
        let stages = stages_waiting(|waiting| matches!(waiting, Waiting::Product(_)));
        Ok(Conductor(Rounds::new(stages, page, page)))
    }

    /// One round over the list. `told` hears each step as soon as it is taken; a `Break` ends the round there.
    pub fn tick<S>(&mut self, store: &mut S, told: impl FnMut(&HandoverStep) -> ControlFlow<()>) -> HandoverTick
    where
        S: Handovers + Authorities,
    {
        let turn = |store: &mut S, handover: Handover| {
            let step = step(store, &handover.allocation, &handover.authority, handover.reported);
            let faulted = step.is_err();
            let stepped = HandoverStep { handover, step };
            if faulted {
                Turn::Faulted(stepped)
            } else {
                Turn::Took(stepped)
            }
        };
        self.0.tick(store, turn, told)
    }
}

/// The stages a lane reads: those where a server waits on what the lane does.
pub(crate) fn stages_waiting(on: impl Fn(Waiting) -> bool) -> Vec<Stage> {
    Stage::ALL.into_iter().filter(|stage| on(waiting_at(*stage))).collect()
}
