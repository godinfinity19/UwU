//! The inner door is held to `tests/contract/functions.json`, as the company's door is held to `door.json`.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod support;

use serde_json::{json, Value};
use support::{StandIn, Vault, KEY};
use uwu_vault::answer::{Answer, Why};
use uwu_vault::functions::check_excerpt;

const CONTRACT: &str = include_str!("contract/functions.json");

fn contract() -> Value {
    serde_json::from_str(CONTRACT).unwrap()
}

fn why_of(word: &str) -> Why {
    match word {
        "not-connected" => Why::NotConnected,
        "busy" => Why::Busy,
        "unauthorized" => Why::Unauthorized,
        word => Why::from_door(word).expect(word),
    }
}

#[test]
fn every_answer_has_its_status_and_body() {
    let contract = contract();
    let answers = contract["answers"].as_array().unwrap();
    assert_eq!(answers.len(), 23);
    for answer in answers.iter().filter(|a| a["name"] != "ok") {
        let said = Answer::no(why_of(answer["name"].as_str().unwrap()));
        assert_eq!(
            u64::from(said.status()),
            answer["status"].as_u64().unwrap(),
            "{}",
            answer["name"]
        );
        assert_eq!(said.body(), answer["body"], "{}", answer["name"]);
    }
}

#[test]
fn the_health_check_and_the_list_are_as_written() {
    let contract = contract();
    let vault = Vault::with_token(None, None);
    assert_eq!(
        vault.request("GET", "/healthz", None, b""),
        (200, contract["healthz"]["body"].clone())
    );
    assert_eq!(
        vault.request("GET", "/v1/functions", Some(KEY), b""),
        (200, contract["functionsDoor"]["body"].clone())
    );
}

#[test]
fn the_written_call_is_answered_and_an_answer_of_the_company_is_as_written() {
    let contract = contract();
    let vault = Vault::at(None);
    let call = contract["callsDoor"]["call"].to_string();
    assert_eq!(vault.request("POST", "/v1/calls", Some(KEY), call.as_bytes()).0, 200);
    let door = StandIn::always("ok");
    let vault = Vault::at(Some(&door.endpoint));
    let input = json!({ "lines": [{ "n": 1, "from": 0, "to": 2, "text": "a" }, { "n": 2, "from": 2, "to": 4, "text": "b" }], "from": 0, "to": 4 });
    let (status, body) = vault.call("request-0001", "vault://media/moments", input);
    let ok = &contract["answers"][0];
    assert_eq!(u64::from(status), ok["status"].as_u64().unwrap());
    assert_eq!(
        body.to_string(),
        ok["body"]
            .to_string()
            .replace("\"from\":0,", "\"from\":0.0,")
            .replace("\"to\":4", "\"to\":4.0")
    );
}

#[test]
fn a_call_that_is_not_the_four_members_is_refused_without_a_word_of_it() {
    let vault = Vault::at(None);
    let good = contract()["callsDoor"]["call"].clone();
    let without = |name: &str| {
        let mut body = good.clone();
        body.as_object_mut().unwrap().remove(name);
        body.to_string()
    };
    let with = |name: &str, value: Value| {
        let mut body = good.clone();
        body[name] = value;
        body.to_string()
    };
    let bodies = [
        without("requestId"),
        without("fn"),
        without("version"),
        without("input"),
        with("extra", 1.into()),
        with("requestId", "short".into()),
        with("requestId", "x".repeat(65).into()),
        with("requestId", "not a good id".into()),
        with("version", 0.into()),
        with("version", "1".into()),
        with("fn", "".into()),
        "[]".to_owned(),
        "{".to_owned(),
    ];
    for body in bodies {
        let (status, said) = vault.request("POST", "/v1/calls", Some(KEY), body.as_bytes());
        assert_eq!((status, said["why"].as_str()), (400, Some("malformed")), "{body}");
    }
    for unknown in [
        with("version", 2.into()),
        with("fn", "vault://media/publish".into()),
        with("fn", "https://evil.example".into()),
    ] {
        let (status, said) = vault.request("POST", "/v1/calls", Some(KEY), unknown.as_bytes());
        assert_eq!(
            (status, said["why"].as_str()),
            (404, Some("unknown-function")),
            "{unknown}"
        );
    }
}

#[test]
fn what_the_excerpt_check_takes_and_refuses_is_written_in_the_contract() {
    let contract = contract();
    for input in contract["excerpts"]["taken"].as_array().unwrap() {
        assert_eq!(check_excerpt(input), Ok(()), "{input}");
    }
    for input in contract["excerpts"]["refused"].as_array().unwrap() {
        assert!(check_excerpt(input).is_err(), "{input}");
    }
}
