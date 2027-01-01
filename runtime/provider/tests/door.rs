//! What the gateway's door lets in, on the requests both sides of the wire are held to (`contract/hosting`).

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod world;

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use serde_json::Value;
use uwu_listener::Request;
use uwu_protocol::PublicKey;
use uwu_provider::door::Door;
use uwu_provider::log::Log;
use world::{Database, Paper, Provided, World};

/// The public half of the key that signed the shared requests.
const SIGNER: &str = "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo";
/// The door's one address.
const PATH: &str = "/api/ops/hosting";

/// The requests Rust Ops' own tests are held to as well.
fn requests() -> Value {
    serde_json::from_str(include_str!("../../ops/tests/contract/hosting/requests.json")).unwrap()
}

/// One of them as it reaches the listener.
fn request(case: &Value) -> Request {
    let headers = [
        ("x-uwu-ops-timestamp", "timestamp"),
        ("x-uwu-ops-signature", "signature"),
    ];
    Request {
        method: "POST".to_owned(),
        path: PATH.to_owned(),
        headers: headers
            .iter()
            .filter_map(|(header, field)| Some(((*header).to_owned(), case[field].as_str()?.to_owned())))
            .collect(),
        body: case["body"].as_str().unwrap().as_bytes().to_vec(),
    }
}

/// A door with its clock and its log in the test's hand.
struct Opened {
    door: Door<Database, Provided>,
    now: Arc<AtomicU64>,
    log: Paper,
}

impl Opened {
    /// The door of `world` at the moment `now`.
    fn at(now: u64, world: World) -> Self {
        let clock = Arc::new(AtomicU64::new(now));
        let reads = Arc::clone(&clock);
        let log = Paper::default();
        let door = Door::new(
            world.gate,
            PublicKey::from_base64url(SIGNER).unwrap(),
            Arc::new(Log::new(log.clone())),
            Box::new(move || reads.load(Ordering::SeqCst)),
        );
        Opened { door, now: clock, log }
    }
}

/// A door at the moment the shared requests were signed.
fn opened(requests: &Value) -> Opened {
    Opened::at(requests["now"].as_u64().unwrap(), World::new())
}

/// The one request a test may repeat without ordering anything.
fn signed_lookup(requests: &Value) -> &Value {
    let valid = requests["valid"].as_array().unwrap();
    valid.iter().find(|case| case["name"] == "lookup").unwrap()
}

#[test]
fn takes_every_command_rust_ops_signs() {
    let requests = requests();
    let opened = opened(&requests);
    for case in requests["valid"].as_array().unwrap() {
        let answer = opened.door.answer(&request(case));
        assert_eq!(answer.status, 200, "{}: {}", case["name"], answer.body);
        assert_eq!(serde_json::from_str::<Value>(&answer.body).unwrap()["v"], 1);
    }
}

#[test]
fn turns_away_what_is_not_signed_or_is_no_command_and_says_which() {
    let requests = requests();
    let opened = opened(&requests);
    for case in requests["refused"].as_array().unwrap() {
        let why = case["why"].as_str().unwrap();
        let answer = opened.door.answer(&request(case));
        assert_eq!(
            answer.status,
            if why == "command" { 400 } else { 401 },
            "{}",
            case["name"]
        );
        assert_eq!(answer.body, format!("{{\"turned\":\"{why}\"}}"), "{}", case["name"]);
        assert!(opened.log.text().ends_with(&format!("\"why\":\"{why}\"}}\n")));
    }
}

#[test]
fn has_one_address_and_one_method() {
    let requests = requests();
    let opened = opened(&requests);
    let mut elsewhere = request(signed_lookup(&requests));
    elsewhere.path = "/healthz".to_owned();
    assert_eq!(opened.door.answer(&elsewhere).status, 404);
    let mut read = request(signed_lookup(&requests));
    read.method = "GET".to_owned();
    assert_eq!(opened.door.answer(&read).status, 405);
}

#[test]
fn takes_as_many_commands_a_minute_as_rust_ops_was_told_and_counts_the_signed_alone() {
    let limits: Value = serde_json::from_str(include_str!("../../ops/tests/contract/hosting/limits.json")).unwrap();
    let requests = requests();
    let lookup = signed_lookup(&requests);
    let signed_at: u64 = lookup["timestamp"].as_str().unwrap().parse().unwrap();
    let opened = Opened::at(signed_at - 50_000, World::new());
    let mut unsigned = request(lookup);
    unsigned.headers.clear();
    for _ in 0..500 {
        assert_eq!(opened.door.answer(&unsigned).status, 401);
    }
    for nth in 0..limits["requestsPerMinute"].as_u64().unwrap() {
        assert_eq!(opened.door.answer(&request(lookup)).status, 200, "command {nth}");
    }
    assert_eq!(opened.door.answer(&request(lookup)).status, 429);
    opened.now.store(signed_at + 9_999, Ordering::SeqCst);
    assert_eq!(opened.door.answer(&request(lookup)).status, 429);
    opened.now.store(signed_at + 10_000, Ordering::SeqCst);
    assert_eq!(opened.door.answer(&request(lookup)).status, 200);
}

#[test]
fn a_look_that_could_not_be_finished_is_no_answer_and_no_refusal() {
    let requests = requests();
    let world = World::new();
    world.account().down.push("named");
    let opened = Opened::at(requests["now"].as_u64().unwrap(), world);
    let answer = opened.door.answer(&request(signed_lookup(&requests)));
    assert_eq!((answer.status, answer.body.as_str()), (503, "{\"turned\":\"unread\"}"));
}
