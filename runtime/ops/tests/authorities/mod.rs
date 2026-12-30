//! Who holds each server, at its port (`Authorities`, ADR-197), the same as `app/src/test/sql/ops-authority.test.ts`
//! holds for the door of migrations 0039 and 0041, and the facts the product reports that its moves stand on
//! (`Reports`, ADR-198), as `app/src/test/sql/ops-reports.test.ts` holds for migration 0042, and the one reinstall that
//! brings a server back (ADR-209), as `app/src/test/sql/ops-reinstalls.test.ts` holds for migration 0048, and the new
//! host its rebuild stands on (`Rebuilds`, ADR-220), as `app/src/test/sql/ops-rebuilds.test.ts` holds for migration
//! 0050, and whose each move is (ADR-221), as `app/src/test/sql/ops-asks.test.ts` holds for migration 0051, and the list of servers a handover waits on, each with its report (`Handovers`). Each rule is one function over an `AuthoritiesBench`, and
//! `authorities_contract!` runs every one on an adapter: `tests/journal.rs` on the memory journal,
//! `tests/postgres_journal.rs` on Postgres. A rule that lists holds whatever else the store lists, since the Postgres one
//! is shared by every test of its run.

use uwu_ops::{
    AllocationId, Authorities, Authority, AuthorityMoved, CommandKind, Cursor, Event, Export, Fact, Generation,
    Handover, Handovers, Holder, HostSeen, HostSignal, Intent, Journal, OnJournal, Outcome, Pending, ProviderRef,
    Rebuild, Rebuilds, Refusal, Releases, ReportWritten, Reports, Reservation, Settle, Stage, Ticket,
};

use crate::persons::Persons;

/// A journal that keeps who holds each server, the door that adopts one, and the product's doors that report a fact and
/// let a host in.
pub trait AuthoritiesBench {
    type Store: Persons + Journal + Reports + Handovers + Rebuilds + Releases;
    fn store(&mut self) -> &mut Self::Store;
    /// A new allocation in the journal: managed, at generation 1 and revision 0.
    fn adopt(&mut self) -> AllocationId;
    /// The id of a server that exists and is not in the journal.
    fn stranger(&mut self) -> AllocationId;
    /// The product's report, against the revision it saw, under the server's own organization.
    fn report(&mut self, allocation: &AllocationId, seen: u64, fact: Fact) -> ReportWritten;
    /// A host brings the product's server the token its reinstall carried, opened under the server's generation: what
    /// it is told, heard or let in.
    fn host_asks(&mut self, allocation: &AllocationId) -> HostSeen;
    /// The provider answered the command: it took it under a reference, or refused it. Whoever sent it writes so on its
    /// receipt.
    fn answered(&mut self, ticket: Ticket, taken_as: Option<&ProviderRef>);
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
            makes_none_of_a_persons_moves_for_rust_ops,
            sends_a_drain_that_left_effects_unknown_to_a_person,
            moves_nothing_for_what_a_host_does_on_its_own,
            fences_a_reservation_under_the_generation_a_move_retired,
            seals_a_server_only_once_every_command_reserved_for_it_has_settled,
            hands_a_server_to_its_customer_only_once_every_command_reserved_for_it_has_settled,
            sends_a_drain_with_a_command_in_flight_to_a_person_or_back_to_the_company,
            gives_a_reinstall_only_to_a_server_whose_owner_approved_its_return,
            gives_one_accepted_reinstall_in_a_generation_and_another_when_the_server_comes_back_again,
            leaves_a_server_its_customers_only_while_no_reinstall_may_have_been_sent,
            starts_the_attempts_again_once_a_return_was_called_off,
            begins_a_rebuild_only_once_the_provider_took_a_reinstall,
            verifies_a_rebuild_only_once_its_new_host_was_heard,
            restores_a_server_only_once_its_new_host_was_let_in,
            sends_a_rebuild_to_a_person_and_back_whatever_was_seen_of_its_host,
            answers_what_was_seen_of_the_host_of_the_present_generation,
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

/// The move, made by whoever's it is.
pub fn moved<B: AuthoritiesBench>(bench: &mut B, allocation: &AllocationId, seen: u64, event: Event) -> AuthorityMoved {
    bench
        .store()
        .moved_by_its_own(allocation, seen, event)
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

/// The new host does what `event` stands on, if it stands on one.
fn host_seen_for<B: AuthoritiesBench>(bench: &mut B, allocation: &AllocationId, event: Event) {
    let expected = match event {
        Event::ReinstallVerified => HostSeen::Heard,
        Event::Restored => HostSeen::LetIn,
        _ => return,
    };
    assert_eq!(bench.host_asks(allocation), expected, "for {event:?}");
}

/// What the journal has seen of the server's new host.
fn rebuild_of<B: AuthoritiesBench>(bench: &mut B, allocation: &AllocationId) -> Option<Rebuild> {
    bench
        .store()
        .rebuild(allocation)
        .unwrap_or_else(|fault| panic!("read the rebuild: {fault:?}"))
}

fn host_of<B: AuthoritiesBench>(bench: &mut B, allocation: &AllocationId) -> Option<HostSeen> {
    rebuild_of(bench, allocation).map(|rebuild| rebuild.host)
}

/// `walked`, from where the server stands, the product reporting each fact a move stands on first, and the new host
/// doing what one stands on.
pub fn walked_from<B: AuthoritiesBench>(
    bench: &mut B,
    allocation: &AllocationId,
    from: Authority,
    events: &[Event],
) -> Authority {
    let mut current = from;
    for &event in events {
        reported_for(bench, allocation, current, event);
        host_seen_for(bench, allocation, event);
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

/// From the company's hands to its owner's approval of its return.
const TO_APPROVED: [Event; 6] = [
    Event::RequestHandover,
    Event::IntakeFrozen,
    DRAINED,
    Event::AccessRevoked,
    Event::CustomerHostVerified,
    Event::ApproveRestore,
];

/// The journal's answer to one attempt of a command for the server under `generation`.
fn reservation_for<B: AuthoritiesBench>(
    bench: &mut B,
    allocation: &AllocationId,
    generation: Generation,
    kind: CommandKind,
    attempt: u32,
) -> Reservation {
    let intent = Intent {
        allocation: allocation.clone(),
        generation,
        kind,
        attempt,
    };
    bench
        .store()
        .reserve(&intent, &Holder("ops-a".into()), 120_000)
        .unwrap_or_else(|fault| panic!("reserve {intent}: {fault:?}"))
}

/// A command reserved for the server under `generation`: the ticket of its first attempt.
fn reserved<B: AuthoritiesBench>(
    bench: &mut B,
    allocation: &AllocationId,
    generation: Generation,
    kind: CommandKind,
) -> Ticket {
    match reservation_for(bench, allocation, generation, kind, 1) {
        Reservation::Reserved(ticket) => ticket,
        other => panic!("{kind:?} under {generation:?}: {other:?}"),
    }
}

/// A server whose return its owner approved, reinstalled by its provider, its new host let in; it waits for its owner.
fn restored<B: AuthoritiesBench>(bench: &mut B, allocation: &AllocationId, approved: Authority) -> Authority {
    let ticket = reserved(bench, allocation, approved.generation, CommandKind::Reinstall);
    settled(bench, ticket, Settle::Accepted(ProviderRef("9002".into())));
    walked_from(
        bench,
        allocation,
        approved,
        &[Event::ReinstallSubmitted, Event::ReinstallVerified, Event::Restored],
    )
}

/// The same server taken back by its owner; the authority it ends at.
fn came_back<B: AuthoritiesBench>(bench: &mut B, allocation: &AllocationId, approved: Authority) -> Authority {
    let ready = restored(bench, allocation, approved);
    walked_from(bench, allocation, ready, &[Event::Resume])
}

/// How the command ended, written with its ticket.
fn settled<B: AuthoritiesBench>(bench: &mut B, ticket: Ticket, outcome: Settle) {
    match &outcome {
        Settle::Accepted(reference) => bench.answered(ticket, Some(reference)),
        Settle::Refused => bench.answered(ticket, None),
        Settle::TurnedDown | Settle::Unknown => {}
    }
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
    let approved = walked(
        &mut bench,
        &server,
        &[
            Event::RequestHandover,
            Event::IntakeFrozen,
            DRAINED,
            Event::AccessRevoked,
            Event::CustomerHostVerified,
            Event::ApproveRestore,
        ],
    );
    let back = came_back(&mut bench, &server, approved);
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

/// The owner's four asks and an operator's word on a step that failed: each at a server where the machine allows it, so
/// nothing but whose it is stands in Rust Ops' way.
pub fn makes_none_of_a_persons_moves_for_rust_ops<B: AuthoritiesBench>(mut bench: B) {
    let failed = [&TO_APPROVED[..4], &[Event::SetupFailed]].concat();
    let cases: [(&[Event], Event); 5] = [
        (&[], Event::RequestHandover),
        (&TO_SEALED, Event::Cancel),
        (&TO_APPROVED[..5], Event::ApproveRestore),
        (&TO_APPROVED, Event::Cancel),
        (&failed, Event::ResumeFromReview),
    ];
    for (way, theirs) in cases {
        let server = bench.adopt();
        let at = walked(&mut bench, &server, way);
        let answer = bench.store().move_authority(&server, at.revision, theirs);
        assert_eq!(answer, Ok(AuthorityMoved::NotItsCallers), "{theirs:?} from {at:?}");
        assert_eq!(authority_of(&mut bench, &server), Some(at));
    }

    let server = bench.adopt();
    let approved = walked(&mut bench, &server, &TO_APPROVED);
    let ready = restored(&mut bench, &server, approved);
    let answer = bench.store().move_authority(&server, ready.revision, Event::Resume);
    assert_eq!(answer, Ok(AuthorityMoved::NotItsCallers));
    assert_eq!(authority_of(&mut bench, &server), Some(ready));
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

pub fn gives_a_reinstall_only_to_a_server_whose_owner_approved_its_return<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let mut current = MANAGED;
    for event in TO_APPROVED {
        assert_eq!(
            reservation_for(&mut bench, &server, current.generation, CommandKind::Reinstall, 1),
            Reservation::Held,
            "at {:?}",
            current.stage
        );
        current = walked_from(&mut bench, &server, current, &[event]);
    }
    // the generation is judged first: a command planned before the server moved on is told so
    let before = Generation(current.generation.0 - 1);
    assert_eq!(
        reservation_for(&mut bench, &server, before, CommandKind::Reinstall, 1),
        Reservation::Stale
    );
    let first = reservation_for(&mut bench, &server, current.generation, CommandKind::Reinstall, 1);
    assert!(matches!(first, Reservation::Reserved(_)), "{first:?}");
}

pub fn gives_one_accepted_reinstall_in_a_generation_and_another_when_the_server_comes_back_again<
    B: AuthoritiesBench,
>(
    mut bench: B,
) {
    let server = bench.adopt();
    let approved = walked(&mut bench, &server, &TO_APPROVED);
    let ticket = reserved(&mut bench, &server, approved.generation, CommandKind::Reinstall);
    settled(&mut bench, ticket, Settle::Accepted(ProviderRef("9002".into())));
    assert_eq!(
        reservation_for(&mut bench, &server, approved.generation, CommandKind::Reinstall, 2),
        Reservation::Done
    );
    let back = walked_from(
        &mut bench,
        &server,
        approved,
        &[
            Event::ReinstallSubmitted,
            Event::ReinstallVerified,
            Event::Restored,
            Event::Resume,
        ],
    );
    let again = walked_from(&mut bench, &server, back, &TO_APPROVED);
    assert_eq!(came_back(&mut bench, &server, again).stage, Stage::Managed);
}

pub fn leaves_a_server_its_customers_only_while_no_reinstall_may_have_been_sent<B: AuthoritiesBench>(mut bench: B) {
    let called_off = |approved: Authority| Authority {
        stage: Stage::SelfManaged,
        generation: Generation(approved.generation.0 + 1),
        revision: approved.revision + 1,
    };
    let untouched = bench.adopt();
    let approved = walked(&mut bench, &untouched, &TO_APPROVED);
    assert_eq!(
        moved(&mut bench, &untouched, approved.revision, Event::Cancel),
        AuthorityMoved::Moved(called_off(approved))
    );

    let refused = bench.adopt();
    let approved = walked(&mut bench, &refused, &TO_APPROVED);
    let ticket = reserved(&mut bench, &refused, approved.generation, CommandKind::Reinstall);
    let cancel = |bench: &mut B| moved(bench, &refused, approved.revision, Event::Cancel);
    assert_eq!(cancel(&mut bench), AuthorityMoved::Unsettled);
    settled(&mut bench, ticket, Settle::Unknown);
    assert_eq!(cancel(&mut bench), AuthorityMoved::Unsettled);
    assert_eq!(authority_of(&mut bench, &refused), Some(approved));
    settled(&mut bench, ticket, Settle::Refused);
    assert_eq!(cancel(&mut bench), AuthorityMoved::Moved(called_off(approved)));

    // what its customer would get back is gone
    let wiped = bench.adopt();
    let approved = walked(&mut bench, &wiped, &TO_APPROVED);
    let ticket = reserved(&mut bench, &wiped, approved.generation, CommandKind::Reinstall);
    settled(&mut bench, ticket, Settle::Accepted(ProviderRef("9002".into())));
    assert_eq!(
        moved(&mut bench, &wiped, approved.revision, Event::Cancel),
        AuthorityMoved::ReinstallSent
    );
    assert_eq!(authority_of(&mut bench, &wiped), Some(approved));

    // the end of its contract wipes nothing, so it holds back nothing
    let ending = bench.adopt();
    let approved = walked(&mut bench, &ending, &TO_APPROVED);
    reserved(&mut bench, &ending, approved.generation, CommandKind::Cancel);
    assert_eq!(
        moved(&mut bench, &ending, approved.revision, Event::Cancel),
        AuthorityMoved::Moved(called_off(approved))
    );
}

pub fn starts_the_attempts_again_once_a_return_was_called_off<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let approved = walked(&mut bench, &server, &TO_APPROVED);
    let ticket = reserved(&mut bench, &server, approved.generation, CommandKind::Reinstall);
    settled(&mut bench, ticket, Settle::Refused);
    let again = walked_from(&mut bench, &server, approved, &[Event::Cancel, Event::ApproveRestore]);
    // what was planned for the return called off is fenced out, and what was refused under it is not counted
    assert_eq!(
        reservation_for(&mut bench, &server, approved.generation, CommandKind::Reinstall, 2),
        Reservation::Stale
    );
    assert_eq!(last_of(&mut bench, &server, CommandKind::Reinstall), None);
    reserved(&mut bench, &server, again.generation, CommandKind::Reinstall);
}

pub fn begins_a_rebuild_only_once_the_provider_took_a_reinstall<B: AuthoritiesBench>(mut bench: B) {
    let server = bench.adopt();
    let approved = walked(&mut bench, &server, &TO_APPROVED);
    let submitted = |bench: &mut B| moved(bench, &server, approved.revision, Event::ReinstallSubmitted);
    assert_eq!(submitted(&mut bench), AuthorityMoved::ReinstallUnsent);
    let first = reserved(&mut bench, &server, approved.generation, CommandKind::Reinstall);
    assert_eq!(submitted(&mut bench), AuthorityMoved::ReinstallUnsent);
    settled(&mut bench, first, Settle::Refused);
    assert_eq!(submitted(&mut bench), AuthorityMoved::ReinstallUnsent);
    // another server's reinstall is its own
    let beside = bench.adopt();
    let beside_approved = walked(&mut bench, &beside, &TO_APPROVED);
    let ticket = reserved(&mut bench, &beside, beside_approved.generation, CommandKind::Reinstall);
    settled(&mut bench, ticket, Settle::Accepted(ProviderRef("9002".into())));
    assert_eq!(submitted(&mut bench), AuthorityMoved::ReinstallUnsent);
    assert_eq!(authority_of(&mut bench, &server), Some(approved));

    let second = match reservation_for(&mut bench, &server, approved.generation, CommandKind::Reinstall, 2) {
        Reservation::Reserved(ticket) => ticket,
        other => panic!("a second attempt: {other:?}"),
    };
    settled(&mut bench, second, Settle::Accepted(ProviderRef("9003".into())));
    let rebuilding = Authority {
        stage: Stage::Rebuilding,
        generation: approved.generation,
        revision: approved.revision + 1,
    };
    assert_eq!(submitted(&mut bench), AuthorityMoved::Moved(rebuilding));
    assert_eq!(
        last_of(&mut bench, &server, CommandKind::Reinstall).map(|last| (last.attempts, last.last)),
        Some((2, Outcome::Accepted))
    );
}

/// A server its provider reinstalled, its rebuild begun.
pub fn rebuilding<B: AuthoritiesBench>(bench: &mut B) -> (AllocationId, Authority) {
    let server = bench.adopt();
    let begun = rebuild_begun(bench, &server);
    (server, begun)
}

/// Takes a server that never moved to where its provider reinstalled it and its rebuild began.
pub fn rebuild_begun<B: AuthoritiesBench>(bench: &mut B, server: &AllocationId) -> Authority {
    let approved = walked(bench, server, &TO_APPROVED);
    let ticket = reserved(bench, server, approved.generation, CommandKind::Reinstall);
    settled(bench, ticket, Settle::Accepted(ProviderRef("9002".into())));
    walked_from(bench, server, approved, &[Event::ReinstallSubmitted])
}

pub fn verifies_a_rebuild_only_once_its_new_host_was_heard<B: AuthoritiesBench>(mut bench: B) {
    let (server, begun) = rebuilding(&mut bench);
    // another server's host is its own
    let (beside, _) = rebuilding(&mut bench);
    assert_eq!(bench.host_asks(&beside), HostSeen::Heard);
    let verified = |bench: &mut B| moved(bench, &server, begun.revision, Event::ReinstallVerified);
    assert_eq!(verified(&mut bench), AuthorityMoved::HostUnseen);
    assert_eq!(authority_of(&mut bench, &server), Some(begun));
    assert_eq!(bench.host_asks(&server), HostSeen::Heard);
    let verifying = Authority {
        stage: Stage::Verifying,
        generation: begun.generation,
        revision: begun.revision + 1,
    };
    assert_eq!(verified(&mut bench), AuthorityMoved::Moved(verifying));
}

pub fn restores_a_server_only_once_its_new_host_was_let_in<B: AuthoritiesBench>(mut bench: B) {
    let (server, begun) = rebuilding(&mut bench);
    let verifying = walked_from(&mut bench, &server, begun, &[Event::ReinstallVerified]);
    let restored = |bench: &mut B| moved(bench, &server, verifying.revision, Event::Restored);
    // heard is not let in: it speaks for nobody yet
    assert_eq!(restored(&mut bench), AuthorityMoved::HostUnseen);
    assert_eq!(authority_of(&mut bench, &server), Some(verifying));
    assert_eq!(bench.host_asks(&server), HostSeen::LetIn);
    let ready = Authority {
        stage: Stage::ReadyPaused,
        generation: verifying.generation,
        revision: verifying.revision + 1,
    };
    assert_eq!(restored(&mut bench), AuthorityMoved::Moved(ready));
}

pub fn sends_a_rebuild_to_a_person_and_back_whatever_was_seen_of_its_host<B: AuthoritiesBench>(mut bench: B) {
    let (server, begun) = rebuilding(&mut bench);
    let again = walked_from(
        &mut bench,
        &server,
        begun,
        &[Event::RebuildFailed, Event::ResumeFromReview],
    );
    assert_eq!((again.stage, again.generation), (Stage::Rebuilding, begun.generation));
    let verifying = walked_from(&mut bench, &server, again, &[Event::ReinstallVerified]);
    // let in, the new host is past being heard, and the server still goes to a person and back
    assert_eq!(bench.host_asks(&server), HostSeen::LetIn);
    let resumed = walked_from(
        &mut bench,
        &server,
        verifying,
        &[Event::RestoreFailed, Event::ResumeFromReview],
    );
    assert_eq!(resumed.stage, Stage::Verifying);
}

pub fn answers_what_was_seen_of_the_host_of_the_present_generation<B: AuthoritiesBench>(mut bench: B) {
    let stranger = bench.stranger();
    assert_eq!(rebuild_of(&mut bench, &stranger), None);
    let (server, begun) = rebuilding(&mut bench);
    let fresh = rebuild_of(&mut bench, &server);
    // a server that just came to its stage has stood there for no time a check would call late
    assert!(
        matches!(fresh, Some(Rebuild { host: HostSeen::Unseen, stood_ms }) if stood_ms < 60_000),
        "{fresh:?}"
    );
    assert_eq!(bench.host_asks(&server), HostSeen::Heard);
    assert_eq!(host_of(&mut bench, &server), Some(HostSeen::Heard));
    let ready = walked_from(&mut bench, &server, begun, &[Event::ReinstallVerified, Event::Restored]);
    assert_eq!(host_of(&mut bench, &server), Some(HostSeen::LetIn));
    // the server's next return waits for a host of its own
    let managed = walked_from(&mut bench, &server, ready, &[Event::Resume]);
    let frozen = walked_from(&mut bench, &server, managed, &TO_APPROVED[..2]);
    assert_eq!(frozen.generation, Generation(managed.generation.0 + 1));
    assert_eq!(host_of(&mut bench, &server), Some(HostSeen::Unseen));
    walked_from(&mut bench, &server, frozen, &TO_APPROVED[2..]);
    assert_eq!(host_of(&mut bench, &server), Some(HostSeen::Unseen));
}

/// What the journal reads of `kind` for the server, as the planner is given it.
fn last_of<B: AuthoritiesBench>(
    bench: &mut B,
    allocation: &AllocationId,
    kind: CommandKind,
) -> Option<Pending<OnJournal>> {
    let snapshot = bench
        .store()
        .read(allocation)
        .unwrap_or_else(|fault| panic!("read: {fault:?}"))
        .unwrap_or_else(|| panic!("{allocation:?} is in the journal"));
    snapshot.last.into_iter().find(|pending| pending.kind == kind)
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
