//! The journal's rules at its port, the same as `app/src/test/sql/ops-journal.test.ts` holds for migration 0033. Each
//! rule is one function over a `Bench`, and `journal_contract!` runs every one on an adapter: `tests/journal.rs` on the
//! memory journal, `tests/postgres_journal.rs` on Postgres (ADR-188). A generation retires through the diagram
//! (`retire`), by its owner's moves (W-256).

use uwu_ops::{
    AllocationId, At, CommandKind, Generation, Holder, Intent, Journal, JournalFault, OnJournal, Outcome, Pending,
    ProviderRef, Reservation, Settle, Ticket,
};

use crate::persons::Persons;
use crate::retire::retire;

pub const LEASE: u64 = 120_000;

/// An adapter with one server adopted at generation 1, and a clock the test can move.
pub trait Bench {
    type Journal: Journal + Persons;
    fn journal(&mut self) -> &mut Self::Journal;
    fn server(&self) -> AllocationId;
    /// The journal's clock moves forward by this much.
    fn pass(&mut self, ms: u64);
    /// The journal's clock now.
    fn now(&mut self) -> At<OnJournal>;
    /// The provider answered the command: it took it under a reference, or refused it. Whoever sent it writes so on its
    /// receipt, which a journal that keeps receipts settles by.
    fn answered(&mut self, ticket: Ticket, taken_as: Option<&ProviderRef>);
}

/// Runs every rule below on the bench the expression builds, one test each.
#[macro_export]
macro_rules! journal_contract {
    ($bench:expr) => {
        journal_contract!(@each $bench;
            reserves_an_intent_once,
            reserves_nothing_under_a_stale_generation,
            holds_one_command_in_flight_per_server,
            never_reserves_an_attempt_after_an_accepted_one,
            never_orders_again_under_a_later_generation,
            settles_once_and_only_with_the_current_claim,
            gives_back_an_attempt_that_never_left,
            gives_back_an_attempt_only_with_the_current_claim,
            fences_a_holder_whose_lease_ended,
            reads_a_reclaimed_intent_as_unknown_until_a_lookup_settles_it,
            refuses_a_lease_outside_one_second_to_fifteen_minutes,
            leases_no_shorter_than_asked,
            refuses_an_attempt_outside_one_to_twenty,
            refuses_a_holder_of_no_characters_or_more_than_120,
            refuses_a_provider_id_of_no_characters_or_more_than_200,
            dates_an_open_attempt_by_its_reservation,
            dates_a_settled_attempt_by_its_settle,
            dates_a_read_by_its_own_clock,
        );
    };
    (@each $bench:expr; $($rule:ident),+ $(,)?) => {
        $(
            #[test]
            fn $rule() {
                contract::$rule($bench);
            }
        )+
    };
}

fn intent<B: Bench>(bench: &B, kind: CommandKind, attempt: u32) -> Intent {
    Intent {
        allocation: bench.server(),
        generation: Generation(1),
        kind,
        attempt,
    }
}

fn holder(name: &str) -> Holder {
    Holder(name.into())
}

fn reserved<B: Bench>(bench: &mut B, kind: CommandKind, attempt: u32) -> Ticket {
    let wanted = intent(bench, kind, attempt);
    match bench.journal().reserve(&wanted, &holder("ops-a"), LEASE) {
        Ok(Reservation::Reserved(ticket)) => ticket,
        other => panic!("expected a reservation, got {other:?}"),
    }
}

/// The provider's id for the bench's server: no other allocation is ordered under it.
fn order<B: Bench>(bench: &B) -> ProviderRef {
    ProviderRef(format!("order-{}", bench.server().0))
}

fn ordered<B: Bench>(bench: &B) -> Settle {
    Settle::Accepted(order(bench))
}

/// The order was taken, and settled so.
fn accepted<B: Bench>(bench: &mut B, ticket: Ticket) -> Result<bool, JournalFault> {
    let reference = order(bench);
    bench.answered(ticket, Some(&reference));
    bench.journal().settle(ticket, Settle::Accepted(reference))
}

/// The provider refused the command, and it is settled so.
fn refused<B: Bench>(bench: &mut B, ticket: Ticket) -> Result<bool, JournalFault> {
    bench.answered(ticket, None);
    bench.journal().settle(ticket, Settle::Refused)
}

/// Retires the generation the bench's server was held under; the one it is held under now.
fn retired<B: Bench>(bench: &mut B) -> Generation {
    let server = bench.server();
    retire(bench.journal(), &server).generation
}

fn last<B: Bench>(bench: &mut B) -> Option<Pending<OnJournal>> {
    let server = bench.server();
    let snapshot = bench.journal().read(&server).ok().flatten();
    snapshot.and_then(|s| s.last.into_iter().next())
}

pub fn reserves_an_intent_once<B: Bench>(mut bench: B) {
    reserved(&mut bench, CommandKind::Create, 1);
    let wanted = intent(&bench, CommandKind::Create, 1);
    let second = bench.journal().reserve(&wanted, &holder("ops-b"), LEASE);
    assert_eq!(second, Ok(Reservation::Taken));
}

pub fn reserves_nothing_under_a_stale_generation<B: Bench>(mut bench: B) {
    retired(&mut bench);
    let wanted = intent(&bench, CommandKind::Create, 1);
    let stale = bench.journal().reserve(&wanted, &holder("ops-a"), LEASE);
    assert_eq!(stale, Ok(Reservation::Stale));
}

pub fn holds_one_command_in_flight_per_server<B: Bench>(mut bench: B) {
    reserved(&mut bench, CommandKind::Create, 1);
    let cancel = intent(&bench, CommandKind::Cancel, 1);
    assert_eq!(
        bench.journal().reserve(&cancel, &holder("ops-b"), LEASE),
        Ok(Reservation::Busy)
    );
}

pub fn never_reserves_an_attempt_after_an_accepted_one<B: Bench>(mut bench: B) {
    let ticket = reserved(&mut bench, CommandKind::Create, 1);
    assert_eq!(accepted(&mut bench, ticket), Ok(true));
    let next = intent(&bench, CommandKind::Create, 2);
    assert_eq!(
        bench.journal().reserve(&next, &holder("ops-a"), LEASE),
        Ok(Reservation::Done)
    );
}

pub fn never_orders_again_under_a_later_generation<B: Bench>(mut bench: B) {
    let ticket = reserved(&mut bench, CommandKind::Create, 1);
    assert_eq!(accepted(&mut bench, ticket), Ok(true));
    let generation = retired(&mut bench);
    let later = Intent {
        generation,
        ..intent(&bench, CommandKind::Create, 1)
    };
    assert_eq!(
        bench.journal().reserve(&later, &holder("ops-b"), LEASE),
        Ok(Reservation::Done)
    );
    assert_eq!(
        last(&mut bench).map(|p| (p.generation, p.last)),
        Some((Generation(1), Outcome::Accepted))
    );
}

pub fn settles_once_and_only_with_the_current_claim<B: Bench>(mut bench: B) {
    let ticket = reserved(&mut bench, CommandKind::Create, 1);
    let forged = Ticket { claim: 2, ..ticket };
    assert_eq!(refused(&mut bench, forged), Ok(false));
    assert_eq!(bench.journal().settle(ticket, Settle::Refused), Ok(true));
    let order = ordered(&bench);
    assert_eq!(bench.journal().settle(ticket, order), Ok(false));
}

pub fn gives_back_an_attempt_that_never_left<B: Bench>(mut bench: B) {
    let ticket = reserved(&mut bench, CommandKind::Create, 1);

    assert_eq!(bench.journal().settle(ticket, Settle::TurnedDown), Ok(true));

    assert_eq!(last(&mut bench), None);
    let again = reserved(&mut bench, CommandKind::Create, 1);
    assert_ne!(again.intent_id, ticket.intent_id);
    // what the first one's holder says now is of no attempt the journal keeps
    assert_eq!(bench.journal().settle(ticket, Settle::Unknown), Ok(false));
    assert_eq!(accepted(&mut bench, again), Ok(true));
}

pub fn gives_back_an_attempt_only_with_the_current_claim<B: Bench>(mut bench: B) {
    let ticket = reserved(&mut bench, CommandKind::Create, 1);
    let forged = Ticket { claim: 2, ..ticket };
    assert_eq!(bench.journal().settle(forged, Settle::TurnedDown), Ok(false));
    bench.pass(LEASE);
    bench.pass(1);
    assert_eq!(bench.journal().settle(ticket, Settle::TurnedDown), Ok(false));
    assert!(last(&mut bench).is_some());
}

pub fn fences_a_holder_whose_lease_ended<B: Bench>(mut bench: B) {
    let ticket = reserved(&mut bench, CommandKind::Create, 1);
    assert_eq!(
        bench.journal().reclaim(ticket.intent_id, &holder("ops-b"), LEASE),
        Ok(None)
    );
    bench.pass(LEASE);
    let order = ordered(&bench);
    assert_eq!(bench.journal().settle(ticket, order), Ok(false));
    let taken = bench.journal().reclaim(ticket.intent_id, &holder("ops-b"), LEASE);
    assert_eq!(taken, Ok(Some(Ticket { claim: 2, ..ticket })));
    let order = ordered(&bench);
    assert_eq!(bench.journal().settle(ticket, order), Ok(false));
}

pub fn reads_a_reclaimed_intent_as_unknown_until_a_lookup_settles_it<B: Bench>(mut bench: B) {
    let ticket = reserved(&mut bench, CommandKind::Create, 1);
    bench.pass(LEASE);
    let taken = bench.journal().reclaim(ticket.intent_id, &holder("ops-b"), LEASE);
    assert_eq!(last(&mut bench).map(|p| p.last), Some(Outcome::Unknown));
    let taken = taken.ok().flatten().unwrap_or(ticket);
    assert_eq!(accepted(&mut bench, taken), Ok(true));
}

pub fn refuses_a_lease_outside_one_second_to_fifteen_minutes<B: Bench>(mut bench: B) {
    let wanted = intent(&bench, CommandKind::Create, 1);
    for lease in [999, 900_001] {
        let answer = bench.journal().reserve(&wanted, &holder("ops-a"), lease);
        assert!(matches!(answer, Err(JournalFault::Refused(_))), "{lease}: {answer:?}");
    }
}

pub fn leases_no_shorter_than_asked<B: Bench>(mut bench: B) {
    let wanted = intent(&bench, CommandKind::Create, 1);
    let answer = bench.journal().reserve(&wanted, &holder("ops-a"), 1_500);
    assert!(matches!(answer, Ok(Reservation::Reserved(_))), "{answer:?}");
    let server = bench.server();
    let open = bench.journal().read(&server).ok().flatten().and_then(|s| s.open);
    let now = bench.now();
    let left = open.map_or(0, |o| o.leased_until.since(now));
    assert!(left > 1_400, "a lease of 1.5 seconds has {left} ms left");
}

pub fn refuses_an_attempt_outside_one_to_twenty<B: Bench>(mut bench: B) {
    for attempt in [0, 21] {
        let wanted = intent(&bench, CommandKind::Create, attempt);
        let answer = bench.journal().reserve(&wanted, &holder("ops-a"), LEASE);
        assert!(matches!(answer, Err(JournalFault::Refused(_))), "{attempt}: {answer:?}");
    }
    reserved(&mut bench, CommandKind::Create, 20);
}

pub fn refuses_a_holder_of_no_characters_or_more_than_120<B: Bench>(mut bench: B) {
    let wanted = intent(&bench, CommandKind::Create, 1);
    for name in [String::new(), "x".repeat(121)] {
        let answer = bench.journal().reserve(&wanted, &Holder(name.clone()), LEASE);
        assert!(
            matches!(answer, Err(JournalFault::Refused(_))),
            "{}: {answer:?}",
            name.len()
        );
    }
    // characters, not bytes: 120 Arabic letters are 240 bytes
    let answer = bench.journal().reserve(&wanted, &Holder("ع".repeat(120)), LEASE);
    assert!(matches!(answer, Ok(Reservation::Reserved(_))), "{answer:?}");
}

pub fn refuses_a_provider_id_of_no_characters_or_more_than_200<B: Bench>(mut bench: B) {
    let ticket = reserved(&mut bench, CommandKind::Create, 1);
    for reference in [String::new(), "x".repeat(201)] {
        let answer = bench
            .journal()
            .settle(ticket, Settle::Accepted(ProviderRef(reference.clone())));
        assert!(
            matches!(answer, Err(JournalFault::Refused(_))),
            "{}: {answer:?}",
            reference.len()
        );
    }
    let longest = ProviderRef(format!("{:ط<200}", bench.server().0));
    bench.answered(ticket, Some(&longest));
    assert_eq!(bench.journal().settle(ticket, Settle::Accepted(longest)), Ok(true));
}

pub fn dates_an_open_attempt_by_its_reservation<B: Bench>(mut bench: B) {
    let ticket = reserved(&mut bench, CommandKind::Create, 1);
    bench.pass(5_000);
    assert_eq!(bench.journal().settle(ticket, Settle::Unknown), Ok(true));
    let dated = last(&mut bench).map(|p| p.last_at);
    let age = dated.map_or(0, |at| bench.now().since(at));
    assert!(
        age >= 5_000,
        "an unknown attempt dated {age} ms ago, not by its reservation"
    );
}

pub fn dates_a_settled_attempt_by_its_settle<B: Bench>(mut bench: B) {
    let ticket = reserved(&mut bench, CommandKind::Create, 1);
    bench.pass(5_000);
    assert_eq!(refused(&mut bench, ticket), Ok(true));
    let dated = last(&mut bench).map(|p| p.last_at);
    let age = dated.map_or(u64::MAX, |at| bench.now().since(at));
    assert!(age < 2_000, "a refused attempt dated {age} ms ago, not by its settle");
}

pub fn dates_a_read_by_its_own_clock<B: Bench>(mut bench: B) {
    let server = bench.server();
    let before = bench.now();
    let as_of = bench.journal().read(&server).ok().flatten().map(|s| s.as_of);
    let after = bench.now();
    assert!(
        as_of.is_some_and(|at| before <= at && at <= after),
        "{before:?} <= {as_of:?} <= {after:?}"
    );
}
