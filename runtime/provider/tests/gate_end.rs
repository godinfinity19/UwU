//! What a server's end and a server's wipe have to pass, and what becomes of one that was lost.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod world;

use uwu_provider::gate::request_name;
use uwu_provider::journal::{Dispatch, HostOpened, On, Settled};
use uwu_provider::servers::Server;
use uwu_provider::wire::{Answer, Kind, Order, Refusal, Seen, Status};
use uwu_provider::Day;
use world::{accepted, allocation, day, limits, name, order, server, taken, Takes, World, DAY, HOUR, NOON};

/// The day the provider of these tests ends a server on.
const END: &str = "2027-01-30";

/// The gate's own refusal: nothing left.
fn turned_down(why: Refusal) -> Answer {
    Answer::TurnedDown(why)
}

/// How the database closes an end that was accepted.
fn ends(server: &str, on: &str) -> Option<Settled> {
    Some(Settled::Accepted {
        server: server.to_owned(),
        ends_on: Some(day(on)),
    })
}

/// A gateway whose limits let servers be wiped.
fn wiping() -> World {
    World::with(&limits(|file| file["wipesADay"] = 1.into()))
}

/// Orders the first allocation's server, which the provider names 42.
fn with_a_server(world: World) -> World {
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    world.account().sent.clear();
    world
}

/// Changes the one server at the provider, as a person could in its panel.
fn change(world: &World, change: impl Fn(&mut Server)) {
    change(&mut world.account().servers[0]);
}

/// The database names `reference` for the next command, whatever it holds.
fn names(world: &World, order: &Order, reference: &str) {
    world.reserve(order);
    let mut books = world.books();
    let row = books.rows.last_mut().unwrap();
    row.is_reserved = false;
    row.receipt = Some((900, NOON));
    books.dispatch = Some(Dispatch::Leave {
        receipt: 900,
        provider: "contabo".to_owned(),
        on: On::Server(reference.to_owned()),
    });
}

#[test]
fn ends_the_allocations_own_server_and_keeps_the_day() {
    let world = with_a_server(World::new());
    let end = order(Kind::Cancel, 1);
    assert_eq!(world.ask(&end), accepted("42"));
    assert_eq!(world.sent(), ["cancel 42"]);
    assert_eq!(world.settled(&end), ends("42", END));
    assert_eq!(world.outcome(&end), accepted("42"));
}

#[test]
fn ends_no_server_that_the_provider_names_for_another() {
    for other in [
        name(2),
        "somebody-elses".to_owned(),
        String::new(),
        format!("{}x", name(1)),
    ] {
        let world = with_a_server(World::new());
        change(&world, |server| server.name.clone_from(&other));
        assert_eq!(
            world.ask(&order(Kind::Cancel, 1)),
            turned_down(Refusal::Mismatch),
            "{other:?}"
        );
        assert!(!world.has_receipt(&order(Kind::Cancel, 1)));
        assert!(world.sent().is_empty());
    }
}

#[test]
fn ends_no_server_of_our_own_even_under_the_allocations_name() {
    let world = World::new();
    world.account().servers = vec![server("777", &name(1))];
    let end = order(Kind::Cancel, 1);
    names(&world, &end, "777");
    assert_eq!(world.send(&end), turned_down(Refusal::Protected));
    assert!(world.sent().is_empty());
}

#[test]
fn ends_nothing_for_a_command_that_names_no_server() {
    let world = World::new();
    assert_eq!(world.ask(&order(Kind::Cancel, 1)), turned_down(Refusal::NoServer));
    let end = order(Kind::Cancel, 2);
    names(&world, &end, "41");
    assert_eq!(world.send(&end), turned_down(Refusal::NoServer));
    assert!(world.sent().is_empty());
}

#[test]
fn sends_no_second_end_for_a_server_that_is_ending() {
    let world = with_a_server(World::new());
    change(&world, |server| server.ends_on = Some(day("2027-01-15")));
    let end = order(Kind::Cancel, 1);
    assert_eq!(world.ask(&end), accepted("42"));
    assert_eq!(world.settled(&end), ends("42", "2027-01-15"));
    assert!(world.sent().is_empty());
}

#[test]
fn ends_no_more_in_a_day_than_the_limits_allow() {
    let world = World::with(&limits(|file| {
        file["servers"] = 10.into();
        file["ordersADay"] = 10.into();
        file["endsADay"] = 1.into();
    }));
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    assert_eq!(world.ask(&order(Kind::Create, 2)), accepted("43"));
    assert_eq!(world.ask(&order(Kind::Cancel, 1)), accepted("42"));
    assert_eq!(world.ask(&order(Kind::Cancel, 2)), turned_down(Refusal::Ceiling));
    world.later(DAY + 1);
    assert_eq!(world.ask(&order(Kind::Cancel, 2)), accepted("43"));
}

#[test]
fn ends_nothing_while_the_provider_cannot_be_read_or_the_record_cannot_be_kept() {
    let world = with_a_server(World::new());
    world.account().down = vec!["server"];
    assert_eq!(
        world.ask(&order(Kind::Cancel, 1)),
        turned_down(Refusal::ProviderUnreachable)
    );
    world.account().down.clear();
    world.disk().room = Some(0);
    let end = order(Kind::Cancel, 1);
    assert_eq!(world.ask(&end), Answer::Refused);
    assert_eq!(world.settled(&end), Some(Settled::Refused));
    assert!(world.sent().is_empty());
}

#[test]
fn gives_the_attempt_back_when_it_cannot_sign_in_to_end_or_to_wipe() {
    for kind in [Kind::Cancel, Kind::Reinstall] {
        let world = with_a_server(wiping());
        let change = order(kind, 1);
        world.books().calls.clear();
        world.account().down = vec!["sign_in"];
        assert_eq!(
            world.ask(&change),
            turned_down(Refusal::ProviderUnreachable),
            "{kind:?}"
        );
        assert!(!world.has_receipt(&change) && !world.books().calls.contains(&"open_host"));
        assert_eq!(world.record(), ["sent", "accepted"]);

        world.account().down.clear();
        assert_eq!(world.ask(&change), accepted("42"), "{kind:?}");
    }
}

#[test]
fn reads_the_end_of_a_lost_command_from_the_server_itself() {
    let world = with_a_server(World::new());
    let end = order(Kind::Cancel, 1);
    world.account().takes = Takes::Nothing;
    assert_eq!(world.ask(&end), Answer::Unknown);
    assert_eq!(world.outcome(&end), Answer::Unknown);
    assert_eq!(world.settled(&end), None);
    change(&world, |server| server.ends_on = Some(day(END)));
    assert_eq!(world.outcome(&end), accepted("42"));
    assert_eq!(world.settled(&end), ends("42", END));
    assert_eq!(world.sent(), ["cancel 42"]);
}

/// A server that still stands an hour later with no last day was never ended, and each month of it is paid for.
#[test]
fn lets_a_lost_end_be_sent_again_once_its_server_has_stood_for_an_hour_with_no_last_day() {
    let world = with_a_server(World::new());
    let end = order(Kind::Cancel, 1);
    world.account().takes = Takes::Nothing;
    assert_eq!(world.ask(&end), Answer::Unknown);
    world.later(HOUR);
    assert_eq!(world.outcome(&end), Answer::Unknown);
    world.later(1);
    assert_eq!(world.outcome(&end), Answer::Refused);
    assert_eq!(world.settled(&end), Some(Settled::Refused));

    world.account().takes = Takes::It;
    let again = Order { attempt: 2, ..end };
    assert_eq!(world.ask(&again), accepted("42"));
    assert_eq!(world.settled(&again), ends("42", END));
    assert_eq!(world.sent(), ["cancel 42", "cancel 42"]);
}

#[test]
fn keeps_a_server_in_its_count_though_the_provider_shows_none_to_end() {
    let world = with_a_server(World::new());
    world.account().servers.clear();
    assert_eq!(world.ask(&order(Kind::Cancel, 1)), turned_down(Refusal::NoServer));
    world.later(DAY + 1);
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Held));
}

#[test]
fn takes_no_server_for_ended_because_the_provider_shows_none() {
    let world = with_a_server(World::new());
    let end = order(Kind::Cancel, 1);
    world.account().takes = Takes::Nothing;
    assert_eq!(world.ask(&end), Answer::Unknown);
    world.account().down = vec!["server"];
    assert_eq!(world.outcome(&end), Answer::Unknown);
    world.account().down.clear();
    world.account().servers.clear();
    world.later(DAY);
    assert_eq!(world.outcome(&end), Answer::Unknown);
    assert_eq!(world.settled(&end), None);
    assert_eq!(world.record(), ["sent", "accepted", "sent", "unanswered"]);
}

#[test]
fn wipes_nothing_while_the_limits_allow_no_wipe() {
    let world = with_a_server(World::new());
    assert_eq!(world.ask(&order(Kind::Reinstall, 1)), turned_down(Refusal::WipesOff));
    assert!(world.sent().is_empty() && world.account().wipes.is_empty());
}

#[test]
fn wipes_the_allocations_own_server_under_a_name_made_of_the_command() {
    let world = with_a_server(wiping());
    let wipe = order(Kind::Reinstall, 1);
    assert_eq!(world.ask(&wipe), accepted("42"));
    assert_eq!(world.sent(), ["wipe 42"]);
    assert_eq!(world.account().wipes[0].1, request_name(&wipe));
    assert!(world.account().first_boots[1].contains(world::TOKEN));
    assert_eq!(world.settled(&wipe), taken("42"));
}

#[test]
fn names_a_wipe_by_its_allocation_generation_and_attempt() {
    // worked out apart, with python's hashlib
    let named = [
        (1, 1, "95cca8c8-f0f6-49b2-b72c-586c792b5214"),
        (1, 2, "afc6b6e1-027f-4533-bb6a-c94ee9899062"),
        (2, 1, "879f53ec-216e-48fa-b6aa-83dfaff6c18a"),
    ];
    for (generation, attempt, name) in named {
        let wipe = Order {
            generation,
            attempt,
            ..order(Kind::Reinstall, 1)
        };
        assert_eq!(request_name(&wipe), name);
    }
}

#[test]
fn wipes_no_server_that_is_another_or_our_own() {
    let world = with_a_server(wiping());
    change(&world, |server| server.name = name(2));
    assert_eq!(world.ask(&order(Kind::Reinstall, 1)), turned_down(Refusal::Mismatch));

    let world = wiping();
    world.account().servers = vec![server("777", &name(1))];
    let wipe = order(Kind::Reinstall, 1);
    names(&world, &wipe, "777");
    assert_eq!(world.send(&wipe), turned_down(Refusal::Protected));
    assert!(world.sent().is_empty());
}

#[test]
fn never_wipes_again_for_a_restored_database() {
    // the gateway's own record knows the command
    let mut world = with_a_server(wiping());
    let wipe = order(Kind::Reinstall, 1);
    assert_eq!(world.ask(&wipe), accepted("42"));
    world.books().rows.retain(|row| row.order != wipe);
    world.start_again();
    assert_eq!(world.ask(&wipe), Answer::Unknown);
    assert_eq!(world.sent(), ["wipe 42"]);

    // and where that record is new as well, the provider knows the request
    let world = with_a_server(World::with(&limits(|file| file["wipesADay"] = 5.into())));
    world.account().wipes = vec![("42".to_owned(), request_name(&wipe))];
    assert_eq!(world.ask(&wipe), accepted("42"));
    assert!(world.sent().is_empty());
}

#[test]
fn wipes_nothing_while_the_provider_cannot_say_whether_it_did() {
    let world = with_a_server(wiping());
    world.account().down = vec!["was_wiped"];
    assert_eq!(
        world.ask(&order(Kind::Reinstall, 1)),
        turned_down(Refusal::ProviderUnreachable)
    );
    assert!(world.sent().is_empty());
}

#[test]
fn wipes_no_more_in_a_day_than_the_limits_allow() {
    let world = with_a_server(wiping());
    assert_eq!(world.ask(&order(Kind::Reinstall, 1)), accepted("42"));
    let next = Order {
        generation: 2,
        ..order(Kind::Reinstall, 1)
    };
    assert_eq!(world.ask(&next), turned_down(Refusal::Ceiling));
    assert_eq!(world.sent(), ["wipe 42"]);
}

#[test]
fn wipes_nothing_for_a_host_the_database_does_not_open_or_a_record_it_cannot_keep() {
    let world = with_a_server(wiping());
    world.books().host = HostOpened::No(Refusal::Held);
    assert_eq!(world.ask(&order(Kind::Reinstall, 1)), turned_down(Refusal::Held));

    let world = with_a_server(wiping());
    world.disk().room = Some(0);
    assert_eq!(world.ask(&order(Kind::Reinstall, 1)), Answer::Refused);
    assert!(world.sent().is_empty());
}

#[test]
fn takes_the_new_hosts_word_that_the_reinstall_ran_over_the_providers() {
    let world = with_a_server(wiping());
    let wipe = order(Kind::Reinstall, 1);
    world.account().takes = Takes::Nothing;
    assert_eq!(world.ask(&wipe), Answer::Unknown);
    assert_eq!(world.outcome(&wipe), Answer::Unknown);
    world.books().is_heard = true;
    world.account().down = vec!["was_wiped"];
    assert_eq!(world.outcome(&wipe), accepted("42"));
    assert_eq!(world.settled(&wipe), taken("42"));
}

#[test]
fn does_not_take_a_later_generations_host_for_the_word_of_an_earlier_wipe() {
    let world = with_a_server(wiping());
    let wipe = order(Kind::Reinstall, 1);
    world.account().takes = Takes::Nothing;
    assert_eq!(world.ask(&wipe), Answer::Unknown);
    world.reserve(&Order {
        generation: 2,
        ..wipe.clone()
    });
    world.books().is_heard = true;
    assert_eq!(world.outcome(&wipe), Answer::Unknown);
    let request = request_name(&wipe);
    world.account().wipes = vec![("42".to_owned(), request)];
    assert_eq!(world.outcome(&wipe), accepted("42"));
}

#[test]
fn says_a_command_never_left_only_when_that_is_certain() {
    let world = World::new();
    let create = order(Kind::Create, 1);
    // the database knows nothing of it, or whoever holds it may still send it
    assert_eq!(world.outcome(&create), Answer::Unknown);
    world.reserve(&create);
    assert_eq!(world.outcome(&create), Answer::Unknown);
    // it is not reserved any more, and was never given a receipt
    world.books().rows[0].is_reserved = false;
    assert_eq!(world.outcome(&create), turned_down(Refusal::NeverSent));
    // it has a receipt from before the record was opened
    world.books().rows[0].receipt = Some((5, NOON + 60_000));
    assert_eq!(world.outcome(&create), Answer::Unknown);
    // and one from after it, which the record would know
    world.books().rows[0].receipt = Some((5, NOON + 60_001));
    assert_eq!(world.outcome(&create), turned_down(Refusal::NeverSent));
    assert!(!world.has_receipt(&create));
    assert_eq!(world.outcome(&create), turned_down(Refusal::NeverSent));
    // a person found that nothing came of it
    world.books().rows[0].receipt = Some((5, NOON + 60_001));
    world.books().rows[0].settled = Some(Settled::Refused);
    assert_eq!(world.outcome(&create), Answer::Refused);
}

#[test]
fn never_says_a_command_did_not_leave_when_its_record_says_it_did() {
    let world = World::new();
    let create = order(Kind::Create, 1);
    assert_eq!(world.ask(&create), accepted("42"));
    // the database was brought back from before the receipt
    world.books().rows[0].receipt = None;
    world.books().rows[0].settled = None;
    assert_eq!(world.outcome(&create), Answer::Unknown);
}

#[test]
fn leaves_an_outcome_open_while_the_database_or_the_name_says_nothing() {
    let world = World::new();
    let create = order(Kind::Create, 1);
    world.account().takes = Takes::ItUnheard;
    assert_eq!(world.ask(&create), Answer::Unknown);
    world.books().down = vec!["sendings"];
    assert_eq!(world.outcome(&create), Answer::Unknown);
    world.books().down.clear();
    world.account().servers.push(server("43", &name(1)));
    assert_eq!(world.outcome(&create), Answer::Unknown);
    assert_eq!(world.settled(&create), None);
}

#[test]
fn looks_a_server_up_by_the_id_that_was_ordered() {
    let world = with_a_server(World::new());
    // the list is behind, and the id is not
    world.account().unlisted = vec!["42".to_owned()];
    world.account().down = vec!["named"];
    let seen = |ends_on: Option<Day>| Seen::Server {
        reference: "42".to_owned(),
        status: Status::Running,
        ends_on,
    };
    assert_eq!(world.lookup(1), Some(seen(None)));
    assert_eq!(world.books().addresses, [(allocation(1), "192.0.2.7".parse().unwrap())]);
    change(&world, |server| server.ends_on = Some(day(END)));
    assert_eq!(world.lookup(1), Some(seen(Some(day(END)))));
    change(&world, |server| server.name = name(2));
    assert_eq!(world.lookup(1), Some(Seen::Several));
    world.account().servers.clear();
    assert_eq!(world.lookup(1), Some(Seen::Gone));
}

#[test]
fn looks_a_server_up_by_name_only_while_no_order_is_known_to_have_been_taken() {
    let world = World::new();
    assert_eq!(world.lookup(1), Some(Seen::Nothing));
    world.account().servers = vec![server("42", &name(1))];
    assert!(matches!(world.lookup(1), Some(Seen::Server { reference, .. }) if reference == "42"));
    world.account().servers.push(server("43", &name(1)));
    assert_eq!(world.lookup(1), Some(Seen::Several));
}

#[test]
fn never_says_nothing_stands_when_it_could_not_look() {
    let world = with_a_server(World::new());
    world.account().down = vec!["server"];
    assert_eq!(world.lookup(1), None);
    world.account().down = vec!["named"];
    assert_eq!(world.lookup(2), None);
    world.books().down = vec!["sendings"];
    assert_eq!(world.lookup(1), None);
}

#[test]
fn answers_a_lookup_though_the_address_was_not_kept() {
    let world = with_a_server(World::new());
    world.books().down = vec!["address"];
    assert!(world.lookup(1).is_some());
}
