//! What the program's log says, and what it never does.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod world;

use uwu_provider::journal::HostToken;
use uwu_provider::log::hidden;
use uwu_provider::wire::Kind;
use world::{allocation, order, World, TOKEN};

#[test]
fn hides_what_could_be_a_key_and_keeps_the_words_around_it() {
    let cases = [
        (TOKEN, "[hidden]"),
        (
            "Authorization: Bearer eyJhbGciOiJSUzI1NiIsInR5cCI.x",
            "Authorization: Bearer [hidden].x",
        ),
        ("token=deadbeefdeadbeef,", "token=[hidden],"),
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
