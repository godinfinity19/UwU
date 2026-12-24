//! Who holds a server: the company (managed) or its customer (self-managed), and the stages between
//! (`NewVisionRust/MASTER-PLAN.md` §6, "Take Full Control" and "Restore Managed Mode").
//!
//! Pure: each step that does the work (freezing intake, revoking access, reinstalling) reports what it achieved as an
//! event, and `apply` answers the next authority or why not. A transition the plan's diagram does not draw is refused.
//! The generation, the fencing token `ops_intents` checks, only grows: when intake freezes, when the company's access is
//! revoked, when a handover or a restore is cancelled, and when a restored server is resumed. Nothing a host does on
//! its own (a reboot, a logout, a deleted agent, an outage of ours) moves the authority.
//!
//! The journal keeps where each server stands, in the words `Stage::as_str` and `Event::recorded_as` give, and its door
//! (`ops_move`, migration 0039) moves a server along the same diagram, read by both suites from
//! `tests/contract/authority/moves.txt`.

use crate::state::Generation;

/// A stage of the server's authority.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Stage {
    Managed,
    /// The owner asked to take full control; nothing has changed on the server yet.
    HandoverRequested,
    /// New work is frozen on every installation of the server; work in flight is settled.
    Draining,
    /// Nothing in flight, and the record of the managed server is kept outside it.
    Sealed,
    /// Past the irreversible point: the company's access is revoked, the customer's host is being prepared.
    CustomerSetup,
    SelfManaged,
    /// The owner approved a restore and what happens to the customer's files.
    RestoreApproved,
    /// The provider reinstalls the host; a timeout here means unknown, settled by a lookup, never a second reinstall.
    Rebuilding,
    /// A fresh boot, the old access denied, a new agent and the approved releases restored.
    Verifying,
    /// Restored and paused until the owner resumes it.
    ReadyPaused,
    /// A person looks; they resume at the cursor, never jump to managed or to the customer's control.
    NeedsReview(Cursor),
}

impl Stage {
    /// Every stage, in the diagram's order.
    pub(crate) const ALL: [Stage; 14] = [
        Stage::Managed,
        Stage::HandoverRequested,
        Stage::Draining,
        Stage::Sealed,
        Stage::CustomerSetup,
        Stage::SelfManaged,
        Stage::RestoreApproved,
        Stage::Rebuilding,
        Stage::Verifying,
        Stage::ReadyPaused,
        Stage::NeedsReview(Cursor::Draining),
        Stage::NeedsReview(Cursor::CustomerSetup),
        Stage::NeedsReview(Cursor::Rebuilding),
        Stage::NeedsReview(Cursor::Verifying),
    ];

    /// The stage the journal names `word`, as `as_str` spells it; none for a word that names none.
    pub fn named(word: &str) -> Option<Stage> {
        Stage::ALL.into_iter().find(|stage| stage.as_str() == word)
    }

    /// The word the journal (`ops_allocations.stage`, migration 0039) and the logs use.
    pub fn as_str(self) -> &'static str {
        match self {
            Stage::Managed => "managed",
            Stage::HandoverRequested => "handover_requested",
            Stage::Draining => "draining",
            Stage::Sealed => "sealed",
            Stage::CustomerSetup => "customer_setup",
            Stage::SelfManaged => "self_managed",
            Stage::RestoreApproved => "restore_approved",
            Stage::Rebuilding => "rebuilding",
            Stage::Verifying => "verifying",
            Stage::ReadyPaused => "ready_paused",
            Stage::NeedsReview(Cursor::Draining) => "needs_review_draining",
            Stage::NeedsReview(Cursor::CustomerSetup) => "needs_review_customer_setup",
            Stage::NeedsReview(Cursor::Rebuilding) => "needs_review_rebuilding",
            Stage::NeedsReview(Cursor::Verifying) => "needs_review_verifying",
        }
    }
}

/// Where a reviewed server goes on.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Cursor {
    Draining,
    CustomerSetup,
    Rebuilding,
    Verifying,
}

impl Cursor {
    pub fn stage(self) -> Stage {
        match self {
            Cursor::Draining => Stage::Draining,
            Cursor::CustomerSetup => Stage::CustomerSetup,
            Cursor::Rebuilding => Stage::Rebuilding,
            Cursor::Verifying => Stage::Verifying,
        }
    }
}

/// The export of the managed server's approved state, before the company lets go of it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Export {
    /// Built and its download verified.
    Verified,
    /// The owner explicitly declined it.
    Waived,
    Missing,
}

impl Export {
    const ALL: [Export; 3] = [Export::Verified, Export::Waived, Export::Missing];

    /// The export the journal names `word`, as `as_str` spells it; none for a word that names none.
    pub fn named(word: &str) -> Option<Export> {
        Export::ALL.into_iter().find(|export| export.as_str() == word)
    }

    /// The word the journal (`ops_reports.export`, migration 0042) and the logs use.
    pub fn as_str(self) -> &'static str {
        match self {
            Export::Verified => "verified",
            Export::Waived => "waived",
            Export::Missing => "missing",
        }
    }
}

/// What a host does on its own: none of it moves the authority.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HostSignal {
    Reboot,
    SshLogout,
    AgentGone,
    ControlPlaneDown,
}

/// A request of the owner's, or the fact a step reports once it is done.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Event {
    RequestHandover,
    IntakeFrozen,
    /// Work in flight settled: how many effects stayed unknown, and the export.
    Drained {
        unknown_effects: u32,
        export: Export,
    },
    /// The company's credentials, tunnels and sessions revoked, and their denial verified.
    AccessRevoked,
    /// The customer's host fingerprint and login identity verified.
    CustomerHostVerified,
    SetupFailed,
    Cancel,
    ApproveRestore,
    ReinstallSubmitted,
    /// The provider read back a fresh host and the old access is denied.
    ReinstallVerified,
    RebuildFailed,
    Restored,
    RestoreFailed,
    Resume,
    ResumeFromReview,
    Host(HostSignal),
}

impl Event {
    /// The word a move records for this event (`ops_authority_moves.event`, migration 0039); none for what a host
    /// does on its own, which moves nothing. A drain is one word whatever it reports: the stage it leads to says that.
    pub fn recorded_as(self) -> Option<&'static str> {
        let word = match self {
            Event::RequestHandover => "request_handover",
            Event::IntakeFrozen => "intake_frozen",
            Event::Drained { .. } => "drained",
            Event::AccessRevoked => "access_revoked",
            Event::CustomerHostVerified => "customer_host_verified",
            Event::SetupFailed => "setup_failed",
            Event::Cancel => "cancel",
            Event::ApproveRestore => "approve_restore",
            Event::ReinstallSubmitted => "reinstall_submitted",
            Event::ReinstallVerified => "reinstall_verified",
            Event::RebuildFailed => "rebuild_failed",
            Event::Restored => "restored",
            Event::RestoreFailed => "restore_failed",
            Event::Resume => "resume",
            Event::ResumeFromReview => "resume_from_review",
            Event::Host(_) => return None,
        };
        Some(word)
    }

    /// Whether this event, where a server stands at `stage`, is a person's to send and never Rust Ops' own: the owner's
    /// four asks, and going on from one of our steps that failed, which an operator says. Going on from a drain is Rust
    /// Ops', on the report a person writes. Their doors are the database's (`ops_ask`, `ops_resume`, migration 0051),
    /// which holds `ops_move` to the same words (ADR-221).
    pub fn is_a_persons(self, stage: Stage) -> bool {
        match self {
            Event::RequestHandover | Event::Cancel | Event::ApproveRestore | Event::Resume => true,
            Event::ResumeFromReview => stage != Stage::NeedsReview(Cursor::Draining),
            _ => false,
        }
    }
}

/// What the product reports of its own part of a handover, against the revision it read (migration `0042`, ADR-198):
/// the events that stand on its word, since only it knows its intake and its work in flight, and only a person signed
/// in to it can say how a post ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fact {
    /// No new work is issued for the server's installations.
    IntakeFrozen,
    /// Work in flight settled: how many effects stayed unknown, and the export.
    Drained { unknown_effects: u32, export: Export },
    /// A platform administrator looked at what a drain left unknown: the server drains again, and is counted again
    /// (migration `0045`, ADR-201).
    Reviewed,
}

impl Fact {
    /// Whether the product reports this fact where a server stands at `stage`: its intake frozen while a handover is
    /// asked, its drain while the server drains, a person's word while that drain is reviewed. Its doors refuse any
    /// other (migrations `0042` and `0045`).
    pub(crate) fn is_awaited_at(self, stage: Stage) -> bool {
        matches!(
            (stage, self),
            (Stage::HandoverRequested, Fact::IntakeFrozen)
                | (Stage::Draining, Fact::Drained { .. })
                | (Stage::NeedsReview(Cursor::Draining), Fact::Reviewed)
        )
    }

    /// The event this fact reports.
    pub fn event(self) -> Event {
        match self {
            Fact::IntakeFrozen => Event::IntakeFrozen,
            Fact::Drained {
                unknown_effects,
                export,
            } => Event::Drained {
                unknown_effects,
                export,
            },
            Fact::Reviewed => Event::ResumeFromReview,
        }
    }
}

/// One server's authority as the canonical database keeps it. `revision` grows with every transition, and an event is
/// applied only against the revision its sender read (compare-and-set).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Authority {
    pub stage: Stage,
    pub generation: Generation,
    pub revision: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The authority moved since the sender read it.
    StaleRevision { current: u64 },
    /// A cancel after the company's access was revoked or a reinstall was sent: move forward or ask a person.
    PastIrreversiblePoint,
    /// A drain that would seal without an export or the owner's waiver.
    ExportUnsettled,
    /// The plan draws no such transition from this stage.
    OutOfOrder,
}

/// The next authority after `event`, or why not.
pub fn apply(current: &Authority, expected_revision: u64, event: Event) -> Result<Authority, Refusal> {
    if expected_revision != current.revision {
        return Err(Refusal::StaleRevision {
            current: current.revision,
        });
    }
    if let Event::Host(_) = event {
        return Ok(*current);
    }
    let (stage, grows) = match event {
        Event::Cancel => cancel(current.stage)?,
        _ => advance(current.stage, event)?,
    };
    Ok(Authority {
        stage,
        generation: Generation(current.generation.0 + grows),
        revision: current.revision + 1,
    })
}

/// The plan's arrows forward, and by how much each grows the generation.
fn advance(stage: Stage, event: Event) -> Result<(Stage, u64), Refusal> {
    let next = match (stage, event) {
        (Stage::Managed, Event::RequestHandover) => (Stage::HandoverRequested, 0),
        (Stage::HandoverRequested, Event::IntakeFrozen) => (Stage::Draining, 1),
        (Stage::Draining, Event::Drained { unknown_effects, .. }) if unknown_effects > 0 => {
            (Stage::NeedsReview(Cursor::Draining), 0)
        }
        (
            Stage::Draining,
            Event::Drained {
                export: Export::Missing,
                ..
            },
        ) => return Err(Refusal::ExportUnsettled),
        (Stage::Draining, Event::Drained { .. }) => (Stage::Sealed, 0),
        (Stage::Sealed, Event::AccessRevoked) => (Stage::CustomerSetup, 1),
        (Stage::CustomerSetup, Event::CustomerHostVerified) => (Stage::SelfManaged, 0),
        (Stage::CustomerSetup, Event::SetupFailed) => (Stage::NeedsReview(Cursor::CustomerSetup), 0),
        (Stage::SelfManaged, Event::ApproveRestore) => (Stage::RestoreApproved, 0),
        (Stage::RestoreApproved, Event::ReinstallSubmitted) => (Stage::Rebuilding, 0),
        (Stage::Rebuilding, Event::ReinstallVerified) => (Stage::Verifying, 0),
        (Stage::Rebuilding, Event::RebuildFailed) => (Stage::NeedsReview(Cursor::Rebuilding), 0),
        (Stage::Verifying, Event::Restored) => (Stage::ReadyPaused, 0),
        (Stage::Verifying, Event::RestoreFailed) => (Stage::NeedsReview(Cursor::Verifying), 0),
        (Stage::ReadyPaused, Event::Resume) => (Stage::Managed, 1),
        (Stage::NeedsReview(cursor), Event::ResumeFromReview) => (cursor.stage(), 0),
        _ => return Err(Refusal::OutOfOrder),
    };
    Ok(next)
}

/// Before the irreversible point a cancel issues fresh authority, never the old one back; after it, none. A restore's
/// irreversible point is its reinstall: cancelled before it, the server stays its customer's, and a reinstall planned
/// for that return is refused under the generation it names.
fn cancel(stage: Stage) -> Result<(Stage, u64), Refusal> {
    match stage {
        Stage::HandoverRequested | Stage::Draining | Stage::Sealed | Stage::NeedsReview(Cursor::Draining) => {
            Ok((Stage::Managed, 1))
        }
        Stage::RestoreApproved => Ok((Stage::SelfManaged, 1)),
        Stage::Managed => Err(Refusal::OutOfOrder),
        Stage::CustomerSetup
        | Stage::SelfManaged
        | Stage::Rebuilding
        | Stage::Verifying
        | Stage::ReadyPaused
        | Stage::NeedsReview(_) => Err(Refusal::PastIrreversiblePoint),
    }
}
