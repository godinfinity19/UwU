//! Who holds each server, at its port (`Authorities`, ADR-197), the same as `app/src/test/sql/ops-authority.test.ts`
//! holds for the door of migrations 0039 and 0041, and the facts the product reports that its moves stand on
//! (`Reports`, ADR-198), as `app/src/test/sql/ops-reports.test.ts` holds for migration 0042, and the list of servers a
//! handover waits on, each with its report (`Handovers`). Each rule is one function over an `AuthoritiesBench`, and
//! `authorities_contract!` runs every one on an adapter: `tests/journal.rs` on the memory journal,
//! `tests/postgres_journal.rs` on Postgres. A rule that lists holds whatever else the store lists, since the Postgres one
//! is shared by every test of its run.

use uwu_ops::{
    AllocationId, Authorities, Authority, AuthorityMoved, CommandKind, Cursor, Event, Export, Fact, Generation,
    Handover, Handovers, Holder, HostSignal, Intent, Journal, Refusal, ReportWritten, Reports, Reservation, Settle,
    Stage, Ticket,
};

/// A journal that keeps who holds each server, the door that adopts one, and the product's door that reports a fact.
pub trait AuthoritiesBench {
    type Store: Authorities + Journal + Reports + Handovers;
    fn store(&mut self) -> &mut Self::Store;
    /// A new allocation in the journal: managed, at generation 1 and revision 0.
    fn adopt(&mut self) -> AllocationId;
    /// The id of a server that exists and is not in the journal.
    fn stranger(&mut self) -> AllocationId;
    /// The product's report, against the revision it saw, under the server's own organization.
    fn report(&mut self, allocation: &AllocationId, seen: u64, fact: Fact) -> ReportWritten;
}

/// Runs every rule below on the bench the expression builds, one test each.
#[macro_export]
macro_rules! authorities_contract {
    ($bench:expr) => {
        authorities_contract!(@each $bench;
            reads_a_server_it_adopts_as_managed_at_generation_1_and_revision_0,
            reads_no_authority_for_a_server_not_in_the_journal,
            moves_a_server_along_the_diagram_from_the_revision_it_saw,
            takes_a_server_to_its_customer_and_back,
            answers_stale_from_a_revision_that_moved_and_moves_nothing,
            answers_unadopted_for_a_server_not_in_the_journal,
            refuses_what_the_machine_refuses_and_moves_nothing,
            sends_a_drain_that_left_effects_unknown_to_a_person,
            moves_nothing_for_what_a_host_does_on_its_own,
            fences_a_reservation_under_the_generation_a_move_retired,
            seals_a_server_only_once_every_command_reserved_for_it_has_settled,
            hands_a_server_to_its_customer_only_once_every_command_reserved_for_it_has_settled,
            sends_a_drain_with_a_command_in_flight_to_a_person_or_back_to_the_company,
            moves_a_server_on_to_draining_only_once_the_product_reports_its_intake_frozen,
            seals_only_on_the_drain_the_product_reported_and_not_on_its_callers_word,
            sends_a_drain_to_a_person_only_on_a_report_that_left_an_effect_unknown,
            drains_a_server_again_only_on_a_persons_word_at_its_review,
            reads_what_the_product_reported_at_each_revision_the_latest_within_it,
            takes_a_report_only_at_the_revision_its_writer_saw_for_a_fact_its_stage_awaits,
            lists_the_servers_at_the_stages_asked_each_with_the_report_at_its_revision,
            lists_no_report_made_at_an_earlier_revision_of_a_server,
            lists_servers_in_a_handover_in_the_allocations_order_after_the_one_given,
            lists_no_more_servers_in_a_handover_than_asked,
        );
    };
    (@each $bench:expr; $($rule:ident),+ $(,)?) => {
        $(
            #[test]
            fn $rule() {
                authorities::$rule($bench);
            }
        )+
    };
}

const MANAGED: Authority = Authority {
    stage: Stage::Managed,
    generation: Generation(1),
    revision: 0,
};

fn authority_of<B: AuthoritiesBench>(bench: &mut B, allocation: &AllocationId) -> Option<Authority> {
    bench
        .store()
        .authority(allocation)
        .unwrap_or_else(|fault| panic!("read: {fault:?}"))
}

fn moved<B: AuthoritiesBench>(bench: &mut B, allocation: &AllocationId, seen: u64, event: Event) -> AuthorityMoved {
    bench
        .store()
        .move_authority(allocation, seen, event)
        .unwrap_or_else(|fault| panic!("move: {fault:?}"))
}

/// Moves the server by each event in turn, each from the revision the move before it left; the authority it ends at.
fn walked<B: AuthoritiesBench>(bench: &mut B, allocation: &AllocationId, events: &[Event]) -> Authority {
    walked_from(bench, allocation, MANAGED, events)
}

/// The fact the product reports for an event that stands on its word: the freeze, the drain, and the end of a drain's
/// review.
fn fact_of(stage: Stage, event: Event) -> Option<Fact> {
    match event {
        Event::ResumeFromReview if stage == Stage::NeedsReview(Cursor::Draining) => Some(Fact::Reviewed),
        Event::IntakeFrozen => Some(Fact::IntakeFrozen),
        Event::Drained {
            unknown_effects,
            export,
        } => Some(Fact::Drained {
            unknown_effects,
            export,
        }),
        _ => None,
    }
}

/// The product reports, from the authority `seen`, the fact `event` stands on, if it stands on one.
fn reported_for<B: AuthoritiesBench>(bench: &mut B, allocation: &AllocationId, seen: Authority, event: Event) {
    if let Some(fact) = fact_of(seen.stage, event) {
        assert_eq!(
            bench.report(allocation, seen.revision, fact),
            ReportWritten::Written,
            "{fact:?} at {seen:?}"
        );
    }
}

fn reported<B: AuthoritiesBench>(bench: &mut B, allocation: &AllocationId, revision: u64) -> Option<Fact> {
    bench
        .store()
        .reported(allocation, revision)
        .unwrap_or_else(|fault| panic!("read the report: {fault:?}"))
}

/// `walked`, from where the server stands, the product reporting each fact a move stands on first.
fn walked_from<B: AuthoritiesBench>(
    bench: &mut B,
    allocation: &AllocationId,
    from: Authority,
    events: &[Event],
) -> Authority {
    let mut current = from;
    for &event in events {
        reported_for(bench, allocation, current, event);
        let AuthorityMoved::Moved(next) = moved(bench, allocation, current.revision, event) else {
            panic!("{event:?} from {current:?} did not move");
        };
        current = next;
    }
    current
}

const TO_DRAINING: [Event; 2] = [Event::RequestHandover, Event::IntakeFrozen];

const DRAINED: Event = Event::Drained {
    unknown_effects: 0,
    export: Export::Verified,
};

const TO_SEALED: [Event; 3] = [Event::RequestHandover, Event::IntakeFrozen, DRAINED];

/// A command reserved for the server under `generation`: the ticket of its first attempt.
fn reserved<B: AuthoritiesBench>(
    bench: &mut B,
    allocation: &AllocationId,
    generation: Generation,
    kind: CommandKind,
) -> Ticket {
    let intent = Intent {
        allocation: allocation.clone(),
        generation,
        kind,
        attempt: 1,
    };
    match bench.store().reserve(&intent, &Holder("ops-a".into()), 120_000) {
        Ok(Reservation::Reserved(ticket)) => ticket,
        other => panic!("reserve {kind:?} under {generation:?}: {other:?}"),
    }
}

/// How the command ended, written with its ticket.
fn settled<B: AuthoritiesBench>(bench: &mut B, ticket: Ticket, outcome: Settle) {
    let written = bench
        .store()
        .settle(ticket, outcome.clone())
        .unwrap_or_else(|fault| panic!("settle: {fault:?}"));
    assert!(written, "{outcome:?} was not written");
}

pub fn reads_a_server_it_adopts_as_managed_at_generation_1_and_revision_0<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    assert_eq!(authority_of(&mut bench, &server), Some(MANAGED));
}

pub fn reads_no_authority_for_a_server_not_in_the_journal<B: AuthoritiesBench>(mut bench: B) {
    let stranger = bench.stranger();
    assert_eq!(authority_of(&mut bench, &stranger), None);
}

pub fn moves_a_server_along_the_diagram_from_the_revision_it_saw<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let requested = Authority {
        stage: Stage::HandoverRequested,
        generation: Generation(1),
        revision: 1,
    };
    assert_eq!(
        moved(&mut bench, &server, 0, Event::RequestHandover),
        AuthorityMoved::Moved(requested)
    );
    assert_eq!(authority_of(&mut bench, &server), Some(requested));
    let draining = Authority {
        stage: Stage::Draining,
        generation: Generation(2),
        revision: 2,
    };
    reported_for(&mut bench, &server, requested, Event::IntakeFrozen);
    assert_eq!(
        moved(&mut bench, &server, 1, Event::IntakeFrozen),
        AuthorityMoved::Moved(draining)
    );
    assert_eq!(authority_of(&mut bench, &server), Some(draining));
}

pub fn takes_a_server_to_its_customer_and_back<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let back = walked(
        &mut bench,
        &server,
        &[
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
        ],
    );
    // fresh authority twice on the way out (the freeze, the revoked access) and once on the way back (the resume)
    let expected = Authority {
        stage: Stage::Managed,
        generation: Generation(4),
        revision: 10,
    };
    assert_eq!(back, expected);
    assert_eq!(authority_of(&mut bench, &server), Some(expected));
}

pub fn answers_stale_from_a_revision_that_moved_and_moves_nothing<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let requested = walked(&mut bench, &server, &[Event::RequestHandover]);
    for seen in [0, 2, u64::MAX] {
        assert_eq!(
            moved(&mut bench, &server, seen, Event::IntakeFrozen),
            AuthorityMoved::Stale,
            "from revision {seen}"
        );
        assert_eq!(authority_of(&mut bench, &server), Some(requested));
    }
}

pub fn answers_unadopted_for_a_server_not_in_the_journal<B: AuthoritiesBench>(mut bench: B) {
    let stranger = bench.stranger();
    assert_eq!(
        moved(&mut bench, &stranger, 0, Event::RequestHandover),
        AuthorityMoved::Unadopted
    );
    assert_eq!(authority_of(&mut bench, &stranger), None);
}

pub fn refuses_what_the_machine_refuses_and_moves_nothing<B: AuthoritiesBench>(mut bench: B) {
    let managed = bench.adopt();
    assert_eq!(
        moved(&mut bench, &managed, 0, Event::Cancel),
        AuthorityMoved::Refused(Refusal::OutOfOrder)
    );
    assert_eq!(authority_of(&mut bench, &managed), Some(MANAGED));

    let draining_server = bench.adopt();
    let draining = walked(&mut bench, &draining_server, &TO_DRAINING);
    let without_export = Event::Drained {
        unknown_effects: 0,
        export: Export::Missing,
    };
    assert_eq!(
        moved(&mut bench, &draining_server, draining.revision, without_export),
        AuthorityMoved::Refused(Refusal::ExportUnsettled)
    );
    assert_eq!(authority_of(&mut bench, &draining_server), Some(draining));

    let handed_over = bench.adopt();
    let setting_up = walked(
        &mut bench,
        &handed_over,
        &[
            Event::RequestHandover,
            Event::IntakeFrozen,
            DRAINED,
            Event::AccessRevoked,
        ],
    );
    assert_eq!(
        moved(&mut bench, &handed_over, setting_up.revision, Event::Cancel),
        AuthorityMoved::Refused(Refusal::PastIrreversiblePoint)
    );
    assert_eq!(authority_of(&mut bench, &handed_over), Some(setting_up));
}

pub fn sends_a_drain_that_left_effects_unknown_to_a_person<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let draining = walked(&mut bench, &server, &TO_DRAINING);
    let with_unknowns = Event::Drained {
        unknown_effects: 2,
        export: Export::Verified,
    };
    let reviewed = Authority {
        stage: Stage::NeedsReview(Cursor::Draining),
        generation: draining.generation,
        revision: draining.revision + 1,
    };
    reported_for(&mut bench, &server, draining, with_unknowns);
    assert_eq!(
        moved(&mut bench, &server, draining.revision, with_unknowns),
        AuthorityMoved::Moved(reviewed)
    );
    assert_eq!(authority_of(&mut bench, &server), Some(reviewed));
}

pub fn moves_nothing_for_what_a_host_does_on_its_own<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let draining = walked(&mut bench, &server, &TO_DRAINING);
    for signal in [
        HostSignal::Reboot,
        HostSignal::SshLogout,
        HostSignal::AgentGone,
        HostSignal::ControlPlaneDown,
    ] {
        assert_eq!(
            moved(&mut bench, &server, draining.revision, Event::Host(signal)),
            AuthorityMoved::Unmoved(draining),
            "{signal:?}"
        );
        assert_eq!(
            moved(&mut bench, &server, 0, Event::Host(signal)),
            AuthorityMoved::Stale,
            "{signal:?} from a revision that moved"
        );
    }
    assert_eq!(authority_of(&mut bench, &server), Some(draining));
}

pub fn fences_a_reservation_under_the_generation_a_move_retired<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let draining = walked(&mut bench, &server, &TO_DRAINING);
    let under = |generation| Intent {
        allocation: server.clone(),
        generation,
        kind: CommandKind::Create,
        attempt: 1,
    };
    let holder = Holder("ops-a".into());
    let retired = bench.store().reserve(&under(Generation(1)), &holder, 120_000);
    assert_eq!(retired, Ok(Reservation::Stale));
    let current = bench.store().reserve(&under(draining.generation), &holder, 120_000);
    assert!(matches!(current, Ok(Reservation::Reserved(_))), "{current:?}");
}

pub fn seals_a_server_only_once_every_command_reserved_for_it_has_settled<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let draining = walked(&mut bench, &server, &TO_DRAINING);
    let ticket = reserved(&mut bench, &server, draining.generation, CommandKind::Create);
    // the product reports nothing unknown, as one that does not see Rust Ops' commands would: the journal counts its
    // own for itself
    reported_for(&mut bench, &server, draining, DRAINED);
    assert_eq!(
        moved(&mut bench, &server, draining.revision, DRAINED),
        AuthorityMoved::Unsettled
    );
    settled(&mut bench, ticket, Settle::Unknown);
    assert_eq!(
        moved(&mut bench, &server, draining.revision, DRAINED),
        AuthorityMoved::Unsettled
    );
    assert_eq!(authority_of(&mut bench, &server), Some(draining));
    // another server's commands are its own
    let beside = bench.adopt();
    let beside_sealed = walked(&mut bench, &beside, &TO_SEALED);
    assert_eq!(beside_sealed.stage, Stage::Sealed);
    // a lookup found how it ended
    settled(&mut bench, ticket, Settle::Refused);
    let sealed = Authority {
        stage: Stage::Sealed,
        generation: draining.generation,
        revision: draining.revision + 1,
    };
    assert_eq!(
        moved(&mut bench, &server, draining.revision, DRAINED),
        AuthorityMoved::Moved(sealed)
    );
}

pub fn hands_a_server_to_its_customer_only_once_every_command_reserved_for_it_has_settled<B: AuthoritiesBench>(
    mut bench: B,
) {
    let server = bench.adopt();
    let sealed = walked(&mut bench, &server, &TO_SEALED);
    // the seal grows no generation, so the journal's generation fence lets a command in after it
    let cancel = reserved(&mut bench, &server, sealed.generation, CommandKind::Cancel);
    assert_eq!(
        moved(&mut bench, &server, sealed.revision, Event::AccessRevoked),
        AuthorityMoved::Unsettled
    );
    assert_eq!(authority_of(&mut bench, &server), Some(sealed));
    settled(&mut bench, cancel, Settle::Refused);
    let reviewed = walked_from(&mut bench, &server, sealed, &[Event::AccessRevoked, Event::SetupFailed]);
    // a setup a person looked at resumes under the same count
    let again = reserved(&mut bench, &server, reviewed.generation, CommandKind::Cancel);
    assert_eq!(
        moved(&mut bench, &server, reviewed.revision, Event::ResumeFromReview),
        AuthorityMoved::Unsettled
    );
    settled(&mut bench, again, Settle::Refused);
    let setting_up = Authority {
        stage: Stage::CustomerSetup,
        generation: reviewed.generation,
        revision: reviewed.revision + 1,
    };
    assert_eq!(
        moved(&mut bench, &server, reviewed.revision, Event::ResumeFromReview),
        AuthorityMoved::Moved(setting_up)
    );
}

pub fn sends_a_drain_with_a_command_in_flight_to_a_person_or_back_to_the_company<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let draining = walked(&mut bench, &server, &TO_DRAINING);
    reserved(&mut bench, &server, draining.generation, CommandKind::Create);
    let with_an_unknown = Event::Drained {
        unknown_effects: 1,
        export: Export::Verified,
    };
    reported_for(&mut bench, &server, draining, with_an_unknown);
    let reviewed = Authority {
        stage: Stage::NeedsReview(Cursor::Draining),
        generation: draining.generation,
        revision: draining.revision + 1,
    };
    assert_eq!(
        moved(&mut bench, &server, draining.revision, with_an_unknown),
        AuthorityMoved::Moved(reviewed)
    );
    let back = Authority {
        stage: Stage::Managed,
        generation: Generation(draining.generation.0 + 1),
        revision: reviewed.revision + 1,
    };
    assert_eq!(
        moved(&mut bench, &server, reviewed.revision, Event::Cancel),
        AuthorityMoved::Moved(back)
    );
}

const fn drained(unknown_effects: u32, export: Export) -> Fact {
    Fact::Drained {
        unknown_effects,
        export,
    }
}

pub fn moves_a_server_on_to_draining_only_once_the_product_reports_its_intake_frozen<B: AuthoritiesBench>(
    mut bench: B,
) {
    let server = bench.adopt();
    let requested = walked(&mut bench, &server, &[Event::RequestHandover]);
    assert_eq!(
        moved(&mut bench, &server, requested.revision, Event::IntakeFrozen),
        AuthorityMoved::Unreported
    );
    assert_eq!(authority_of(&mut bench, &server), Some(requested));
    assert_eq!(
        bench.report(&server, requested.revision, Fact::IntakeFrozen),
        ReportWritten::Written
    );
    let draining = Authority {
        stage: Stage::Draining,
        generation: Generation(2),
        revision: 2,
    };
    assert_eq!(
        moved(&mut bench, &server, requested.revision, Event::IntakeFrozen),
        AuthorityMoved::Moved(draining)
    );
}

pub fn seals_only_on_the_drain_the_product_reported_and_not_on_its_callers_word<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let draining = walked(&mut bench, &server, &TO_DRAINING);
    // the caller says nothing stayed unknown and the export is verified; the product said nothing, then otherwise
    for fact in [
        None,
        Some(drained(0, Export::Missing)),
        Some(drained(2, Export::Verified)),
        Some(drained(1, Export::Waived)),
    ] {
        if let Some(fact) = fact {
            assert_eq!(bench.report(&server, draining.revision, fact), ReportWritten::Written);
        }
        assert_eq!(
            moved(&mut bench, &server, draining.revision, DRAINED),
            AuthorityMoved::Unreported,
            "the product reported {fact:?}"
        );
        assert_eq!(authority_of(&mut bench, &server), Some(draining));
    }
    // an export the owner waived stands behind a seal as a verified one does
    let waived = drained(0, Export::Waived);
    assert_eq!(bench.report(&server, draining.revision, waived), ReportWritten::Written);
    let sealed = Authority {
        stage: Stage::Sealed,
        generation: draining.generation,
        revision: draining.revision + 1,
    };
    assert_eq!(
        moved(&mut bench, &server, draining.revision, waived.event()),
        AuthorityMoved::Moved(sealed)
    );
}

pub fn sends_a_drain_to_a_person_only_on_a_report_that_left_an_effect_unknown<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let draining = walked(&mut bench, &server, &TO_DRAINING);
    let with_an_unknown = Event::Drained {
        unknown_effects: 1,
        export: Export::Verified,
    };
    assert_eq!(
        moved(&mut bench, &server, draining.revision, with_an_unknown),
        AuthorityMoved::Unreported
    );
    assert_eq!(
        bench.report(&server, draining.revision, drained(0, Export::Verified)),
        ReportWritten::Written
    );
    assert_eq!(
        moved(&mut bench, &server, draining.revision, with_an_unknown),
        AuthorityMoved::Unreported
    );
    assert_eq!(authority_of(&mut bench, &server), Some(draining));
    // the review stands on the product's count, whatever its export
    assert_eq!(
        bench.report(&server, draining.revision, drained(3, Export::Missing)),
        ReportWritten::Written
    );
    let reviewed = Authority {
        stage: Stage::NeedsReview(Cursor::Draining),
        generation: draining.generation,
        revision: draining.revision + 1,
    };
    assert_eq!(
        moved(&mut bench, &server, draining.revision, with_an_unknown),
        AuthorityMoved::Moved(reviewed)
    );
}

pub fn drains_a_server_again_only_on_a_persons_word_at_its_review<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let left = drained(2, Export::Missing);
    let review = walked(
        &mut bench,
        &server,
        &[Event::RequestHandover, Event::IntakeFrozen, left.event()],
    );
    assert_eq!(review.stage, Stage::NeedsReview(Cursor::Draining));
    assert_eq!(
        moved(&mut bench, &server, review.revision, Event::ResumeFromReview),
        AuthorityMoved::Unreported
    );
    assert_eq!(authority_of(&mut bench, &server), Some(review));
    assert_eq!(
        bench.report(&server, review.revision - 1, Fact::Reviewed),
        ReportWritten::Stale
    );
    // a word said twice is one word
    for _ in 0..2 {
        assert_eq!(
            bench.report(&server, review.revision, Fact::Reviewed),
            ReportWritten::Written
        );
    }
    assert_eq!(reported(&mut bench, &server, review.revision), Some(Fact::Reviewed));
    let again = Authority {
        stage: Stage::Draining,
        generation: review.generation,
        revision: review.revision + 1,
    };
    assert_eq!(
        moved(&mut bench, &server, review.revision, Event::ResumeFromReview),
        AuthorityMoved::Moved(again)
    );
    // its word was said at the review: the drain is counted again from nothing
    assert_eq!(reported(&mut bench, &server, again.revision), None);
    assert_eq!(
        bench.report(&server, again.revision, Fact::Reviewed),
        ReportWritten::Refused
    );
}

pub fn reads_what_the_product_reported_at_each_revision_the_latest_within_it<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let requested = walked(&mut bench, &server, &[Event::RequestHandover]);
    assert_eq!(reported(&mut bench, &server, requested.revision), None);
    assert_eq!(
        bench.report(&server, requested.revision, Fact::IntakeFrozen),
        ReportWritten::Written
    );
    assert_eq!(
        reported(&mut bench, &server, requested.revision),
        Some(Fact::IntakeFrozen)
    );
    assert_eq!(reported(&mut bench, &server, 0), None);
    assert_eq!(reported(&mut bench, &server, requested.revision + 1), None);
    let draining = walked_from(&mut bench, &server, requested, &[Event::IntakeFrozen]);
    for fact in [drained(0, Export::Missing), drained(0, Export::Verified)] {
        assert_eq!(bench.report(&server, draining.revision, fact), ReportWritten::Written);
    }
    assert_eq!(
        reported(&mut bench, &server, draining.revision),
        Some(drained(0, Export::Verified))
    );
    // a revision's report stays when the server moves on
    assert_eq!(
        reported(&mut bench, &server, requested.revision),
        Some(Fact::IntakeFrozen)
    );
    let stranger = bench.stranger();
    assert_eq!(reported(&mut bench, &stranger, 0), None);
}

pub fn takes_a_report_only_at_the_revision_its_writer_saw_for_a_fact_its_stage_awaits<B: AuthoritiesBench>(
    mut bench: B,
) {
    let server = bench.adopt();
    assert_eq!(bench.report(&server, 0, Fact::IntakeFrozen), ReportWritten::Refused);
    let requested = walked(&mut bench, &server, &[Event::RequestHandover]);
    for seen in [0, requested.revision + 1, u64::MAX] {
        assert_eq!(
            bench.report(&server, seen, Fact::IntakeFrozen),
            ReportWritten::Stale,
            "at revision {seen}"
        );
    }
    assert_eq!(
        bench.report(&server, requested.revision, drained(0, Export::Verified)),
        ReportWritten::Refused
    );
    assert_eq!(reported(&mut bench, &server, requested.revision), None);
    let stranger = bench.stranger();
    assert_eq!(bench.report(&stranger, 0, Fact::IntakeFrozen), ReportWritten::Unadopted);
    let draining = walked_from(&mut bench, &server, requested, &[Event::IntakeFrozen]);
    assert_eq!(
        bench.report(&server, draining.revision, Fact::IntakeFrozen),
        ReportWritten::Refused
    );
    let sealed = walked_from(&mut bench, &server, draining, &[DRAINED]);
    assert_eq!(
        bench.report(&server, sealed.revision, drained(0, Export::Verified)),
        ReportWritten::Refused
    );
}

/// The stages a handover waits on the product at.
const AWAITING: [Stage; 3] = [
    Stage::HandoverRequested,
    Stage::Draining,
    Stage::NeedsReview(Cursor::Draining),
];

/// Enough to read every row a test run makes in one page.
const ALL: usize = 100_000;

fn handovers<B: AuthoritiesBench>(bench: &mut B, stages: &[Stage], after: Option<&AllocationId>) -> Vec<Handover> {
    bench
        .store()
        .handovers(stages, after, ALL)
        .unwrap_or_else(|fault| panic!("list: {fault:?}"))
}

fn listed_as(listed: &[Handover], allocation: &AllocationId) -> Option<Handover> {
    listed
        .iter()
        .find(|handover| handover.allocation == *allocation)
        .cloned()
}

/// A new server, its handover asked.
fn asked<B: AuthoritiesBench>(bench: &mut B) -> (AllocationId, Authority) {
    let server = bench.adopt();
    let requested = walked(bench, &server, &[Event::RequestHandover]);
    (server, requested)
}

pub fn lists_the_servers_at_the_stages_asked_each_with_the_report_at_its_revision<B: AuthoritiesBench>(mut bench: B) {
    let managed = bench.adopt();
    let (waiting, waiting_at) = asked(&mut bench);
    let (frozen, frozen_at) = asked(&mut bench);
    assert_eq!(
        bench.report(&frozen, frozen_at.revision, Fact::IntakeFrozen),
        ReportWritten::Written
    );
    let draining = bench.adopt();
    let draining_at = walked(&mut bench, &draining, &TO_DRAINING);
    let left = drained(0, Export::Missing);
    assert_eq!(
        bench.report(&draining, draining_at.revision, left),
        ReportWritten::Written
    );
    let looked_at = bench.adopt();
    let review_at = walked(
        &mut bench,
        &looked_at,
        &[
            Event::RequestHandover,
            Event::IntakeFrozen,
            drained(1, Export::Missing).event(),
        ],
    );
    assert_eq!(
        bench.report(&looked_at, review_at.revision, Fact::Reviewed),
        ReportWritten::Written
    );
    let sealed = bench.adopt();
    walked(&mut bench, &sealed, &TO_SEALED);

    let listed = handovers(&mut bench, &AWAITING, None);
    assert_eq!(listed_as(&listed, &managed), None);
    assert_eq!(listed_as(&listed, &sealed), None);
    let expected = [
        (waiting.clone(), waiting_at, None),
        (frozen.clone(), frozen_at, Some(Fact::IntakeFrozen)),
        (draining.clone(), draining_at, Some(left)),
        (looked_at.clone(), review_at, Some(Fact::Reviewed)),
    ];
    for (allocation, authority, reported) in expected {
        assert_eq!(
            listed_as(&listed, &allocation),
            Some(Handover {
                allocation: allocation.clone(),
                authority,
                reported,
            })
        );
    }

    let only_draining = handovers(&mut bench, &[Stage::Draining], None);
    assert!(
        only_draining
            .iter()
            .all(|handover| handover.authority.stage == Stage::Draining),
        "{only_draining:?}"
    );
    assert!(listed_as(&only_draining, &draining).is_some());
    assert_eq!(listed_as(&only_draining, &waiting), None);
    assert_eq!(listed_as(&only_draining, &frozen), None);
}

pub fn lists_no_report_made_at_an_earlier_revision_of_a_server<B: AuthoritiesBench>(mut bench: B) {
    let (server, requested) = asked(&mut bench);
    assert_eq!(
        bench.report(&server, requested.revision, Fact::IntakeFrozen),
        ReportWritten::Written
    );
    // the handover cancelled and asked again: the stage awaits the same fact, at a revision nothing was reported at
    let again = walked_from(&mut bench, &server, requested, &[Event::Cancel, Event::RequestHandover]);
    assert_eq!(again.stage, Stage::HandoverRequested);
    let listed = handovers(&mut bench, &AWAITING, None);
    assert_eq!(
        listed_as(&listed, &server),
        Some(Handover {
            allocation: server.clone(),
            authority: again,
            reported: None,
        })
    );
}

pub fn lists_servers_in_a_handover_in_the_allocations_order_after_the_one_given<B: AuthoritiesBench>(mut bench: B) {
    let mut mine: Vec<AllocationId> = (0..3).map(|_| asked(&mut bench).0).collect();
    mine.sort();
    let all: Vec<AllocationId> = handovers(&mut bench, &AWAITING, None)
        .into_iter()
        .map(|handover| handover.allocation)
        .collect();
    assert!(all.windows(2).all(|pair| pair[0] < pair[1]), "not in order: {all:?}");
    let after: Vec<AllocationId> = handovers(&mut bench, &AWAITING, Some(&mine[0]))
        .into_iter()
        .map(|handover| handover.allocation)
        .collect();
    assert!(after.iter().all(|allocation| *allocation > mine[0]), "{after:?}");
    assert!(after.contains(&mine[1]) && after.contains(&mine[2]), "{after:?}");
}

pub fn lists_no_more_servers_in_a_handover_than_asked<B: AuthoritiesBench>(mut bench: B) {
    asked(&mut bench);
    asked(&mut bench);
    let one = bench
        .store()
        .handovers(&AWAITING, None, 1)
        .unwrap_or_else(|fault| panic!("list: {fault:?}"));
    assert_eq!(one.len(), 1);
}
