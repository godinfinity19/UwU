//! A handover as Rust Ops conducts it (ADR-198, `NewVisionRust/MASTER-PLAN.md` §6): an orchestrated saga whose state
//! is the server's authority in the journal. The product does its own part, freezing its intake and settling its work
//! in flight, and reports each fact to the journal (`Reports`); Rust Ops reads where the server stands and what the
//! product reported there, and alone moves the server on (`Authorities`). `next` decides and calls nothing;
//! `conduct` is one step on one server, and a `Conductor` steps every server whose handover waits on the product, read
//! with its reports as one list (`Handovers`).

use std::ops::ControlFlow;

use crate::authority::{Authority, Cursor, Event, Export, Fact, Stage};
use crate::journal::{Authorities, AuthorityMoved, Handover, Handovers, JournalFault, Reports};
use crate::runner::{BadPace, Stop, FAULTS_IN_A_ROW};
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
    /// Only the owner's ask moves the server from here: a handover asked, a restore approved, management resumed.
    Owner,
    /// A person reviews what one of Rust Ops' own steps left, and moves the server on by hand.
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
        Stage::NeedsReview(Cursor::Draining) => Waiting::Product(Awaited::Review),
        Stage::Managed | Stage::SelfManaged | Stage::ReadyPaused => Waiting::Owner,
        Stage::NeedsReview(Cursor::CustomerSetup | Cursor::Rebuilding | Cursor::Verifying) => Waiting::Person,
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
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HandoverTick {
    pub steps: Vec<HandoverStep>,
    /// Servers this round read, up to its page; none when it read nothing.
    pub listed: usize,
    /// The list held more than a page: the next round reads on after the last server this one stepped.
    pub cut: bool,
    pub stop: Option<Stop>,
}

/// Steps every server whose handover waits on the product, once a round each, as the program calls it: the stages
/// it reads are those `waiting_at` puts on the product, and a server's step stands on the authority and report its
/// round read, from that revision. It sends the door nothing, so it keeps no pace; a list longer than its page is read
/// a page a round, each round on after the last server the one before stepped, on past the list's end and from its
/// start, so every server is stepped within as many rounds as the list holds pages. A fault in one server's step holds
/// back that server alone; three in a row mean the journal is down, and the round ends there.
#[derive(Debug)]
pub struct Conductor {
    stages: Vec<Stage>,
    page: usize,
    /// Where the next round reads on: after this server, when the last round stepped short of its list's end.
    cursor: Option<AllocationId>,
}

impl Conductor {
    /// A conductor reading at most `page` servers a round.
    pub fn new(page: usize) -> Result<Conductor, BadPace> {
        if page == 0 {
            return Err(BadPace("a conductor reads at least one server a round"));
        }
        let stages = Stage::ALL
            .into_iter()
            .filter(|stage| matches!(waiting_at(*stage), Waiting::Product(_)))
            .collect();
        Ok(Conductor {
            stages,
            page,
            cursor: None,
        })
    }

    /// One round: reads the list, then steps each server it read, once, until faults come in a row. `told` hears
    /// each step as soon as it is taken, so a program stopped in the middle of a round has said what it did; a
    /// `Break` ends the round there.
    pub fn tick<S>(&mut self, store: &mut S, mut told: impl FnMut(&HandoverStep) -> ControlFlow<()>) -> HandoverTick
    where
        S: Handovers + Authorities,
    {
        let start = self.cursor.take();
        let (listed, cut) = match self.read(store, start.as_ref()) {
            Ok(read) => read,
            Err(fault) => {
                self.cursor = start;
                return HandoverTick {
                    steps: Vec::new(),
                    listed: 0,
                    cut: false,
                    stop: Some(Stop::ListUnread(fault)),
                };
            }
        };
        let read = listed.len();
        let mut steps = Vec::with_capacity(read);
        let mut faults_in_a_row = 0;
        let mut stop = None;
        for handover in listed {
            let step = step(store, &handover.allocation, &handover.authority, handover.reported);
            faults_in_a_row = if step.is_err() { faults_in_a_row + 1 } else { 0 };
            let stepped = HandoverStep { handover, step };
            let answer = told(&stepped);
            steps.push(stepped);
            if faults_in_a_row >= FAULTS_IN_A_ROW {
                stop = Some(Stop::FaultsInARow);
                break;
            }
            if answer.is_break() {
                stop = Some(Stop::Interrupted);
                break;
            }
        }
        if cut || stop.is_some() {
            self.cursor = steps.last().map(|stepped| stepped.handover.allocation.clone());
        }
        HandoverTick {
            steps,
            listed: read,
            cut,
            stop,
        }
    }

    /// The list from after `start` on, then from its start through `start`, at most a page of it, and whether it held
    /// more.
    fn read<S: Handovers>(
        &self,
        store: &mut S,
        start: Option<&AllocationId>,
    ) -> Result<(Vec<Handover>, bool), JournalFault> {
        let wanted = self.page.saturating_add(1);
        let mut listed = store.handovers(&self.stages, start, wanted)?;
        if let Some(start) = start.filter(|_| listed.len() < wanted) {
            let mut wrapped = store.handovers(&self.stages, None, wanted - listed.len())?;
            wrapped.retain(|handover| handover.allocation <= *start);
            listed.append(&mut wrapped);
        }
        let cut = listed.len() > self.page;
        listed.truncate(self.page);
        Ok((listed, cut))
    }
}
