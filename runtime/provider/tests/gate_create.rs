//! What an order for a new server has to pass, and what becomes of one that was lost.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod world;

use uwu_provider::journal::{Dispatch, HostOpened, On, Settled};
use uwu_provider::limits::Terms;
use uwu_provider::wire::{Answer, Kind, Order, Refusal};
use world::{accepted, allocation, day, limits, name, order, server, taken, terms, Takes, World, DAY, HOUR, TOKEN};

/// A file with room for ten servers, so that another limit is the one that answers.
const TEN_SERVERS: fn(&mut serde_json::Value) = |file| {
    file["servers"] = 10.into();
    file["monthlyCents"] = 10_000.into();
    file["ordersADay"] = 10.into();
};

/// The gate's own refusal: nothing left.
fn turned_down(why: Refusal) -> Answer {
    Answer::TurnedDown(why)
}

/// The command's next try.
fn second(order: &Order) -> Order {
    Order {
        attempt: order.attempt + 1,
        ..order.clone()
    }
}

#[test]
fn orders_a_server_on_the_databases_terms_under_the_allocations_name() {
    let world = World::new();
    let create = order(Kind::Create, 1);
    assert_eq!(world.ask(&create), accepted("42"));
    assert_eq!(world.sent(), [format!("order {}", name(1))]);
    assert_eq!(world.settled(&create), taken("42"));
    assert_eq!(world.record(), ["sent", "accepted"]);
    let first_boot = world.account().first_boots[0].clone();
    assert!(first_boot.contains(TOKEN) && first_boot.contains(allocation(1).as_str()));
}

#[test]
fn orders_only_what_the_limits_name_at_the_price_they_name() {
    let others = [
        Terms {
            product: "V158".to_owned(),
            ..terms()
        },
        Terms {
            region: "SIN".to_owned(),
            ..terms()
        },
        Terms {
            monthly_cents: 1,
            ..terms()
        },
        Terms {
            monthly_cents: 1_400,
            ..terms()
        },
    ];
    for other in others {
        let world = World::new();
        world.books().terms = other;
        assert_eq!(world.ask(&order(Kind::Create, 1)), turned_down(Refusal::Terms));
        assert!(!world.has_receipt(&order(Kind::Create, 1)));
        assert!(world.sent().is_empty());
    }
    let world = World::new();
    world.books().provider = "another".to_owned();
    assert_eq!(world.ask(&order(Kind::Create, 1)), turned_down(Refusal::Terms));
    assert!(world.sent().is_empty());
}

#[test]
fn orders_no_more_servers_than_the_limits_allow_whatever_the_database_says() {
    let world = World::new();
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Ceiling));
    assert_eq!(world.sent().len(), 1);
}

#[test]
fn orders_for_no_more_money_than_the_limits_allow() {
    let world = World::with(&limits(|file| {
        TEN_SERVERS(file);
        file["monthlyCents"] = 1_100.into();
    }));
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    assert_eq!(world.ask(&order(Kind::Create, 2)), accepted("43"));
    assert_eq!(world.ask(&order(Kind::Create, 3)), turned_down(Refusal::Ceiling));
}

#[test]
fn orders_no_more_in_a_day_than_the_limits_allow() {
    let world = World::with(&limits(|file| {
        TEN_SERVERS(file);
        file["ordersADay"] = 2.into();
    }));
    // an order the provider said no to is none of the day's, and one whose answer was lost is
    world.account().takes = Takes::Not;
    assert_eq!(world.ask(&order(Kind::Create, 1)), Answer::Refused);
    world.account().takes = Takes::ItUnheard;
    assert_eq!(world.ask(&order(Kind::Create, 2)), Answer::Unknown);
    world.account().takes = Takes::It;
    assert_eq!(world.ask(&order(Kind::Create, 3)), accepted("43"));
    assert_eq!(world.ask(&order(Kind::Create, 4)), turned_down(Refusal::Ceiling));
    world.later(DAY + 1);
    // the same attempt again: it never left
    assert_eq!(world.ask(&order(Kind::Create, 4)), accepted("44"));
}

#[test]
fn takes_the_attempt_it_turned_down_once_there_is_room() {
    let world = World::new();
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    let second = order(Kind::Create, 2);
    assert_eq!(world.ask(&second), turned_down(Refusal::Ceiling));
    assert!(!world.has_receipt(&second));
    // its answer was lost on the way, and what became of it is asked
    assert_eq!(world.outcome(&second), turned_down(Refusal::NeverSent));
    world.account().servers[0].ends_on = Some(day("2026-12-30"));
    world.later(DAY + 1);
    assert_eq!(world.ask(&second), accepted("43"));
    assert_eq!(world.sent().len(), 2);
}

#[test]
fn leaves_a_command_it_turned_down_unknown_until_the_receipt_is_handed_back() {
    let world = World::new();
    let create = order(Kind::Create, 1);
    world.account().down = vec!["servers"];
    world.books().down = vec!["hand_back"];
    assert_eq!(world.ask(&create), Answer::Unknown);
    world.books().down.clear();
    assert_eq!(world.outcome(&create), turned_down(Refusal::NeverSent));
    assert!(!world.has_receipt(&create));
}

#[test]
fn never_sends_an_order_twice_though_a_restored_database_gives_its_receipt_again() {
    let mut world = World::with(&limits(TEN_SERVERS));
    let create = order(Kind::Create, 1);
    assert_eq!(world.ask(&create), accepted("42"));
    // the database is put back to before the order, and the gateway is started again
    world.books().rows.clear();
    world.start_again();
    assert_eq!(world.ask(&create), Answer::Unknown);
    assert_eq!(world.sent().len(), 1);
    // and what became of it is read in the record once the database asks
    world.books().rows[0].receipt = Some((1, 0));
    world.books().rows[0].is_reserved = false;
    assert_eq!(world.outcome(&create), accepted("42"));
    assert_eq!(world.settled(&create), taken("42"));
}

#[test]
fn answers_a_later_order_with_the_server_the_allocation_has() {
    let world = World::with(&limits(TEN_SERVERS));
    let create = order(Kind::Create, 1);
    assert_eq!(world.ask(&create), accepted("42"));
    assert_eq!(world.ask(&second(&create)), accepted("42"));
    assert_eq!(world.sent().len(), 1);
}

#[test]
fn says_nothing_of_a_refusal_whose_receipt_it_could_not_close() {
    let world = World::new();
    let create = order(Kind::Create, 1);
    world.account().takes = Takes::Not;
    world.books().down = vec!["settle"];
    assert_eq!(world.ask(&create), Answer::Unknown);
    world.books().down.clear();
    assert_eq!(world.outcome(&create), Answer::Refused);
    assert_eq!(world.settled(&create), Some(Settled::Refused));
}

#[test]
fn puts_no_new_server_beside_one_that_is_on_its_way_out_or_on_other_terms() {
    let world = World::with(&limits(TEN_SERVERS));
    let create = order(Kind::Create, 1);
    assert_eq!(world.ask(&create), accepted("42"));
    world.books().terms = Terms {
        product: "V154".to_owned(),
        monthly_cents: 1_400,
        ..terms()
    };
    assert_eq!(world.ask(&second(&create)), turned_down(Refusal::Held));
    world.books().terms = terms();
    world.account().servers[0].ends_on = Some(day("2027-01-30"));
    assert_eq!(world.ask(&second(&second(&create))), turned_down(Refusal::Held));
    assert_eq!(world.sent().len(), 1);
}

#[test]
fn does_not_order_again_while_an_order_may_have_been_taken() {
    let world = World::with(&limits(TEN_SERVERS));
    let create = order(Kind::Create, 1);
    world.account().takes = Takes::Nothing;
    assert_eq!(world.ask(&create), Answer::Unknown);
    assert_eq!(world.settled(&create), None);
    assert_eq!(world.outcome(&create), Answer::Unknown);
    assert_eq!(world.record(), ["sent", "unanswered"]);

    // a person settles it in the database: the gateway still waits out the provider's list
    world.account().takes = Takes::It;
    world.later(DAY);
    assert_eq!(world.ask(&second(&create)), turned_down(Refusal::Held));
    world.later(1);
    assert_eq!(world.ask(&second(&second(&create))), accepted("42"));
}

#[test]
fn finds_the_server_of_an_order_whose_answer_was_lost() {
    let world = World::new();
    let create = order(Kind::Create, 1);
    world.account().takes = Takes::ItUnheard;
    assert_eq!(world.ask(&create), Answer::Unknown);
    assert_eq!(world.outcome(&create), accepted("42"));
    assert_eq!(world.settled(&create), taken("42"));
    assert_eq!(world.record(), ["sent", "unanswered", "accepted"]);
}

#[test]
fn counts_a_lost_order_among_the_servers_that_stand() {
    let world = World::new();
    world.account().takes = Takes::Nothing;
    assert_eq!(world.ask(&order(Kind::Create, 1)), Answer::Unknown);
    world.account().takes = Takes::It;
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Ceiling));
    world.later(DAY + 1);
    assert_eq!(world.ask(&order(Kind::Create, 3)), accepted("42"));
}

#[test]
fn keeps_what_a_later_count_finds_of_a_lost_order() {
    let world = World::with(&limits(TEN_SERVERS));
    let create = order(Kind::Create, 1);
    world.account().takes = Takes::ItUnheard;
    assert_eq!(world.ask(&create), Answer::Unknown);
    world.account().takes = Takes::It;
    assert_eq!(world.ask(&order(Kind::Create, 2)), accepted("43"));
    assert_eq!(world.record(), ["sent", "unanswered", "accepted", "sent", "accepted"]);
    world.account().down = vec!["named"];
    assert_eq!(world.outcome(&create), accepted("42"));
}

#[test]
fn holds_every_later_order_once_the_provider_gave_another_server_than_was_asked_for() {
    let world = World::with(&limits(TEN_SERVERS));
    world.account().takes = Takes::Otherwise;
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    world.account().takes = Takes::It;
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Held));
    assert_eq!(world.sent().len(), 1);
    assert!(world.log().contains("not the one that was asked for"));
}

#[test]
fn holds_every_later_order_once_a_lost_order_turns_out_to_be_another_server() {
    let world = World::with(&limits(TEN_SERVERS));
    let create = order(Kind::Create, 1);
    world.account().takes = Takes::ItUnheard;
    assert_eq!(world.ask(&create), Answer::Unknown);
    world.account().servers[0].region = Some("SIN".to_owned());
    world.account().takes = Takes::It;
    assert_eq!(world.outcome(&create), accepted("42"));
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Held));
}

#[test]
fn holds_the_next_order_when_the_count_finds_another_server_than_was_asked_for() {
    let world = World::with(&limits(TEN_SERVERS));
    world.account().takes = Takes::ItUnheard;
    assert_eq!(world.ask(&order(Kind::Create, 1)), Answer::Unknown);
    world.account().servers[0].product = Some("V154".to_owned());
    world.account().takes = Takes::It;
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Held));
    assert_eq!(world.sent().len(), 1);
}

#[test]
fn holds_every_order_while_a_server_under_our_names_was_not_ordered_here() {
    let world = World::with(&limits(TEN_SERVERS));
    let stranger = server("9", &name(7));
    world.account().servers = vec![server("8", "somebody-elses"), stranger];
    assert_eq!(world.ask(&order(Kind::Create, 1)), turned_down(Refusal::Held));
    // it is held against the allocation it names too: nobody asked for it here
    assert_eq!(world.ask(&order(Kind::Create, 7)), turned_down(Refusal::Held));
    assert_eq!(world.record(), ["found"]);
    assert!(world.sent().is_empty());
    world.account().servers[1].ends_on = Some(day("2026-12-29"));
    assert_eq!(world.ask(&order(Kind::Create, 2)), accepted("42"));
}

#[test]
fn does_not_count_a_server_that_ended() {
    let world = World::new();
    let mut ended = server("9", &name(7));
    ended.ends_on = Some(day("2026-12-29"));
    world.account().servers = vec![ended];
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    assert_eq!(world.record(), ["sent", "accepted"]);
}

#[test]
fn counts_a_server_until_the_day_it_ends_has_passed() {
    let world = World::with(&limits(|file| file["ordersADay"] = 10.into()));
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    world.account().servers[0].ends_on = Some(day("2026-12-31"));
    world.later(DAY);
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Ceiling));
    world.later(DAY);
    assert_eq!(world.ask(&order(Kind::Create, 3)), accepted("43"));
}

/// A last day can be taken back in the provider's panel, and the server is then paid for month after month.
#[test]
fn holds_every_order_once_a_server_stands_past_the_last_day_it_had() {
    let world = World::with(&limits(TEN_SERVERS));
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    assert_eq!(world.ask(&order(Kind::Cancel, 1)), accepted("42"));
    world.account().servers[0].ends_on = None;
    world.later(40 * DAY);
    for _ in 0..2 {
        assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Held));
        world.later(DAY);
    }
    assert_eq!(
        world.record(),
        ["sent", "accepted", "sent", "accepted", "ends", "found"]
    );

    // ended again, it is let go on its new day
    world.account().servers[0].ends_on = Some(day("2027-02-28"));
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Held));
    world.later(20 * DAY);
    assert_eq!(world.ask(&order(Kind::Create, 2)), accepted("43"));
}

#[test]
fn counts_a_server_the_list_leaves_out() {
    let world = World::new();
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    world.account().unlisted = vec!["42".to_owned()];
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Ceiling));
}

/// What cannot be seen may stand all the same: a reader that was narrowed sees nothing of an account in full use.
#[test]
fn holds_every_order_while_the_provider_shows_no_trace_of_a_server_nobody_ended() {
    let world = World::with(&limits(|file| file["servers"] = 5.into()));
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    let hidden = std::mem::take(&mut world.account().servers);
    world.later(DAY + 1);
    // for another allocation, and for a new server in the place of the one that is not shown
    for held in [order(Kind::Create, 2), second(&order(Kind::Create, 1))] {
        assert_eq!(world.ask(&held), turned_down(Refusal::Held));
    }
    assert_eq!(world.sent().len(), 1);
    assert_eq!(world.record(), ["sent", "accepted"]);
    assert!(world.log().contains("a server nobody ended is not at the provider"));

    world.account().servers = hidden;
    assert_eq!(world.ask(&order(Kind::Create, 2)), accepted("43"));
}

#[test]
fn counts_a_server_that_was_ended_until_its_day_though_it_is_shown_no_more() {
    let world = World::with(&limits(|file| file["ordersADay"] = 10.into()));
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    world.account().servers[0].ends_on = Some(day("2026-12-31"));
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Ceiling));
    world.account().servers.clear();
    world.later(DAY);
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Ceiling));
    world.later(DAY);
    assert_eq!(world.ask(&order(Kind::Create, 2)), accepted("43"));
}

#[test]
fn sends_nothing_while_the_provider_cannot_be_read() {
    let world = World::new();
    world.account().down = vec!["servers"];
    assert_eq!(
        world.ask(&order(Kind::Create, 1)),
        turned_down(Refusal::ProviderUnreachable)
    );
    assert!(!world.has_receipt(&order(Kind::Create, 1)));

    world.account().down.clear();
    assert_eq!(world.ask(&order(Kind::Create, 2)), accepted("42"));
    world.account().unlisted = vec!["42".to_owned()];
    world.account().down = vec!["server"];
    assert_eq!(
        world.ask(&order(Kind::Create, 3)),
        turned_down(Refusal::ProviderUnreachable)
    );
    assert_eq!(world.sent().len(), 1);
}

#[test]
fn gives_the_attempt_back_when_it_cannot_sign_in_to_order() {
    let world = World::new();
    let create = order(Kind::Create, 1);
    world.account().down = vec!["sign_in"];
    assert_eq!(world.ask(&create), turned_down(Refusal::ProviderUnreachable));
    assert!(!world.has_receipt(&create) && world.record().is_empty());
    // a token that was opened would end the one an earlier order sent
    assert!(!world.books().calls.contains(&"open_host"));

    world.account().down.clear();
    assert_eq!(world.ask(&create), accepted("42"));
}

#[test]
fn sends_nothing_its_record_does_not_hold_and_asks_for_no_receipt_after_that() {
    let world = World::new();
    world.disk().room = Some(0);
    // the line may have reached the disk, so this attempt's number is never used again
    assert_eq!(world.ask(&order(Kind::Create, 1)), Answer::Refused);
    assert_eq!(world.settled(&order(Kind::Create, 1)), Some(Settled::Refused));
    assert!(world.sent().is_empty() && world.gate.is_stopped());
    world.disk().room = None;
    world.books().calls.clear();
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Unrecorded));
    assert!(world.books().calls.is_empty());
}

#[test]
fn says_an_order_was_taken_though_that_line_could_not_be_kept() {
    let mut world = World::new();
    world.disk().room = Some(1);
    assert_eq!(world.ask(&order(Kind::Create, 1)), accepted("42"));
    world.disk().room = None;
    world.start_again();
    // the order's own line is there, and the count finds its server
    assert_eq!(world.ask(&order(Kind::Create, 2)), turned_down(Refusal::Ceiling));
    assert_eq!(world.record(), ["sent", "accepted"]);
}

#[test]
fn sends_nothing_for_a_host_the_database_does_not_open() {
    let world = World::new();
    world.books().host = HostOpened::No(Refusal::Stale);
    assert_eq!(world.ask(&order(Kind::Create, 1)), turned_down(Refusal::Stale));
    world.books().down = vec!["open_host"];
    assert_eq!(world.ask(&order(Kind::Create, 2)), Answer::Unknown);
    assert!(world.sent().is_empty() && world.record().is_empty());
}

#[test]
fn says_what_the_database_says_of_a_command_that_may_not_leave() {
    let world = World::new();
    assert_eq!(world.send(&order(Kind::Create, 1)), turned_down(Refusal::Unreserved));
    world.reserve(&order(Kind::Create, 1));
    let whys = [
        Refusal::Stale,
        Refusal::Unwanted,
        Refusal::Held,
        Refusal::HasAddress,
        Refusal::Ceiling,
    ];
    for why in whys {
        world.books().dispatch = Some(Dispatch::No(why));
        assert_eq!(world.send(&order(Kind::Create, 1)), turned_down(why));
    }
    world.books().dispatch = Some(Dispatch::Repeat);
    assert_eq!(world.send(&order(Kind::Create, 1)), Answer::Unknown);
    world.books().down = vec!["dispatch"];
    assert_eq!(world.send(&order(Kind::Create, 1)), Answer::Unknown);
    assert!(world.sent().is_empty());
}

#[test]
fn never_orders_for_a_command_that_ends_or_wipes() {
    let world = World::new();
    let end = order(Kind::Cancel, 1);
    world.reserve(&end);
    world.books().rows[0].receipt = Some((7, 0));
    world.books().dispatch = Some(Dispatch::Leave {
        receipt: 7,
        provider: "contabo".to_owned(),
        on: On::Terms(terms()),
    });
    assert_eq!(world.send(&end), turned_down(Refusal::Unwanted));
    assert!(world.sent().is_empty());
}

#[test]
fn leaves_an_order_unknown_until_the_database_kept_its_answer() {
    let world = World::new();
    let create = order(Kind::Create, 1);
    world.books().down = vec!["settle"];
    assert_eq!(world.ask(&create), Answer::Unknown);
    world.books().down.clear();
    assert_eq!(world.outcome(&create), accepted("42"));
    assert_eq!(world.settled(&create), taken("42"));
    assert_eq!(world.sent().len(), 1);
}

#[test]
fn says_the_provider_refused_and_keeps_its_words_without_the_token() {
    let world = World::new();
    let create = order(Kind::Create, 1);
    world.account().takes = Takes::Not;
    assert_eq!(world.ask(&create), Answer::Refused);
    assert_eq!(world.outcome(&create), Answer::Refused);
    let kept = String::from_utf8(world.disk().bytes.clone()).unwrap();
    for told in [world.log(), kept] {
        assert!(told.contains("refused [hidden]") && !told.contains(TOKEN), "{told}");
    }
    // a refused order takes no room
    world.account().takes = Takes::It;
    world.later(HOUR);
    assert_eq!(world.ask(&order(Kind::Create, 2)), accepted("42"));
}
