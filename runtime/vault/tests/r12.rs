//! R12, one function of each placement side by side: what left the machine in each, a replay, a spent quota, and the
//! company's door unreachable while the local function goes on.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod support;

use serde_json::{json, Value};
use support::{answer_of, shut_door, StandIn, Vault};

/// Cues of ten seconds, each with a word of its own: `word0` at 0, `word1` at 10, and so on.
fn captions(cues: usize) -> String {
    (0..cues)
        .map(|n| {
            let (from, to) = (n * 10, n * 10 + 9);
            format!(
                "{}\n00:{:02}:{:02},000 --> 00:{:02}:{:02},000\nword{n}\n",
                n + 1,
                from / 60,
                from % 60,
                to / 60,
                to % 60
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn moments_door() -> StandIn {
    StandIn::start(Box::new(|seen| {
        let first = seen.body["input"]["lines"][0]["n"].as_u64().unwrap();
        let (status, body) = answer_of("ok");
        let mut body: Value = serde_json::from_str(&body).unwrap();
        body["output"]["moments"][0]["first"] = first.into();
        body["output"]["moments"][0]["last"] = (first + 1).into();
        Some((status, body.to_string()))
    }))
}

#[test]
fn local_leaves_nothing_and_charges_nothing() {
    let door = StandIn::always("ok");
    let vault = Vault::at(Some(&door.endpoint));
    let (status, body) = vault.call(
        "caller-id-01",
        "vault://captions/lines",
        json!({ "captions": captions(3) }),
    );
    assert_eq!((status, body["charged"].as_u64()), (200, Some(0)));
    assert_eq!(body["output"]["lines"][1]["text"], "word1");
    assert_eq!(door.count(), 0);
}

#[test]
fn hybrid_sends_the_window_alone_and_times_the_moments_from_what_it_kept() {
    let door = moments_door();
    let vault = Vault::at(Some(&door.endpoint));
    let input = json!({ "captions": captions(30), "from": 100, "to": 160, "language": "en" });
    let (status, body) = vault.call("caller-id-01", "vault://media/moments", input);
    assert_eq!(status, 200, "{body}");
    let sent = door.seen.lock().unwrap()[0].body.clone();
    assert_eq!(
        (sent["fn"].as_str(), sent["requestId"].as_str()),
        (Some("vault://media/analyze"), Some("caller-id-01"))
    );
    let text = sent.to_string();
    for n in 0..30 {
        let inside = (10..16).contains(&n);
        assert_eq!(text.contains(&format!("\"word{n}\"")), inside, "word{n}");
    }
    for line in sent["input"]["lines"].as_array().unwrap() {
        assert!(line["from"].as_f64().unwrap() >= 100.0 && line["to"].as_f64().unwrap() <= 160.0);
    }
    assert_eq!(
        sent["input"].as_object().unwrap().keys().collect::<Vec<_>>(),
        ["language", "lines"]
    );
    let moment = &body["output"]["moments"][0];
    assert_eq!(
        (moment["first"].as_u64(), moment["from"].as_f64(), moment["to"].as_f64()),
        (Some(11), Some(100.0), Some(119.0))
    );
}

#[test]
fn a_line_crossing_the_edge_of_the_window_is_not_sent() {
    let door = moments_door();
    let vault = Vault::at(Some(&door.endpoint));
    let input = json!({ "captions": captions(30), "from": 105, "to": 141 });
    assert_eq!(vault.call("caller-id-01", "vault://media/moments", input).0, 200);
    let sent = door.seen.lock().unwrap()[0].body.to_string();
    assert!(!sent.contains("word10\"") && !sent.contains("word14\""), "{sent}");
    assert!(sent.contains("word11\"") && sent.contains("word13\""), "{sent}");
}

#[test]
fn a_window_with_too_many_lines_or_too_long_is_refused_and_nothing_is_sent() {
    let door = moments_door();
    let vault = Vault::at(Some(&door.endpoint));
    let lines: Vec<Value> = (1..=121)
        .map(|n| json!({ "n": n, "from": n - 1, "to": n, "text": "x" }))
        .collect();
    let (status, body) = vault.call(
        "caller-id-01",
        "vault://media/moments",
        json!({ "lines": lines, "from": 0, "to": 200 }),
    );
    assert_eq!((status, body["why"].as_str()), (422, Some("bad-input")));
    assert!(
        body["detail"]
            .as_str()
            .unwrap()
            .contains("121 lines and the limit is 120"),
        "{body}"
    );
    for window in [(0, 241), (10, 10), (20, 10)] {
        let input = json!({ "captions": captions(3), "from": window.0, "to": window.1 });
        assert_eq!(
            vault.call("caller-id-01", "vault://media/moments", input).0,
            422,
            "{window:?}"
        );
    }
    let none = json!({ "captions": captions(3), "from": 500, "to": 520 });
    assert_eq!(vault.call("caller-id-01", "vault://media/moments", none).0, 422);
    assert_eq!(door.count(), 0);
}

#[test]
fn a_long_line_is_shortened_for_the_model_alone() {
    let door = moments_door();
    let vault = Vault::at(Some(&door.endpoint));
    let long = "😀".repeat(500);
    let lines = json!([{ "n": 1, "from": 0, "to": 5, "text": long }, { "n": 2, "from": 5, "to": 9, "text": "end" }]);
    assert_eq!(
        vault
            .call(
                "caller-id-01",
                "vault://media/moments",
                json!({ "lines": lines, "from": 0, "to": 10 })
            )
            .0,
        200
    );
    let sent = door.seen.lock().unwrap()[0].body.clone();
    assert_eq!(sent["input"]["lines"][0]["text"].as_str().unwrap().chars().count(), 200);
}

#[test]
fn private_is_passed_on_as_it_is() {
    let door = StandIn::always("ok");
    let vault = Vault::at(Some(&door.endpoint));
    let input = json!({ "lines": [{ "n": 7, "from": 1.5, "to": 3, "text": "hello" }] });
    assert_eq!(
        vault.call("caller-id-01", "vault://media/analyze", input.clone()).0,
        200
    );
    assert_eq!(door.seen.lock().unwrap()[0].body["input"], input);
}

#[test]
fn a_replay_and_a_spent_quota_are_told_as_they_are() {
    let (status, ok) = answer_of("ok");
    let mut replayed: Value = serde_json::from_str(&ok).unwrap();
    replayed["replayed"] = true.into();
    let replayed = replayed.to_string();
    let mut turn = 0;
    let door = StandIn::start(Box::new(move |_| {
        turn += 1;
        match turn {
            1 => Some((status, ok.clone())),
            2 => Some((status, replayed.clone())),
            _ => Some(answer_of("quota")),
        }
    }));
    let vault = Vault::at(Some(&door.endpoint));
    assert_eq!(vault.analyze("caller-id-01").1["replayed"], false);
    assert_eq!(vault.analyze("caller-id-01").1["replayed"], true);
    let (status, body) = vault.analyze("caller-id-02");
    assert_eq!(
        (status, body["why"].as_str(), body["again"].as_str()),
        (402, Some("quota"), Some("same"))
    );
}

#[test]
fn with_the_door_unreachable_the_local_function_goes_on() {
    let endpoint = shut_door();
    let vault = Vault::at(Some(&endpoint));
    let (status, body) = vault.analyze("caller-id-01");
    assert_eq!((status, body["why"].as_str()), (503, Some("unavailable")));
    assert_eq!(
        vault
            .call(
                "caller-id-02",
                "vault://captions/lines",
                json!({ "captions": captions(2) })
            )
            .0,
        200
    );
}

#[test]
fn without_a_token_or_an_address_only_the_local_function_is_available() {
    let door = StandIn::always("ok");
    for vault in [Vault::with_token(Some(&door.endpoint), None), Vault::at(None)] {
        let (_, list) = vault.request("GET", "/v1/functions", Some(support::KEY), b"");
        let functions = list["functions"].as_array().unwrap();
        let shown: Vec<_> = functions
            .iter()
            .map(|f| (f["id"].as_str().unwrap(), f["available"].as_bool().unwrap()))
            .collect();
        assert_eq!(
            shown,
            [
                ("vault://captions/lines", true),
                ("vault://media/moments", false),
                ("vault://media/analyze", false)
            ]
        );
        assert_eq!(functions[1]["reason"], "not-connected");
        assert_eq!(vault.analyze("caller-id-01").1["why"], "not-connected");
        assert_eq!(
            vault
                .call(
                    "caller-id-02",
                    "vault://captions/lines",
                    json!({ "captions": captions(2) })
                )
                .0,
            200
        );
    }
    assert_eq!(door.count(), 0);
}

#[test]
fn the_log_holds_no_input_answer_token_key_or_id() {
    let door = StandIn::always("ok");
    let vault = Vault::at(Some(&door.endpoint));
    vault.analyze("caller-id-secretive");
    vault.call(
        "caller-id-02",
        "vault://captions/lines",
        json!({ "captions": captions(2) }),
    );
    vault.call("caller-id-03", "vault://nope/sentinel", json!({ "x": "sentinel" }));
    let log = vault.log.text();
    for hidden in [
        support::TOKEN,
        support::KEY,
        "secretive",
        "word1",
        "a first line",
        "a whole thought",
        "sentinel",
    ] {
        assert!(!log.contains(hidden), "{hidden} in {log}");
    }
    assert_eq!(log.lines().count(), 3);
    assert!(
        log.contains(r#""fn":"vault://media/analyze","version":1,"outcome":"ok""#),
        "{log}"
    );
}
