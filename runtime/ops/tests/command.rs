//! The hosting command's provider (ADR-190) against a door on this machine: the same fixtures the Worker's door reads
//! (`tests/contract/hosting`), sent and read byte for byte, and how every way a request can end becomes an answer.
#![cfg(feature = "command")]

mod door;

use std::cell::Cell;
use std::rc::Rc;
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use door::{closed_origin, door, unopened, Reply, Seen};
use serde_json::Value;
use uwu_ops::{
    AllocationId, Answer, At, BadEndpoint, CommandKind, CommandProvider, Endpoint, Generation, Intent, Lookup,
    OnController, Provider, ProviderRef, RequestKey, ServerStatus, Skew, Unreachable,
};

/// A command's limits as ADR-190 sets them: five seconds to connect, a minute for the whole command.
const CONNECT_LIMIT: Duration = Duration::from_secs(5);
const WHOLE_LIMIT: Duration = Duration::from_secs(60);
/// How early a limit may fire, and how late on a busy machine.
const EARLY: Duration = Duration::from_millis(500);
const LATE: Duration = Duration::from_secs(5);

const REQUESTS: &str = include_str!("contract/hosting/requests.json");
const ANSWERS: &str = include_str!("contract/hosting/answers.json");
const KEY: &str = include_str!("contract/hosting/rfc8032-test-1.json");

fn json(text: &str) -> Value {
    serde_json::from_str(text).unwrap_or_else(|error| panic!("a fixture that is not JSON: {error}"))
}

fn text(value: &Value, field: &str) -> String {
    value[field]
        .as_str()
        .unwrap_or_else(|| panic!("{field} is not text in {value}"))
        .to_owned()
}

fn number(value: &Value, field: &str) -> u64 {
    value[field]
        .as_u64()
        .unwrap_or_else(|| panic!("{field} is not a number in {value}"))
}

/// The valid request the fixtures name `name`.
fn request(name: &str) -> Value {
    json(REQUESTS)["valid"]
        .as_array()
        .and_then(|cases| cases.iter().find(|case| case["name"] == name).cloned())
        .unwrap_or_else(|| panic!("no valid request named {name}"))
}

/// RFC 8032's first test key, the one every fixture is signed with.
fn key() -> RequestKey {
    let hex = text(&json(KEY), "seedHex");
    let mut seed = [0u8; 32];
    for (at, byte) in seed.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex[at * 2..at * 2 + 2], 16).unwrap_or_else(|error| panic!("seed: {error}"));
    }
    RequestKey::from_seed(seed)
}

/// A provider for the door at `origin` whose clock reads the moment the fixture `case` was signed at.
fn provider_at(origin: &str, case: &Value) -> CommandProvider {
    let moment: u64 = text(case, "timestamp")
        .parse()
        .unwrap_or_else(|error| panic!("timestamp: {error}"));
    let endpoint = Endpoint::parse(origin).unwrap_or_else(|error| panic!("{origin}: {error}"));
    CommandProvider::with_clock(endpoint, key(), move || At::<OnController>::from_ms(moment))
}

/// The intent an order fixture's body names.
fn intent_of(case: &Value) -> Intent {
    let command = &case["command"];
    Intent {
        allocation: AllocationId(text(command, "allocation")),
        generation: Generation(number(command, "generation")),
        // what became of a command is asked with that command's own intent, its kind beside the word
        kind: match command["kind"].as_str().unwrap_or(&text(command, "command")) {
            "create" => CommandKind::Create,
            "cancel" => CommandKind::Cancel,
            "reinstall" => CommandKind::Reinstall,
            other => panic!("not an order: {other}"),
        },
        attempt: u32::try_from(number(command, "attempt")).unwrap_or_else(|error| panic!("attempt: {error}")),
    }
}

/// The answers the fixtures name for `command` (`order` or `lookup`) in `group` (`valid` or `refused`), as (name, body).
fn answers(command: &str, group: &str) -> Vec<(String, String)> {
    json(ANSWERS)[command][group]
        .as_array()
        .unwrap_or_else(|| panic!("no {command} {group} answers"))
        .iter()
        .map(|case| (text(case, "name"), text(case, "body")))
        .collect()
}

/// What an order comes to at the door at `origin`.
fn order_at(origin: &str) -> Answer {
    let case = request("create");
    provider_at(origin, &case).send(&intent_of(&case))
}

/// What a lookup comes to at the door at `origin`.
fn lookup_at(origin: &str) -> Result<Lookup, Unreachable> {
    let case = request("lookup");
    provider_at(origin, &case).lookup(&AllocationId(text(&case["command"], "allocation")))
}

/// What the door at `origin` says became of an order.
fn outcome_at(origin: &str) -> Result<Answer, Unreachable> {
    let case = request("outcome-of-a-create");
    provider_at(origin, &case).outcome(&intent_of(&case))
}

/// What an order comes to when the door answers it with `status` and `body`.
fn order_answered(status: u16, body: &str) -> Answer {
    let door = door(vec![Reply::Answer(status, body.to_owned())]);
    let answer = order_at(&door.origin());
    door.finish();
    answer
}

/// What a lookup comes to when the door answers it with `status` and `body`.
fn lookup_answered(status: u16, body: &str) -> Result<Lookup, Unreachable> {
    let door = door(vec![Reply::Answer(status, body.to_owned())]);
    let found = lookup_at(&door.origin());
    door.finish();
    found
}

/// What became of an order, when the door answers with `status` and `body`.
fn outcome_answered(status: u16, body: &str) -> Result<Answer, Unreachable> {
    let door = door(vec![Reply::Answer(status, body.to_owned())]);
    let answer = outcome_at(&door.origin());
    door.finish();
    answer
}

fn accepted(reference: &str) -> Answer {
    Answer::Accepted(ProviderRef(reference.to_owned()))
}

fn turned_down(why: &str) -> Answer {
    Answer::TurnedDown(why.to_owned())
}

/// The request the provider sent is the fixture's, byte for byte: its path, body, moment and Ed25519 signature.
fn assert_sent(seen: &[Seen], case: &Value) {
    let [request] = seen else {
        panic!("the door answered {} connections, not one", seen.len());
    };
    assert_eq!(request.method, "POST");
    assert_eq!(request.path, "/api/ops/hosting");
    assert_eq!(request.header("content-type"), Some("application/json"));
    assert_eq!(
        request.header("x-uwu-ops-timestamp"),
        Some(text(case, "timestamp").as_str())
    );
    assert_eq!(
        request.header("x-uwu-ops-signature"),
        Some(text(case, "signature").as_str())
    );
    assert_eq!(String::from_utf8_lossy(&request.body), text(case, "body"));
}

#[test]
fn a_lookup_is_the_fixture_signed_and_reads_what_the_door_holds() {
    let case = request("lookup");
    let door = door(vec![Reply::Answer(200, r#"{"v":1,"lookup":"nothing"}"#.to_owned())]);
    let mut provider = provider_at(&door.origin(), &case);

    let found = provider.lookup(&AllocationId(text(&case["command"], "allocation")));

    assert_sent(&door.finish(), &case);
    assert_eq!(found, Ok(Lookup::Nothing));
}

#[test]
fn an_order_is_the_fixture_signed_for_each_command() {
    for name in ["create", "cancel", "reinstall"] {
        let case = request(name);
        let door = door(vec![Reply::Answer(
            200,
            r#"{"v":1,"answer":"accepted","reference":"9002"}"#.to_owned(),
        )]);
        let mut provider = provider_at(&door.origin(), &case);

        let answer = provider.send(&intent_of(&case));

        assert_sent(&door.finish(), &case);
        assert_eq!(answer, accepted("9002"), "{name}");
    }
}

#[test]
fn every_order_answer_the_door_gives_is_read() {
    for (name, body) in answers("order", "valid") {
        let expected = match name.as_str() {
            "accepted" => accepted("9002"),
            "refused" => Answer::Refused,
            "turned-down" => turned_down("ceiling"),
            "turned-down-never-sent" => turned_down("never-sent"),
            // the door may have ordered: what happened is a correlated lookup's or a person's to say
            "unknown" => Answer::Lost,
            other => panic!("an order answer this test does not know: {other}"),
        };
        assert_eq!(order_answered(200, &body), expected, "{name}");
    }
}

#[test]
fn an_order_answer_the_door_never_gives_is_lost() {
    for (name, body) in answers("order", "refused") {
        assert_eq!(order_answered(200, &body), Answer::Lost, "{name}");
    }
}

#[test]
fn what_became_of_each_command_is_asked_with_the_fixture_signed() {
    for name in ["outcome-of-a-create", "outcome-of-a-cancel", "outcome-of-a-reinstall"] {
        let case = request(name);
        let door = door(vec![Reply::Answer(
            200,
            r#"{"v":1,"answer":"accepted","reference":"9002"}"#.to_owned(),
        )]);
        let mut provider = provider_at(&door.origin(), &case);

        let answer = provider.outcome(&intent_of(&case));

        assert_sent(&door.finish(), &case);
        assert_eq!(answer, Ok(accepted("9002")), "{name}");
    }
}

#[test]
fn what_became_of_a_command_is_read_from_the_answers_that_say_it() {
    for (name, body) in answers("order", "valid") {
        let expected = match name.as_str() {
            "accepted" => Ok(accepted("9002")),
            "refused" => Ok(Answer::Refused),
            "turned-down-never-sent" => Ok(turned_down("never-sent")),
            // any other reason is of the question, and says nothing of what became of the command
            "turned-down" => Err(Unreachable),
            "unknown" => Ok(Answer::Lost),
            other => panic!("an order answer this test does not know: {other}"),
        };
        assert_eq!(outcome_answered(200, &body), expected, "{name}");
    }
    for (name, body) in answers("order", "refused") {
        assert_eq!(outcome_answered(200, &body), Err(Unreachable), "{name}");
    }
}

#[test]
fn an_ask_that_was_not_answered_settles_nothing() {
    let never_sent = r#"{"v":1,"answer":"turned-down","why":"never-sent"}"#;
    for status in [201, 301, 307, 400, 401, 404, 429, 500, 502, 503] {
        assert_eq!(outcome_answered(status, never_sent), Err(Unreachable), "{status}");
    }
    let hanging = door(vec![Reply::HangUp]);
    assert_eq!(outcome_at(&hanging.origin()), Err(Unreachable));
    hanging.finish();
    assert_eq!(outcome_at(&closed_origin()), Err(Unreachable));
}

#[test]
fn a_reference_is_read_up_to_the_journal_s_200_characters() {
    let longest = "9".repeat(200);
    let body = format!(r#"{{"v":1,"answer":"accepted","reference":"{longest}"}}"#);

    assert_eq!(order_answered(200, &body), accepted(&longest));
}

#[test]
fn a_reference_may_be_a_server_s_name_as_ovh_gives_it() {
    let body = r#"{"v":1,"answer":"accepted","reference":"vps-0a1b2c3d.vps.ovh.net"}"#;

    assert_eq!(order_answered(200, body), accepted("vps-0a1b2c3d.vps.ovh.net"));
}

#[test]
fn every_lookup_answer_the_door_gives_is_read_in_each_status_and_with_the_day_it_ends() {
    for (name, body) in answers("lookup", "valid") {
        let server = |status, ending| Lookup::Server {
            reference: ProviderRef("9002".to_owned()),
            status,
            ending,
        };
        let expected = match name.as_str() {
            "nothing" => Lookup::Nothing,
            "gone" => Lookup::Gone,
            "several" => Lookup::Several,
            "server-provisioning" => server(ServerStatus::Provisioning, false),
            "server-running" => server(ServerStatus::Running, false),
            "server-stopped" => server(ServerStatus::Stopped, false),
            "server-needsAction" => server(ServerStatus::NeedsAction, false),
            "server-failed" => server(ServerStatus::Failed, false),
            "server-unknown" => server(ServerStatus::Unknown, false),
            "server-ending" | "server-ending-on-a-leap-day" | "server-ending-on-a-fourth-century-leap-day" => {
                server(ServerStatus::Running, true)
            }
            other => panic!("a lookup answer this test does not know: {other}"),
        };
        assert_eq!(lookup_answered(200, &body), Ok(expected), "{name}");
    }
}

#[test]
fn a_lookup_answer_the_door_never_gives_is_unreachable() {
    for (name, body) in answers("lookup", "refused") {
        assert_eq!(lookup_answered(200, &body), Err(Unreachable), "{name}");
    }
}

#[test]
fn an_order_turned_away_before_the_door_acts_is_turned_down() {
    // a redirect, or a 4xx: the door answers those before the receipt (`0035`), and an edge before the Worker
    for status in [301, 307, 400, 401, 404, 411, 413, 429] {
        let why = format!("http-{status}");
        assert_eq!(order_answered(status, ""), turned_down(&why), "{status}");
    }
}

#[test]
fn an_order_the_door_failed_on_or_answered_otherwise_is_lost_whatever_its_body_says() {
    // the door answers every order it read with a 200: anything else may come after the provider was called
    let accepted = r#"{"v":1,"answer":"accepted","reference":"9002"}"#;
    for status in [201, 202, 500, 502, 503, 504] {
        assert_eq!(order_answered(status, accepted), Answer::Lost, "{status}");
    }
}

#[test]
fn a_lookup_not_answered_with_200_is_unreachable_whatever_its_body_says() {
    let nothing = r#"{"v":1,"lookup":"nothing"}"#;
    for status in [201, 307, 400, 404, 429, 500, 503] {
        assert_eq!(lookup_answered(status, nothing), Err(Unreachable), "{status}");
    }
}

#[test]
fn a_redirect_is_not_followed() {
    let accepted_there = r#"{"v":1,"answer":"accepted","reference":"9002"}"#.to_owned();
    let door = door(vec![Reply::RedirectHere, Reply::Answer(200, accepted_there)]);

    let answer = order_at(&door.origin());

    assert_eq!(door.finish().len(), 1, "the redirect was followed");
    assert_eq!(answer, turned_down("http-307"));
}

/// A connection kept from an earlier command may be one the door has since closed; an order written on it would fail
/// after it may have left, a lost answer for an order that never reached the door.
#[test]
fn every_command_opens_a_connection_of_its_own() {
    let lookup = request("lookup");
    let door = door(vec![
        Reply::KeepOpen(200, r#"{"v":1,"lookup":"nothing"}"#.to_owned()),
        Reply::Answer(200, r#"{"v":1,"answer":"accepted","reference":"9003"}"#.to_owned()),
    ]);
    let mut provider = provider_at(&door.origin(), &lookup);

    let found = provider.lookup(&AllocationId(text(&lookup["command"], "allocation")));
    let answer = provider.send(&intent_of(&request("create")));

    assert_eq!(door.finish().len(), 2, "the order went on the lookup's connection");
    assert_eq!((found, answer), (Ok(Lookup::Nothing), accepted("9003")));
}

#[test]
fn an_order_the_door_read_and_never_answered_is_lost() {
    let door = door(vec![Reply::HangUp]);

    let answer = order_at(&door.origin());

    assert_eq!(door.finish().len(), 1);
    assert_eq!(answer, Answer::Lost);
}

#[test]
fn a_lookup_the_door_read_and_never_answered_is_unreachable() {
    let door = door(vec![Reply::HangUp]);

    let found = lookup_at(&door.origin());

    door.finish();
    assert_eq!(found, Err(Unreachable));
}

#[test]
fn an_order_no_door_could_take_is_turned_down() {
    assert_eq!(order_at(&closed_origin()), turned_down("not-reached"));
}

#[test]
fn a_lookup_no_door_could_take_is_unreachable() {
    assert_eq!(lookup_at(&closed_origin()), Err(Unreachable));
}

#[test]
fn an_order_whose_connection_never_opens_is_turned_down_at_the_connect_limit() {
    let port = unopened();
    let started = Instant::now();

    let answer = order_at(&port.origin());

    let waited = started.elapsed();
    assert_eq!(answer, turned_down("not-reached"));
    assert!(
        waited >= CONNECT_LIMIT - EARLY && waited < CONNECT_LIMIT + LATE,
        "gave up after {waited:?}"
    );
}

#[test]
#[ignore = "waits out a command's whole minute; npm run runtime:test:postgres runs it"]
fn an_order_the_door_read_and_kept_waiting_is_lost_at_the_whole_request_limit() {
    let door = door(vec![Reply::Withhold]);
    let origin = door.origin();
    let (answered, answer) = mpsc::channel();
    let started = Instant::now();

    thread::spawn(move || answered.send(order_at(&origin)));
    let answer = answer
        .recv_timeout(WHOLE_LIMIT + LATE)
        .unwrap_or_else(|_| panic!("the order still waited after {:?}", started.elapsed()));

    let waited = started.elapsed();
    assert_sent(&door.finish(), &request("create"));
    assert_eq!(answer, Answer::Lost);
    assert!(waited >= WHOLE_LIMIT - EARLY, "gave up after {waited:?}");
}

#[test]
fn an_answer_past_16_kib_is_lost_unread() {
    let padded = format!(
        r#"{{"v":1,"answer":"accepted","reference":"9002"}}{}"#,
        " ".repeat(16 * 1024)
    );

    assert_eq!(order_answered(200, &padded), Answer::Lost);
}

#[test]
fn an_order_whose_tls_handshake_fails_is_turned_down() {
    // also proves the TLS settings: ureq panics on an https request without native-tls named or its roots chosen
    let door = door(vec![Reply::NotTls]);
    let origin = format!("https://localhost:{}", door.port);

    let answer = order_at(&origin);

    door.finish();
    assert_eq!(answer, turned_down("not-reached"));
}

#[test]
fn an_endpoint_is_an_https_origin_or_a_door_on_this_machine() {
    for origin in [
        "https://dashboard.uwumat9.com",
        "https://dashboard.uwumat9.com:8443",
        "https://Dashboard.UwUMat9.com",
        "https://localhost:9",
        "http://127.0.0.1:8787",
    ] {
        assert!(Endpoint::parse(origin).is_ok(), "{origin}");
    }
}

#[test]
fn an_endpoint_that_could_send_a_command_in_the_clear_or_elsewhere_is_refused() {
    let longest_label = "a".repeat(63);
    let past_longest_label = format!("https://{longest_label}a.uwumat9.com");
    let past_longest_name = format!("https://{}", ["abcdefgh"; 29].join("."));
    for text in [
        "",
        "dashboard.uwumat9.com",
        "ftp://dashboard.uwumat9.com",
        "HTTPS://dashboard.uwumat9.com",
        // in the clear over a network, or to a name the hosts file may send elsewhere
        "http://dashboard.uwumat9.com",
        "http://localhost:8787",
        "http://127.0.0.1",
        "http://127.0.0.1:",
        "http://127.0.0.1.example.com:80",
        "http://127.0.0.1:8787@example.com",
        // the path is the contract's, and a user or a query has no place in it
        "https://dashboard.uwumat9.com/",
        "https://dashboard.uwumat9.com/api/ops/hosting",
        "https://dashboard.uwumat9.com?x=1",
        "https://dashboard.uwumat9.com#x",
        "https://user:secret@dashboard.uwumat9.com",
        "https://dashboard.uwumat9.com\r\nx-uwu-ops-timestamp: 1",
        "https://",
        "https://:8443",
        "https://dashboard.uwumat9.com:",
        "https://dashboard.uwumat9.com:0",
        "https://dashboard.uwumat9.com:65536",
        "https://dashboard.uwumat9.com:+443",
        "https://dash board.uwumat9.com",
        "https://dashboard..uwumat9.com",
        "https://.uwumat9.com",
        "https://dashboard.uwumat9.com.",
        "https://-dashboard.uwumat9.com",
        "https://dashboard-.uwumat9.com",
        "https://dashboard_ops.uwumat9.com",
        "https://[::1]:8443",
        past_longest_label.as_str(),
        past_longest_name.as_str(),
    ] {
        assert_eq!(Endpoint::parse(text), Err(BadEndpoint), "{text:?}");
    }
    assert!(Endpoint::parse(&format!("https://{longest_label}.uwumat9.com")).is_ok());
}

#[test]
fn the_key_s_public_half_is_the_one_the_worker_holds() {
    assert_eq!(key().public_base64url(), text(&json(KEY), "public"));
}

#[test]
fn a_printed_key_or_provider_shows_the_public_half_only() {
    let public = text(&json(KEY), "public");
    let origin = closed_origin();

    assert_eq!(format!("{:?}", key()), format!("RequestKey {{ public: {public:?} }}"));
    assert_eq!(
        format!("{:?}", provider_at(&origin, &request("lookup"))),
        format!(
            "CommandProvider {{ door: DoorClient {{ address: \"{origin}/api/ops/hosting\", key: RequestKey {{ public: {public:?} }}, .. }}, .. }}"
        )
    );
}

#[test]
fn a_provider_on_this_machine_s_clock_signs_at_its_moment_in_milliseconds() {
    let door = door(vec![Reply::Answer(200, r#"{"v":1,"lookup":"nothing"}"#.to_owned())]);
    let endpoint = Endpoint::parse(&door.origin()).unwrap_or_else(|error| panic!("{error}"));
    let before = now_ms();

    let found =
        CommandProvider::new(endpoint, key()).lookup(&AllocationId(text(&request("lookup")["command"], "allocation")));

    let after = now_ms();
    let seen = door.finish();
    let signed_at: u64 = seen
        .first()
        .and_then(|request| request.header("x-uwu-ops-timestamp"))
        .and_then(|moment| moment.parse().ok())
        .unwrap_or_else(|| panic!("no moment in {seen:?}"));
    assert!(
        (before..=after).contains(&signed_at),
        "{before} <= {signed_at} <= {after}"
    );
    assert_eq!(found, Ok(Lookup::Nothing));
}

fn now_ms() -> u64 {
    let since = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_else(|error| panic!("clock: {error}"));
    u64::try_from(since.as_millis()).unwrap_or_else(|error| panic!("clock: {error}"))
}

/// The dashboard's own `Date` on 2026-12-21, and the second it names (Python's `calendar.timegm`).
const DOOR_DATE: &str = "Mon, 21 Dec 2026 03:59:39 GMT";
const DOOR_SECOND: u64 = 1_797_825_579_000;

/// A provider for the door at `origin` whose clock reads `moment`, then each read `step` milliseconds later.
fn reading_from(origin: &str, moment: u64, step: u64) -> CommandProvider {
    let endpoint = Endpoint::parse(origin).unwrap_or_else(|error| panic!("{origin}: {error}"));
    let next = Rc::new(Cell::new(moment));
    CommandProvider::with_clock(endpoint, key(), move || {
        let at = next.get();
        next.set(at + step);
        At::<OnController>::from_ms(at)
    })
}

fn skew_answered(reply: Reply, moment: u64) -> Skew {
    let door = door(vec![reply]);
    let skew = reading_from(&door.origin(), moment, 0).clock_skew();
    door.finish();
    skew
}

#[test]
fn the_door_s_clock_is_read_from_the_date_of_a_get_that_carries_no_command() {
    let door = door(vec![Reply::Dated(405, DOOR_DATE.to_owned())]);

    let skew = reading_from(&door.origin(), DOOR_SECOND, 0).clock_skew();

    let seen = door.finish();
    // the door's second is read at its middle
    assert_eq!(skew, Skew::Within { ms: 500 });
    let [probe] = seen.as_slice() else { panic!("{seen:?}") };
    assert_eq!(
        (probe.method.as_str(), probe.path.as_str()),
        ("GET", "/api/ops/hosting")
    );
    assert!(probe.body.is_empty(), "{probe:?}");
    assert_eq!(probe.header("x-uwu-ops-timestamp"), None);
    assert_eq!(probe.header("x-uwu-ops-signature"), None);
}

#[test]
fn clocks_more_than_thirty_seconds_apart_are_beyond_and_the_rest_within() {
    let middle = DOOR_SECOND + 500;
    for (here, skew) in [
        (middle - 30_000, Skew::Within { ms: 30_000 }),
        (middle - 30_001, Skew::Beyond { ms: 30_001 }),
        (middle + 30_000, Skew::Within { ms: -30_000 }),
        (middle + 30_001, Skew::Beyond { ms: -30_001 }),
        (DOOR_SECOND - 3_600_000, Skew::Beyond { ms: 3_600_500 }),
    ] {
        assert_eq!(
            skew_answered(Reply::Dated(404, DOOR_DATE.to_owned()), here),
            skew,
            "{here}"
        );
    }
}

#[test]
fn the_door_s_second_is_set_against_the_middle_of_the_round_trip() {
    for (step, skew) in [
        (4_000, Skew::Within { ms: -1_500 }),
        (5_000, Skew::Within { ms: -2_000 }),
    ] {
        let door = door(vec![Reply::Dated(405, DOOR_DATE.to_owned())]);
        assert_eq!(
            reading_from(&door.origin(), DOOR_SECOND, step).clock_skew(),
            skew,
            "{step}"
        );
        door.finish();
    }
}

#[test]
fn an_answer_that_took_more_than_five_seconds_reads_no_clock() {
    let door = door(vec![Reply::Dated(405, DOOR_DATE.to_owned())]);
    assert_eq!(
        reading_from(&door.origin(), DOOR_SECOND, 5_001).clock_skew(),
        Skew::Unread
    );
    door.finish();
}

#[test]
fn an_answer_without_a_date_in_the_door_s_own_form_reads_no_clock() {
    for reply in [
        Reply::Answer(405, String::new()),
        Reply::Dated(405, "Sunday, 06-Nov-94 08:49:37 GMT".to_owned()),
        Reply::Dated(405, "Sun Nov  6 08:49:37 1994".to_owned()),
        Reply::Dated(405, "soon".to_owned()),
        Reply::HangUp,
    ] {
        assert_eq!(skew_answered(reply, DOOR_SECOND), Skew::Unread);
    }
}

#[test]
fn a_door_that_cannot_be_reached_reads_no_clock() {
    assert_eq!(
        reading_from(&closed_origin(), DOOR_SECOND, 0).clock_skew(),
        Skew::Unread
    );
}
