//! What the program's log says, and what it never does.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod world;

use uwu_provider::journal::HostToken;
use uwu_provider::log::hidden;
use uwu_provider::servers::Trouble;
use uwu_provider::wire::Kind;
use world::{allocation, order, World, TOKEN};

#[test]
fn hides_what_could_be_a_key_and_keeps_the_words_around_it() {
    let cases = [
        (TOKEN, "[hidden]"),
        (
            "Authorization: Bearer eyJhbGciOiJSUzI1NiIsInR5cCI.x",
            "Authorization: Bearer [hidden]",
        ),
        ("token=deadbeefdeadbeef,", "token=[hidden],"),
        (
            "uwu-prod-6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13 at api.the-provider.example.com",
            "uwu-prod-6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13 at api.the-provider.example.com",
        ),
        (
            "productId V153 is not available in EU",
            "productId V153 is not available in EU",
        ),
        ("deadbeefdeadbee", "deadbeefdeadbee"),
        ("", ""),
        ("السيرفر غير متاح", "السيرفر غير متاح"),
    ];
    for (words, shown) in cases {
        assert_eq!(hidden(words), shown, "{words:?}");
    }
}

/// A made-up key whose parts are each too short to be one. It is joined here, and never written out whole: a scanner of
/// this repository cannot tell it from a real one.
fn in_short_parts(sign: &str) -> String {
    ["Ab1", "Cd2", "Ef3", "Gh4", "Ij5", "Kl6", "Mn7"].join(sign)
}

#[test]
fn hides_a_key_made_of_short_parts_whatever_joins_them() {
    for sign in ["-", "_", "."] {
        assert_eq!(
            hidden(&format!("no to {}, ask again", in_short_parts(sign))),
            "no to [hidden], ask again"
        );
    }
}

#[test]
fn prints_the_providers_own_words_without_what_could_be_a_key() {
    for trouble in [Trouble::Refused, Trouble::Lost] {
        assert_eq!(trouble(format!("no to {TOKEN}")).words(), "no to [hidden]");
    }
}

#[test]
fn writes_one_line_for_a_command_with_what_became_of_it() {
    let world = World::new();
    let _ = world.ask(&order(Kind::Create, 1));
    let log = world.log();
    let lines: Vec<serde_json::Value> = log.lines().map(|line| serde_json::from_str(line).unwrap()).collect();
    assert_eq!(lines.len(), 1, "{log}");
    assert_eq!(lines[0]["event"], "command");
    assert_eq!(lines[0]["command"], "create");
    assert_eq!(lines[0]["allocation"], allocation(1).as_str());
    assert_eq!(lines[0]["answer"], "accepted");
    assert!(!log.contains(TOKEN));
}

#[test]
fn shows_no_token_where_one_is_printed() {
    let token = HostToken::parse(TOKEN).unwrap();
    assert!(!format!("{token:?}").contains(TOKEN));
}
