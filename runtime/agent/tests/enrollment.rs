//! What the agent asks the product and how it reads the answer (ADR-206), held to the fixtures the product's door reads
//! (`tests/contract/enrollment`); and the key a host makes itself, kept in the agent's home and nowhere else.

mod common;
#[path = "../../ops/tests/door/mod.rs"]
mod door;

use std::fs;
use std::os::unix::fs::{symlink, MetadataExt, PermissionsExt};

use common::machine::Disk;
use door::{closed_origin, door, Reply};
use serde_json::Value;
use uwu_agent::{
    open, read_answer, Answer, Ask, Ed25519Verifier, Ended, Endpoint, EnrollmentToken, Envelope, Generation, Hasher,
    IdentityError, Malformed, Product, ProductDoor, Reason, RequestKey, Sequence, ServerId, Sha256Hasher, Signature,
    Stack, Unheard,
};

const REQUESTS: &str = include_str!("contract/enrollment/requests.json");
const ANSWERS: &str = include_str!("contract/enrollment/answers.json");
const KEY: &str = include_str!("../../ops/tests/contract/hosting/rfc8032-test-1.json");

fn json(text: &str) -> Value {
    serde_json::from_str(text).unwrap_or_else(|error| panic!("a fixture that is not JSON: {error}"))
}

fn text<'v>(value: &'v Value, field: &str) -> &'v str {
    value[field]
        .as_str()
        .unwrap_or_else(|| panic!("{field} is not text in {value}"))
}

fn cases<'v>(value: &'v Value, list: &str) -> &'v [Value] {
    value[list].as_array().unwrap_or_else(|| panic!("no list named {list}"))
}

/// RFC 8032's first test key, the one every fixture is signed with.
fn key() -> RequestKey {
    let key = json(KEY);
    RequestKey::from_seed(hex_key(text(&key, "seedHex")))
}

fn hex_key(hex: &str) -> [u8; 32] {
    let mut key = [0u8; 32];
    for (at, value) in key.iter_mut().enumerate() {
        *value = byte(hex, at);
    }
    key
}

fn byte(hex: &str, at: usize) -> u8 {
    u8::from_str_radix(&hex[at * 2..at * 2 + 2], 16).unwrap_or_else(|error| panic!("{hex}: {error}"))
}

fn token(text: &str) -> EnrollmentToken {
    EnrollmentToken::parse(text).unwrap_or_else(|_| panic!("not a token"))
}

/// The product's door at `origin`, asked by a host whose clock reads `moment`.
fn product(origin: &str, moment: u64) -> ProductDoor {
    let endpoint = Endpoint::parse(origin).unwrap_or_else(|error| panic!("{error}"));
    ProductDoor::with_clock(&endpoint, key(), move || moment)
}

#[test]
fn each_ask_is_sent_as_the_door_reads_it_byte_for_byte() {
    let requests = json(REQUESTS);
    let mut sent = Vec::new();
    for case in cases(&requests, "valid") {
        let body = json(text(case, "body"));
        let moment: u64 = text(case, "timestamp")
            .parse()
            .unwrap_or_else(|error| panic!("timestamp: {error}"));
        let (server, token) = match text(&body, "ask") {
            "enroll" => (
                Some(ServerId::parse(text(&body, "server")).unwrap_or_else(|_| panic!("not a server id"))),
                Some(token(text(&body, "token"))),
            ),
            _ => (None, None),
        };
        let report = |ended| Ask::Report {
            release: Sequence(body["release"].as_u64().unwrap_or_default()),
            ended,
        };
        let ask = match (&server, &token, text(case, "name")) {
            (Some(server), Some(token), _) => Ask::Enroll { server, token },
            (_, _, "newest") => Ask::Newest,
            (_, _, "report-healthy") => report(Ended::Healthy),
            (_, _, "report-rolled_back") => report(Ended::RolledBack),
            (_, _, "report-stuck") => report(Ended::Stuck),
            (_, _, "standing") => Ask::Standing,
            (_, _, name) => report(Ended::Refused(reason(name.trim_start_matches("report-refused-")))),
        };

        let door = door(vec![Reply::Answer(200, r#"{"v":1,"answer":"later"}"#.to_owned())]);
        let heard = product(&door.origin(), moment).ask(ask);

        assert_eq!(heard, Ok(Answer::Later));
        let [seen] = &door.finish()[..] else {
            panic!("one ask is one request");
        };
        assert_eq!((seen.method.as_str(), seen.path.as_str()), ("POST", "/api/ops/agent"));
        assert_eq!(String::from_utf8_lossy(&seen.body), text(case, "body"));
        assert_eq!(seen.header("x-uwu-agent-timestamp"), Some(text(case, "timestamp")));
        assert_eq!(seen.header("x-uwu-agent-signature"), Some(text(case, "signature")));
        sent.push(text(case, "name").to_owned());
    }
    let asks = [
        "enroll",
        "standing",
        "newest",
        "report-healthy",
        "report-rolled_back",
        "report-stuck",
    ];
    let refusals = Reason::ALL.map(|why| format!("report-refused-{}", why.word()));
    assert_eq!(sent, [&asks.map(str::to_owned)[..], &refusals].concat());
}

fn reason(word: &str) -> Reason {
    let named = Reason::ALL.into_iter().find(|why| why.word() == word);
    named.unwrap_or_else(|| panic!("the agent gives no such reason: {word}"))
}

/// Only a 200 that is exactly one of the door's answers is heard: a host that took anything else for a refusal would
/// stop asking for good.
#[test]
fn an_ask_that_brings_no_answer_says_what_became_of_it() {
    let refused = r#"{"v":1,"answer":"refused"}"#;
    let answers = [
        (Reply::Answer(401, refused.to_owned()), Unheard::Status(401)),
        (Reply::Answer(404, refused.to_owned()), Unheard::Status(404)),
        (Reply::Answer(429, refused.to_owned()), Unheard::Status(429)),
        (Reply::Answer(503, refused.to_owned()), Unheard::Status(503)),
        (Reply::RedirectHere, Unheard::Status(307)),
        (Reply::Answer(200, "<html>".to_owned()), Unheard::Unread),
        (Reply::HangUp, Unheard::Silent),
    ];
    for (reply, unheard) in answers {
        let door = door(vec![reply]);
        assert_eq!(product(&door.origin(), 1).ask(Ask::Standing), Err(unheard));
        assert_eq!(door.finish().len(), 1);
    }
    assert_eq!(product(&closed_origin(), 1).ask(Ask::Standing), Err(Unheard::Unsent));
}

#[test]
fn each_answer_of_the_door_is_read_as_what_it_says() {
    let answers = json(ANSWERS);
    let read: Vec<(&str, Option<Answer>)> = cases(&answers, "valid")
        .iter()
        .map(|case| (text(case, "name"), read_answer(text(case, "body").as_bytes())))
        .collect();
    assert_eq!(
        read,
        [
            ("held", Some(Answer::Held(Generation(3)))),
            ("later", Some(Answer::Later)),
            ("refused", Some(Answer::Refused)),
            ("release", Some(Answer::Release(Generation(3), offered()))),
        ]
    );
}

/// The release in the fixture, as its signer issued it: signed over the manifest's very bytes by the key whose public
/// half the first boot's fixture brings.
fn offered() -> Envelope {
    let answers = json(ANSWERS);
    let release = cases(&answers, "valid")
        .iter()
        .find(|case| text(case, "name") == "release")
        .map(|case| json(text(case, "body")))
        .unwrap_or_else(|| panic!("no release"));
    let hex = text(&release, "signature");
    Envelope {
        release: Sequence(7),
        manifest: text(&release, "manifest").as_bytes().to_vec(),
        signature: Signature((0..64).map(|at| byte(hex, at)).collect()),
        artifact: text(&release, "artifact").as_bytes().to_vec(),
    }
}

#[test]
fn a_release_as_the_door_offers_it_is_one_this_host_would_apply() {
    let offered = offered();
    let signer = hex_key("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a");
    let signer = Ed25519Verifier::from_public_key(&signer).unwrap_or_else(|_| panic!("the RFC's key is valid"));

    let manifest = open(&offered.manifest, &offered.signature, &signer).unwrap_or_else(|e| panic!("{e:?}"));

    let mut artifact = offered.artifact.as_slice();
    assert_eq!(
        manifest.digest,
        Sha256Hasher.digest(&mut artifact).unwrap_or_else(|e| panic!("{e}"))
    );
    assert!(Stack::read(&offered.artifact).is_ok());
    assert_eq!((manifest.generation, manifest.sequence), (Generation(3), Sequence(7)));
}

#[test]
fn a_body_that_is_not_exactly_an_answer_says_nothing() {
    let answers = json(ANSWERS);
    let refused = cases(&answers, "refused");
    assert_eq!(refused.len(), 26);
    for case in refused {
        assert_eq!(
            read_answer(text(case, "body").as_bytes()),
            None,
            "{}",
            text(case, "name")
        );
    }
}

#[test]
fn a_token_is_64_lowercase_hex_digits_and_is_never_printed() {
    let digits = "a1".repeat(32);
    let shown = format!("{:?}", token(&digits));
    assert_eq!(shown, "EnrollmentToken(..)");
    for wrong in [
        "",
        &digits[1..],
        &format!("{digits}a"),
        &digits.to_uppercase(),
        &digits.replace('1', "g"),
        &digits.replace('1', "\n"),
    ] {
        assert_eq!(EnrollmentToken::parse(wrong).err(), Some(Malformed), "{wrong:?}");
    }
}

fn identity(disk: &Disk) -> RequestKey {
    disk.open()
        .identity()
        .unwrap_or_else(|error| panic!("an identity: {error:?}"))
}

#[test]
fn a_host_makes_its_key_once_and_keeps_it_across_its_boots() {
    let disk = Disk::new();
    let made = identity(&disk);
    let again = identity(&disk);
    assert_eq!(again.public_base64url(), made.public_base64url());

    let kept = fs::metadata(disk.home.join("identity")).unwrap_or_else(|error| panic!("identity: {error}"));
    assert_eq!((kept.len(), kept.mode() & 0o777), (32, 0o600));
}

#[test]
fn two_hosts_never_make_the_same_key() {
    assert_ne!(
        identity(&Disk::new()).public_base64url(),
        identity(&Disk::new()).public_base64url()
    );
}

#[test]
fn a_key_file_that_is_not_32_bytes_is_refused_and_left_as_it_is() {
    for bytes in [vec![], vec![7; 31], vec![7; 33], vec![7; 4096]] {
        let disk = Disk::new();
        let path = disk.home.join("identity");
        fs::write(&path, &bytes).unwrap_or_else(|error| panic!("identity: {error}"));
        let refused = disk.open().identity();
        assert!(matches!(refused, Err(IdentityError::Damaged)), "{} bytes", bytes.len());
        assert_eq!(fs::read(&path).ok(), Some(bytes));
    }
}

#[test]
fn a_key_a_power_cut_left_half_written_is_made_again() {
    let disk = Disk::new();
    let partial = disk.home.join("identity.partial");
    fs::write(&partial, [7; 16]).unwrap_or_else(|error| panic!("partial: {error}"));
    fs::set_permissions(&partial, fs::Permissions::from_mode(0o600)).unwrap_or_else(|error| panic!("mode: {error}"));

    let made = identity(&disk);

    assert!(!partial.exists());
    assert_eq!(identity(&disk).public_base64url(), made.public_base64url());
}

#[test]
fn a_key_file_that_cannot_be_read_makes_no_second_key() {
    let a_directory = Disk::new();
    fs::create_dir(a_directory.home.join("identity")).unwrap_or_else(|error| panic!("directory: {error}"));
    let a_link_to_itself = Disk::new();
    symlink("identity", a_link_to_itself.home.join("identity")).unwrap_or_else(|error| panic!("link: {error}"));
    for disk in [a_directory, a_link_to_itself] {
        assert!(matches!(disk.open().identity(), Err(IdentityError::Io(_))));
        assert!(!disk.home.join("identity.partial").exists());
    }
}
