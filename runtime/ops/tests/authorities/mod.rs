//! Who holds each server, at its port (`Authorities`, ADR-197), the same as `app/src/test/sql/ops-authority.test.ts`
//! holds for the door of migrations 0039 and 0041. Each rule is one function over an `AuthoritiesBench`, and
//! `authorities_contract!` runs every one on an adapter: `tests/journal.rs` on the memory journal,
//! `tests/postgres_journal.rs` on Postgres.

use uwu_ops::{
    AllocationId, Authorities, Authority, AuthorityMoved, CommandKind, Cursor, Event, Export, Generation, Holder,
    HostSignal, Intent, Journal, Refusal, Reservation, Settle, Stage, Ticket,
};

/// A journal that keeps who holds each server, and the door that adopts one.
pub trait AuthoritiesBench {
    type Store: Authorities + Journal;
    fn store(&mut self) -> &mut Self::Store;
    /// A new allocation in the journal: managed, at generation 1 and revision 0.
    fn adopt(&mut self) -> AllocationId;
    /// The id of a server that exists and is not in the journal.
    fn stranger(&mut self) -> AllocationId;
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

/// `walked`, from where the server stands.
fn walked_from<B: AuthoritiesBench>(
    bench: &mut B,
    allocation: &AllocationId,
    from: Authority,
    events: &[Event],
) -> Authority {
    let mut current = from;
    for &event in events {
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
    // the drain reports nothing unknown, as a caller that did not count would: the journal counts for itself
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
