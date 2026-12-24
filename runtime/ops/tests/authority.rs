//! Who holds a server, at its public seam (V6 slice 3, `NewVisionRust/MASTER-PLAN.md` §6): every stage against every
//! event, so a transition that is not in the plan's diagram is refused, not just the ones we thought of. The table below
//! is the diagram written out by hand, apart from the code it checks.

use std::collections::{HashSet, VecDeque};

use uwu_ops::{apply, Authority, Cursor, Event, Export, Generation, HostSignal, Refusal, Stage};

const STAGES: [Stage; 14] = [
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

const DRAINED: Event = Event::Drained {
    unknown_effects: 0,
    export: Export::Verified,
};
const DRAINED_WAIVED: Event = Event::Drained {
    unknown_effects: 0,
    export: Export::Waived,
};
const DRAINED_WITH_UNKNOWNS: Event = Event::Drained {
    unknown_effects: 2,
    export: Export::Verified,
};
const DRAINED_WITHOUT_EXPORT: Event = Event::Drained {
    unknown_effects: 0,
    export: Export::Missing,
};

const EVENTS: [Event; 20] = [
    Event::RequestHandover,
    Event::IntakeFrozen,
    DRAINED,
    DRAINED_WAIVED,
    DRAINED_WITH_UNKNOWNS,
    DRAINED_WITHOUT_EXPORT,
    Event::AccessRevoked,
    Event::CustomerHostVerified,
    Event::SetupFailed,
    Event::Cancel,
    Event::ApproveRestore,
    Event::ReinstallSubmitted,
    Event::ReinstallVerified,
    Event::RebuildFailed,
    Event::Restored,
    Event::RestoreFailed,
    Event::Resume,
    Event::ResumeFromReview,
    Event::Host(HostSignal::Reboot),
    Event::Host(HostSignal::SshLogout),
];

const SIGNALS: [HostSignal; 4] = [
    HostSignal::Reboot,
    HostSignal::SshLogout,
    HostSignal::AgentGone,
    HostSignal::ControlPlaneDown,
];

/// The plan's diagram: where each allowed event leads, and by how much the generation grows.
fn allowed(stage: Stage, event: Event) -> Option<(Stage, u64)> {
    use Stage::*;
    let to = match (stage, event) {
        (Managed, Event::RequestHandover) => (HandoverRequested, 0),
        // the freeze fences every worker of the old generation at once
        (HandoverRequested, Event::IntakeFrozen) => (Draining, 1),
        (Draining, e) if e == DRAINED || e == DRAINED_WAIVED => (Sealed, 0),
        (Draining, e) if e == DRAINED_WITH_UNKNOWNS => (NeedsReview(Cursor::Draining), 0),
        // the irreversible point: the company's access is gone, and with it the generation it held
        (Sealed, Event::AccessRevoked) => (CustomerSetup, 1),
        (CustomerSetup, Event::CustomerHostVerified) => (SelfManaged, 0),
        (CustomerSetup, Event::SetupFailed) => (NeedsReview(Cursor::CustomerSetup), 0),
        // a cancel before the irreversible point issues fresh authority, never the old one back
        (HandoverRequested | Sealed | NeedsReview(Cursor::Draining), Event::Cancel) => (Managed, 1),
        (Draining, Event::Cancel) => (Managed, 1),
        (SelfManaged, Event::ApproveRestore) => (RestoreApproved, 0),
        // nothing was wiped: the customer keeps it, and a reinstall planned for this return is fenced out
        (RestoreApproved, Event::Cancel) => (SelfManaged, 1),
        (RestoreApproved, Event::ReinstallSubmitted) => (Rebuilding, 0),
        (Rebuilding, Event::ReinstallVerified) => (Verifying, 0),
        (Rebuilding, Event::RebuildFailed) => (NeedsReview(Cursor::Rebuilding), 0),
        (Verifying, Event::Restored) => (ReadyPaused, 0),
        (Verifying, Event::RestoreFailed) => (NeedsReview(Cursor::Verifying), 0),
        // a new managed generation only on the owner's explicit resume
        (ReadyPaused, Event::Resume) => (Managed, 1),
        (NeedsReview(cursor), Event::ResumeFromReview) => (cursor.stage(), 0),
        _ => return None,
    };
    Some(to)
}

fn at(stage: Stage) -> Authority {
    Authority {
        stage,
        generation: Generation(7),
        revision: 40,
    }
}

#[test]
fn moves_only_along_the_plan_and_refuses_every_other_pair() {
    for stage in STAGES {
        for event in EVENTS {
            let before = at(stage);
            let after = apply(&before, before.revision, event);
            match (allowed(stage, event), event) {
                (Some((to, grows)), _) => assert_eq!(
                    after,
                    Ok(Authority {
                        stage: to,
                        generation: Generation(7 + grows),
                        revision: 41,
                    }),
                    "{stage:?} on {event:?}"
                ),
                (None, Event::Host(_)) => assert_eq!(after, Ok(before), "{stage:?} on {event:?}"),
                (None, _) => assert!(after.is_err(), "{stage:?} on {event:?} gave {after:?}"),
            }
        }
    }
}

#[test]
fn refuses_any_event_written_against_an_older_revision() {
    for stage in STAGES {
        for event in EVENTS {
            let before = at(stage);
            assert_eq!(
                apply(&before, before.revision - 1, event),
                Err(Refusal::StaleRevision { current: 40 }),
                "{stage:?} on {event:?}"
            );
        }
    }
}

#[test]
fn keeps_a_self_managed_server_the_customers_through_reboot_logout_agent_loss_and_outage() {
    for signal in SIGNALS {
        for stage in STAGES {
            let before = at(stage);
            assert_eq!(apply(&before, 40, Event::Host(signal)), Ok(before));
        }
    }
}

#[test]
fn refuses_a_cancel_past_the_irreversible_point_by_name() {
    for stage in [
        Stage::CustomerSetup,
        Stage::NeedsReview(Cursor::CustomerSetup),
        Stage::SelfManaged,
        Stage::Rebuilding,
        Stage::Verifying,
        Stage::ReadyPaused,
    ] {
        assert_eq!(
            apply(&at(stage), 40, Event::Cancel),
            Err(Refusal::PastIrreversiblePoint),
            "{stage:?}"
        );
    }
}

#[test]
fn names_why_a_drain_cannot_seal_without_an_export_or_a_waiver() {
    assert_eq!(
        apply(&at(Stage::Draining), 40, DRAINED_WITHOUT_EXPORT),
        Err(Refusal::ExportUnsettled)
    );
}

/// Every stage reachable from `from` without passing through `avoid`.
fn reachable(from: Stage, avoid: Stage) -> HashSet<Stage> {
    let mut seen = HashSet::from([from]);
    let mut queue = VecDeque::from([from]);
    while let Some(stage) = queue.pop_front() {
        for event in EVENTS {
            if let Ok(next) = apply(&at(stage), 40, event) {
                if next.stage != avoid && seen.insert(next.stage) {
                    queue.push_back(next.stage);
                }
            }
        }
    }
    seen
}

#[test]
fn reaches_root_only_after_the_companys_access_is_revoked() {
    assert!(reachable(Stage::Managed, Stage::Sealed)
        .iter()
        .all(|s| *s != Stage::SelfManaged));
    assert!(reachable(Stage::Managed, Stage::CustomerSetup)
        .iter()
        .all(|s| *s != Stage::SelfManaged));
    assert!(reachable(Stage::Managed, Stage::Rebuilding).contains(&Stage::SelfManaged));
}

#[test]
fn returns_to_managed_only_through_a_verified_rebuild_and_an_explicit_resume() {
    for gate in [Stage::Rebuilding, Stage::Verifying, Stage::ReadyPaused] {
        assert!(
            !reachable(Stage::SelfManaged, gate).contains(&Stage::Managed),
            "self-managed reached managed around {gate:?}"
        );
    }
    assert!(reachable(Stage::SelfManaged, Stage::Draining).contains(&Stage::Managed));
}

#[test]
fn never_moves_the_generation_back_on_any_path() {
    let mut authority = at(Stage::Managed);
    // the longest loop the plan allows: hand over, cancel, hand over for real, restore, resume
    for event in [
        Event::RequestHandover,
        Event::IntakeFrozen,
        Event::Cancel,
        Event::RequestHandover,
        Event::IntakeFrozen,
        DRAINED,
        Event::AccessRevoked,
        Event::CustomerHostVerified,
        Event::ApproveRestore,
        Event::ReinstallSubmitted,
        Event::ReinstallVerified,
        Event::Restored,
        Event::Resume,
    ] {
        let next = apply(&authority, authority.revision, event);
        let Ok(next) = next else {
            panic!("{:?} refused {event:?}: {next:?}", authority.stage);
        };
        assert!(next.generation >= authority.generation);
        authority = next;
    }
    assert_eq!(authority.stage, Stage::Managed);
    assert_eq!(authority.generation, Generation(7 + 5));
}

#[test]
fn lets_one_of_two_owners_who_read_the_same_revision_through() {
    let read = at(Stage::Managed);
    let first = apply(&read, read.revision, Event::RequestHandover);
    let Ok(now) = first else {
        panic!("the first request was refused: {first:?}");
    };
    assert_eq!(
        apply(&now, read.revision, Event::RequestHandover),
        Err(Refusal::StaleRevision { current: 41 })
    );
}

#[test]
fn never_sends_a_second_reinstall_while_the_first_is_unknown() {
    let rebuilding = at(Stage::Rebuilding);
    assert_eq!(
        apply(&rebuilding, 40, Event::ReinstallSubmitted),
        Err(Refusal::OutOfOrder)
    );
    assert_eq!(
        apply(&rebuilding, 40, Event::Cancel),
        Err(Refusal::PastIrreversiblePoint)
    );
}

/// The diagram as the journal holds it (`ops_authority_edges()`, migration 0039): one move a line, the stage before,
/// the event, the stage after, how much the generation grows and whose the move is. The SQL harness reads the same file
/// (`app/src/test/sql/ops-authority.test.ts`), so the machine and the journal's door cannot draw two diagrams.
const JOURNAL_MOVES: &str = include_str!("contract/authority/moves.txt");

type Move = (String, String, String, u64, String);

fn journal_moves() -> HashSet<Move> {
    let mut moves = HashSet::new();
    for line in JOURNAL_MOVES
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
    {
        let words: Vec<&str> = line.split_whitespace().collect();
        let [from, event, to, grows, whose] = words[..] else {
            panic!("a move is five words: {line}");
        };
        let Ok(grows) = grows.parse() else {
            panic!("a move grows the generation by a number: {line}");
        };
        let fresh = moves.insert((from.into(), event.into(), to.into(), grows, whose.into()));
        assert!(fresh, "drawn twice: {line}");
    }
    moves
}

#[test]
fn draws_the_same_moves_as_the_journal_in_the_journals_words() {
    let mut drawn = HashSet::new();
    for stage in STAGES {
        for event in EVENTS {
            let before = at(stage);
            let (Ok(after), Some(word)) = (apply(&before, before.revision, event), event.recorded_as()) else {
                continue;
            };
            drawn.insert((
                stage.as_str().to_owned(),
                word.to_owned(),
                after.stage.as_str().to_owned(),
                after.generation.0 - before.generation.0,
                if event.is_a_persons(stage) { "person" } else { "ops" }.to_owned(),
            ));
        }
    }
    assert_eq!(drawn, journal_moves());
}

#[test]
fn records_nothing_a_host_does_on_its_own() {
    for signal in SIGNALS {
        assert_eq!(Event::Host(signal).recorded_as(), None, "{signal:?}");
    }
}

#[test]
fn names_every_stage_by_a_word_of_its_own() {
    let words: HashSet<&str> = STAGES.iter().map(|stage| stage.as_str()).collect();
    assert_eq!(words.len(), STAGES.len());
}

#[test]
fn reads_every_stage_back_from_its_word() {
    for stage in STAGES {
        assert_eq!(Stage::named(stage.as_str()), Some(stage));
    }
    for word in [
        "",
        "Managed",
        " managed",
        "needs_review",
        "self-managed",
        "needs_review_draining\n",
    ] {
        assert_eq!(Stage::named(word), None, "{word:?}");
    }
}

#[test]
fn reads_every_stage_the_journals_diagram_names() {
    for (from, _, to, ..) in journal_moves() {
        for word in [from, to] {
            assert!(Stage::named(&word).is_some(), "{word}");
        }
    }
}
