//! The journal's rules at its port, the same as `app/src/test/sql/ops-journal.test.ts` holds for migration 0033: a
//! Postgres adapter is held to these when Rust has a client.

use uwu_ops::{
    AllocationId, CommandKind, Generation, Holder, Intent, Journal, JournalFault, ManualClock, MemoryJournal, Outcome,
    ProviderRef, Reservation, Settle, Ticket,
};

const LEASE: u64 = 120_000;

fn server() -> AllocationId {
    AllocationId("server-1".into())
}

fn intent(kind: CommandKind, attempt: u32) -> Intent {
    Intent {
        allocation: server(),
        generation: Generation(1),
        kind,
        attempt,
    }
}

fn holder(name: &str) -> Holder {
    Holder(name.into())
}

fn adopted() -> (MemoryJournal, ManualClock) {
    let clock = ManualClock::starting_at(1_000_000);
    let mut journal = MemoryJournal::new(clock.clone());
    journal.adopt(&server());
    (journal, clock)
}

fn reserved(journal: &mut MemoryJournal, kind: CommandKind, attempt: u32) -> Ticket {
    match journal.reserve(&intent(kind, attempt), &holder("ops-a"), LEASE) {
        Ok(Reservation::Reserved(ticket)) => ticket,
        other => panic!("expected a reservation, got {other:?}"),
    }
}

fn ordered() -> Settle {
    Settle::Accepted(Some(ProviderRef("ovh-order-1".into())))
}

#[test]
fn reserves_an_intent_once() {
    let (mut journal, _) = adopted();
    reserved(&mut journal, CommandKind::Create, 1);
    let second = journal.reserve(&intent(CommandKind::Create, 1), &holder("ops-b"), LEASE);
    assert_eq!(second, Ok(Reservation::Taken));
}

#[test]
fn reserves_nothing_under_a_stale_generation() {
    let (mut journal, _) = adopted();
    journal.advance(&server(), Generation(1));
    let stale = journal.reserve(&intent(CommandKind::Create, 1), &holder("ops-a"), LEASE);
    assert_eq!(stale, Ok(Reservation::Stale));
}

#[test]
fn moves_the_generation_only_from_the_one_seen() {
    let (mut journal, _) = adopted();
    assert_eq!(journal.advance(&server(), Generation(1)), Some(Generation(2)));
    assert_eq!(journal.advance(&server(), Generation(1)), None);
}

#[test]
fn holds_one_command_in_flight_per_server() {
    let (mut journal, _) = adopted();
    reserved(&mut journal, CommandKind::Create, 1);
    let cancel = journal.reserve(&intent(CommandKind::Cancel, 1), &holder("ops-b"), LEASE);
    assert_eq!(cancel, Ok(Reservation::Busy));
}

#[test]
fn never_reserves_an_attempt_after_an_accepted_one() {
    let (mut journal, _) = adopted();
    let ticket = reserved(&mut journal, CommandKind::Create, 1);
    assert_eq!(journal.settle(ticket, ordered()), Ok(true));
    let again = journal.reserve(&intent(CommandKind::Create, 2), &holder("ops-a"), LEASE);
    assert_eq!(again, Ok(Reservation::Done));
}

#[test]
fn never_orders_again_under_a_later_generation() {
    let (mut journal, _) = adopted();
    let ticket = reserved(&mut journal, CommandKind::Create, 1);
    assert_eq!(journal.settle(ticket, ordered()), Ok(true));
    journal.advance(&server(), Generation(1));
    let later = Intent {
        generation: Generation(2),
        ..intent(CommandKind::Create, 1)
    };
    assert_eq!(journal.reserve(&later, &holder("ops-b"), LEASE), Ok(Reservation::Done));
    let snapshot = journal.read(&server()).ok().flatten();
    let last = snapshot.as_ref().and_then(|s| s.last.first());
    assert_eq!(
        last.map(|p| (p.generation, p.last)),
        Some((Generation(1), Outcome::Accepted))
    );
}

#[test]
fn settles_once_and_only_with_the_current_claim() {
    let (mut journal, _) = adopted();
    let ticket = reserved(&mut journal, CommandKind::Create, 1);
    let forged = Ticket { claim: 2, ..ticket };
    assert_eq!(journal.settle(forged, Settle::Refused), Ok(false));
    assert_eq!(journal.settle(ticket, Settle::Refused), Ok(true));
    assert_eq!(journal.settle(ticket, ordered()), Ok(false));
}

#[test]
fn refuses_an_accepted_order_without_the_providers_id() {
    let (mut journal, _) = adopted();
    let ticket = reserved(&mut journal, CommandKind::Create, 1);
    assert!(matches!(
        journal.settle(ticket, Settle::Accepted(None)),
        Err(JournalFault::Refused(_))
    ));
}

#[test]
fn fences_a_holder_whose_lease_ended() {
    let (mut journal, clock) = adopted();
    let ticket = reserved(&mut journal, CommandKind::Create, 1);
    assert_eq!(journal.reclaim(ticket.intent_id, &holder("ops-b"), LEASE), Ok(None));
    clock.advance(LEASE);
    assert_eq!(journal.settle(ticket, ordered()), Ok(false));
    let taken = journal.reclaim(ticket.intent_id, &holder("ops-b"), LEASE);
    assert_eq!(taken, Ok(Some(Ticket { claim: 2, ..ticket })));
    assert_eq!(journal.settle(ticket, ordered()), Ok(false));
}

#[test]
fn reads_a_reclaimed_intent_as_unknown_until_a_lookup_settles_it() {
    let (mut journal, clock) = adopted();
    let ticket = reserved(&mut journal, CommandKind::Create, 1);
    clock.advance(LEASE);
    let taken = journal.reclaim(ticket.intent_id, &holder("ops-b"), LEASE);
    let snapshot = journal.read(&server()).ok().flatten();
    let last = snapshot.as_ref().and_then(|s| s.last.first()).map(|p| p.last);
    assert_eq!(last, Some(Outcome::Unknown));
    assert_eq!(
        journal.settle(taken.ok().flatten().unwrap_or(ticket), ordered()),
        Ok(true)
    );
}

#[test]
fn refuses_a_lease_outside_one_second_to_fifteen_minutes() {
    let (mut journal, _) = adopted();
    let long = journal.reserve(&intent(CommandKind::Create, 1), &holder("ops-a"), 900_001);
    assert!(matches!(long, Err(JournalFault::Refused(_))));
}
