//! The wire with Rust Ops, held to the fixtures its own tests send and read (`runtime/ops/tests/contract/hosting`).

#![allow(clippy::unwrap_used, clippy::expect_used)]

use serde_json::{json, Value};
use uwu_protocol::{NotSigned, PublicKey, HOSTING};
use uwu_provider::wire::{parse, Answer, Command, Kind, Order, Refusal, Seen, Status};
use uwu_provider::Day;

/// What Rust Ops sends and what it reads back, from its own tests.
const REQUESTS: &str = include_str!("../../ops/tests/contract/hosting/requests.json");
const ANSWERS: &str = include_str!("../../ops/tests/contract/hosting/answers.json");
/// RFC 8032's first test key, which signed the fixtures.
const SIGNER: &str = "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo";

/// The requests among them.
fn requests() -> Value {
    serde_json::from_str(REQUESTS).unwrap()
}

/// One word of a case.
fn text<'a>(case: &'a Value, field: &str) -> &'a str {
    case[field].as_str().unwrap()
}

/// A command said again in the fixtures' words.
fn said(command: &Command) -> Value {
    let order = |order: &Order| {
        let kind = order.kind.word();
        (
            kind,
            order.allocation.as_str().to_owned(),
            order.generation,
            order.attempt,
        )
    };
    match command {
        Command::Lookup(allocation) => json!({"v": 1, "command": "lookup", "allocation": allocation.as_str()}),
        Command::Send(sent) => {
            let (kind, allocation, generation, attempt) = order(sent);
            json!({"v": 1, "command": kind, "allocation": allocation, "generation": generation, "attempt": attempt})
        }
        Command::Outcome(sent) => {
            let (kind, allocation, generation, attempt) = order(sent);
            json!({"v": 1, "command": "outcome", "kind": kind, "allocation": allocation, "generation": generation, "attempt": attempt})
        }
    }
}

#[test]
fn takes_every_command_rust_ops_sends() {
    let requests = requests();
    let key = PublicKey::from_base64url(SIGNER).unwrap();
    let now = requests["now"].as_u64().unwrap();
    let valid = requests["valid"].as_array().unwrap();
    assert_eq!(valid.len(), 7);
    for case in valid {
        let body = text(case, "body").as_bytes();
        let header = |name: &str| match name {
            _ if name == HOSTING.timestamp_header => case["timestamp"].as_str(),
            _ if name == HOSTING.signature_header => case["signature"].as_str(),
            _ => None,
        };
        assert_eq!(key.check(&HOSTING, header, body, now), Ok(()), "{}", case["name"]);
        assert_eq!(said(&parse(body).unwrap()), case["command"], "{}", case["name"]);
    }
}

#[test]
fn refuses_every_body_that_is_not_a_command_of_version_1() {
    let requests = requests();
    let refused: Vec<&Value> = requests["refused"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|case| text(case, "why") == "command")
        .collect();
    assert_eq!(refused.len(), 21);
    for case in refused {
        assert_eq!(parse(text(case, "body").as_bytes()), None, "{}", case["name"]);
    }
}

#[test]
fn refuses_every_signature_the_fixtures_refuse() {
    let requests = requests();
    let key = PublicKey::from_base64url(SIGNER).unwrap();
    let now = requests["now"].as_u64().unwrap();
    for case in requests["refused"].as_array().unwrap() {
        let expected = match text(case, "why") {
            "command" => continue,
            "signature" => NotSigned::Signature,
            "moment" => NotSigned::Moment,
            _ => NotSigned::Unsigned,
        };
        let header = |name: &str| match name {
            _ if name == HOSTING.timestamp_header => case["timestamp"].as_str(),
            _ if name == HOSTING.signature_header => case["signature"].as_str(),
            _ => None,
        };
        let said = key.check(&HOSTING, header, text(case, "body").as_bytes(), now);
        assert_eq!(said, Err(expected), "{}", case["name"]);
    }
}

#[test]
fn writes_the_answers_rust_ops_reads() {
    let answers: Value = serde_json::from_str(ANSWERS).unwrap();
    let written = |name: &str, group: &str| {
        let valid = answers[group]["valid"].as_array().unwrap();
        let case = valid
            .iter()
            .find(|case| case["name"] == name)
            .unwrap_or_else(|| panic!("no answer named {name}"));
        text(case, "body").to_owned()
    };
    assert_eq!(Answer::Accepted("9002".to_owned()).body(), written("accepted", "order"));
    assert_eq!(Answer::Refused.body(), written("refused", "order"));
    assert_eq!(
        Answer::TurnedDown(Refusal::Ceiling).body(),
        written("turned-down", "order")
    );
    assert_eq!(
        Answer::TurnedDown(Refusal::NeverSent).body(),
        written("turned-down-never-sent", "order")
    );
    assert_eq!(Answer::Unknown.body(), written("unknown", "order"));

    let server = |status, ends_on: Option<&str>| Seen::Server {
        reference: "9002".to_owned(),
        status,
        ends_on: ends_on.map(|day| Day::parse(day).unwrap()),
    };
    let mut bodies: Vec<String> = [Seen::Nothing, Seen::Gone, Seen::Several]
        .iter()
        .map(Seen::body)
        .collect();
    for status in [
        Status::Provisioning,
        Status::Running,
        Status::Stopped,
        Status::NeedsAction,
        Status::Failed,
        Status::Unknown,
    ] {
        bodies.push(server(status, None).body());
        bodies.push(server(status, Some("2026-12-31")).body());
    }
    // each of the fixtures' lookups is one of these, so a word renamed on either side is found here
    for case in answers["lookup"]["valid"].as_array().unwrap() {
        let expected: Value = serde_json::from_str(text(case, "body")).unwrap();
        let same = bodies
            .iter()
            .map(|body| serde_json::from_str::<Value>(body).unwrap())
            .any(|mut body| {
                // the day and the reference are the fixture's own
                for field in ["endsOn", "reference"] {
                    if expected[field].is_string() && body[field].is_string() {
                        body[field] = expected[field].clone();
                    }
                }
                body == expected
            });
        assert!(same, "{} is no answer of the gateway's: {expected}", case["name"]);
    }
}

#[test]
fn says_every_refusal_in_words_joined_by_hyphens() {
    for refusal in Refusal::ALL {
        let word = refusal.word();
        assert!(
            !word.is_empty() && word.bytes().all(|byte| byte.is_ascii_lowercase() || byte == b'-'),
            "{word}"
        );
    }
    assert_eq!(Kind::Reinstall.word(), "reinstall");
}
