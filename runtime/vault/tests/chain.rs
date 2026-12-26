//! Against a stand-in door that plays every line of `door.json`: how many requests came, under which ids, and what the
//! caller was told.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod support;

use std::collections::HashMap;

use serde_json::Value;
use support::{answer_of, door_json, excerpt, StandIn, Vault, TOKEN};

/// (the door's answer, requests that came, ids among them, the waits, what the caller is told, again)
type Line = (&'static str, usize, usize, &'static [u64], &'static str, &'static str);

const LINES: [Line; 19] = [
    ("malformed", 1, 1, &[], "malformed", "no"),
    ("not-a-consumer", 1, 1, &[], "not-connected", "same"),
    ("quota", 1, 1, &[], "quota", "same"),
    ("no-right", 1, 1, &[], "no-right", "same"),
    ("revoked", 1, 1, &[], "revoked", "same"),
    ("expired", 1, 1, &[], "expired", "same"),
    ("disabled", 1, 1, &[], "disabled", "same"),
    ("unknown-function", 1, 1, &[], "unknown-function", "no"),
    ("conflict", 1, 1, &[], "conflict", "new"),
    ("in-progress", 7, 1, &[5, 10, 20, 30, 30, 30], "in-progress", "same"),
    ("unresolved", 1, 1, &[], "unresolved", "same"),
    ("forgotten", 1, 1, &[], "forgotten", "no"),
    ("length", 1, 1, &[], "length", "same"),
    ("too-large", 1, 1, &[], "too-large", "no"),
    ("bad-input", 1, 1, &[], "bad-input", "no"),
    ("too-many", 1, 1, &[], "too-many", "same"),
    ("failed", 3, 3, &[1, 4], "failed", "new"),
    ("bad-output", 2, 2, &[1], "bad-output", "new"),
    ("unavailable", 3, 1, &[2, 6], "unavailable", "same"),
];

fn distinct(ids: &[String]) -> usize {
    ids.iter().collect::<std::collections::HashSet<_>>().len()
}

#[test]
fn every_line_of_the_door_is_followed() {
    assert_eq!(door_json()["answers"].as_array().unwrap().len(), LINES.len() + 1);
    for (name, requests, ids, waits, why, again) in LINES {
        let door = StandIn::always(name);
        let vault = Vault::at(Some(&door.endpoint));
        let (_, body) = vault.analyze("caller-id-01");
        assert_eq!(door.count(), requests, "{name}: requests");
        assert_eq!(distinct(&door.ids()), ids, "{name}: ids");
        assert_eq!(door.ids()[0], "caller-id-01", "{name}");
        assert_eq!(*vault.clock.slept.lock().unwrap(), waits, "{name}: waits");
        assert_eq!(
            (body["ok"].as_bool(), body["why"].as_str()),
            (Some(false), Some(why)),
            "{name}"
        );
        assert_eq!(body["again"], again, "{name}");
    }
}

#[test]
fn an_answer_is_told_as_it_came_with_the_consumers_token_on_the_request() {
    let door = StandIn::always("ok");
    let vault = Vault::at(Some(&door.endpoint));
    let (status, body) = vault.analyze("caller-id-01");
    assert_eq!(
        (status, body["charged"].as_u64(), body["replayed"].as_bool()),
        (200, Some(1), Some(false))
    );
    assert_eq!(body["output"]["moments"][0]["first"], 1);
    let seen = door.seen.lock().unwrap();
    assert_eq!(seen[0].authorization, format!("Bearer {TOKEN}"));
    assert_eq!(seen[0].body["input"], excerpt());
    assert_eq!(
        (seen[0].body["fn"].as_str(), seen[0].body["version"].as_u64()),
        (Some("vault://media/analyze"), Some(1))
    );
}

#[test]
fn a_failed_try_is_followed_by_one_under_an_id_made_from_the_callers() {
    let mut turn = 0;
    let door = StandIn::start(Box::new(move |_| {
        turn += 1;
        Some(answer_of(if turn == 1 { "failed" } else { "ok" }))
    }));
    let vault = Vault::at(Some(&door.endpoint));
    assert_eq!(vault.analyze("caller-id-01").0, 200);
    let ids = door.ids();
    assert_eq!(ids.len(), 2);
    assert_ne!(ids[1], ids[0]);
    assert!(
        ids[1].len() == 43
            && ids[1]
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    );
}

/// A door that records by id as the company's does: the first id is recorded as failed, the next settles and is
/// charged once, and a repeat of an id reads what was recorded. `lost` requests after the first get no answer.
fn ledger(charges: std::sync::Arc<std::sync::Mutex<u64>>, lost: std::ops::Range<usize>) -> StandIn {
    let mut kept: HashMap<String, bool> = HashMap::new();
    let mut requests = 0;
    StandIn::start(Box::new(move |seen| {
        requests += 1;
        let id = seen.id().to_owned();
        let recorded = kept.get(&id).copied();
        let failed = recorded.unwrap_or(kept.is_empty());
        if recorded.is_none() {
            kept.insert(id, failed);
            *charges.lock().unwrap() += u64::from(!failed);
        }
        if lost.contains(&requests) {
            return None;
        }
        if failed {
            return Some(answer_of("failed"));
        }
        let (status, body) = answer_of("ok");
        let mut body: Value = serde_json::from_str(&body).unwrap();
        body["replayed"] = Value::Bool(recorded.is_some());
        Some((status, body.to_string()))
    }))
}

#[test]
fn a_restart_in_the_middle_of_a_chain_walks_the_same_ids_and_pays_once() {
    let charges = std::sync::Arc::default();
    // the second id reaches the door, settles, and its answer and its two repeats are lost
    let door = ledger(std::sync::Arc::clone(&charges), 2..5);
    let before = Vault::at(Some(&door.endpoint));
    assert_eq!(before.analyze("caller-id-01").1["why"], "unavailable");
    let after_restart = Vault::at(Some(&door.endpoint));
    let (status, body) = after_restart.analyze("caller-id-01");
    assert_eq!((status, body["replayed"].as_bool()), (200, Some(true)));
    let ids = door.ids();
    assert_eq!(ids.len(), 6);
    assert_eq!((&ids[0], &ids[1]), (&ids[4], &ids[5]));
    assert_eq!(*charges.lock().unwrap(), 1);
}

#[test]
fn an_answer_lost_after_it_was_recorded_is_read_back_and_charged_once() {
    let charges = std::sync::Arc::default();
    let mut lost = false;
    let mut inner: HashMap<String, bool> = HashMap::new();
    let counted: std::sync::Arc<std::sync::Mutex<u64>> = std::sync::Arc::clone(&charges);
    let door = StandIn::start(Box::new(move |seen| {
        let fresh = inner.insert(seen.id().to_owned(), true).is_none();
        if fresh {
            *counted.lock().unwrap() += 1;
        }
        if !lost {
            lost = true;
            return None;
        }
        Some(answer_of("ok"))
    }));
    let vault = Vault::at(Some(&door.endpoint));
    assert_eq!(vault.analyze("caller-id-01").0, 200);
    assert_eq!(door.ids(), ["caller-id-01", "caller-id-01"]);
    assert_eq!(*charges.lock().unwrap(), 1);
}

#[test]
fn a_door_that_is_shut_or_says_nonsense_is_one_that_could_not_be_reached() {
    for (status, body) in [
        (404, ""),
        (302, ""),
        (500, "<html>"),
        (200, r#"{"ok":true}"#),
        (403, r#"{"ok":false,"why":"new-word"}"#),
    ] {
        let door = StandIn::start(Box::new(move |_| Some((status, body.to_owned()))));
        let vault = Vault::at(Some(&door.endpoint));
        let (_, answer) = vault.analyze("caller-id-01");
        assert_eq!(answer["why"], "unavailable", "{status} {body}");
    }
}

#[test]
fn after_a_refused_token_nothing_is_sent_until_the_file_changes_or_ten_minutes_pass() {
    let door = StandIn::always("not-a-consumer");
    let vault = Vault::at(Some(&door.endpoint));
    for id in ["caller-id-01", "caller-id-02"] {
        assert_eq!(vault.analyze(id).1["why"], "not-connected");
    }
    assert_eq!(door.count(), 1);
    vault.clock.pass(10 * 60);
    vault.analyze("caller-id-03");
    assert_eq!(door.count(), 2);
    let other = TOKEN.replace('A', "B");
    vault.dir.file("token", &other, 0o600);
    vault.analyze("caller-id-04");
    assert_eq!(door.count(), 3);
}

#[test]
fn after_three_calls_that_reached_nobody_it_answers_at_once_for_half_a_minute_then_lets_one_through() {
    let door = StandIn::always("unavailable");
    let vault = Vault::at(Some(&door.endpoint));
    for id in ["caller-id-01", "caller-id-02", "caller-id-03"] {
        vault.analyze(id);
    }
    assert_eq!(door.count(), 9);
    assert_eq!(vault.analyze("caller-id-04").1["why"], "unavailable");
    assert_eq!(door.count(), 9);
    vault.clock.pass(31);
    vault.analyze("caller-id-05");
    assert_eq!(door.count(), 12);
    vault.analyze("caller-id-06");
    assert_eq!(door.count(), 12);
}

#[test]
fn an_answer_from_the_door_ends_the_count_of_unreachable_calls() {
    let mut calls = 0;
    let door = StandIn::start(Box::new(move |_| {
        calls += 1;
        Some(answer_of(if calls == 7 { "quota" } else { "unavailable" }))
    }));
    let vault = Vault::at(Some(&door.endpoint));
    for n in 0..5 {
        vault.analyze(&format!("caller-id-{n:02}"));
    }
    // two calls unreachable, one refused for quota, two more unreachable: never three in a row
    assert_eq!(door.count(), 6 + 1 + 6);
}

#[test]
fn an_answer_larger_than_the_bound_is_not_read() {
    let large = format!(
        r#"{{"ok":true,"output":{{"moments":[],"pad":"{}"}},"charged":1,"replayed":false}}"#,
        "x".repeat(65 * 1024)
    );
    let door = StandIn::start(Box::new(move |_| Some((200, large.clone()))));
    let vault = Vault::at(Some(&door.endpoint));
    let (_, body) = vault.analyze("caller-id-01");
    assert_eq!(body["why"], "unavailable");
}
