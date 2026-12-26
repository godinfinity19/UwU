//! R11's half that is here: a credential of a management kind is not a consumer's, and there is no path, method or
//! function that installs, restarts or changes anything.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod support;

use support::{StandIn, Vault, KEY, TOKEN};
use uwu_vault::functions::{Placement, FUNCTIONS};
use uwu_vault::secret::{BadSecret, InnerKey, Token, TokenFile};

#[test]
fn only_a_consumers_shape_is_a_token() {
    assert!(Token::parse(TOKEN).is_ok());
    let secret = TOKEN.split('.').nth(1).unwrap();
    let id = TOKEN.split('.').next().unwrap();
    let others = [
        "a3f1".repeat(16),
        format!("eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.{secret}"),
        format!("{id}.{secret}x"),
        format!("{id}.{}", &secret[1..]),
        format!("{}.{secret}", id.to_uppercase()),
        format!("{id}:{secret}"),
        format!("Bearer {TOKEN}"),
        String::new(),
    ];
    for other in others {
        assert_eq!(Token::parse(&other).map(|_| ()), Err(BadSecret::Shape), "{other}");
    }
}

#[test]
fn such_a_credential_sends_nothing() {
    let door = StandIn::always("ok");
    let vault = Vault::with_token(Some(&door.endpoint), Some(&"a3f1".repeat(16)));
    assert_eq!(vault.analyze("caller-id-01").1["why"], "not-connected");
    assert_eq!(door.count(), 0);
}

#[test]
fn a_secret_others_may_read_is_not_taken() {
    let vault = Vault::at(None);
    for mode in [0o644, 0o640, 0o604] {
        let path = vault.dir.file("open", TOKEN, mode);
        let read = TokenFile::new(Some(path.clone())).read().map(|_| ());
        assert_eq!(read, Err(BadSecret::Open), "{mode:o}");
        assert!(InnerKey::read(&path).is_err());
    }
    let path = vault.dir.file("closed", TOKEN, 0o400);
    assert!(TokenFile::new(Some(path)).read().is_ok());
    assert!(InnerKey::of("short").is_err());
}

#[test]
fn there_is_no_door_but_the_three() {
    let vault = Vault::at(None);
    let paths = [
        "/",
        "/healthz",
        "/healthz/",
        "/v1",
        "/v1/functions",
        "/v1/calls",
        "/v1/calls/x",
        "/v1/install",
        "/v1/restart",
        "/v1/update",
        "/v1/exec",
        "/v1/config",
        "/v1/token",
        "/admin",
        "/api/vault/calls",
        "/v1/calls/../functions",
    ];
    let mut answered = Vec::new();
    for method in ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] {
        for path in paths {
            let (status, _) = vault.request(method, path, Some(KEY), b"{}");
            if status != 404 && status != 405 {
                answered.push(format!("{method} {path}"));
            }
        }
    }
    assert_eq!(answered, ["GET /healthz", "GET /v1/functions", "POST /v1/calls"]);
}

#[test]
fn without_the_key_nothing_but_the_health_check_answers() {
    let vault = Vault::at(None);
    for key in [None, Some(""), Some("wrong"), Some(&KEY[..KEY.len() - 1])] {
        for (method, path) in [("GET", "/v1/functions"), ("POST", "/v1/calls"), ("GET", "/anything")] {
            let (status, body) = vault.request(method, path, key, b"{}");
            assert_eq!(
                (status, body["why"].as_str()),
                (401, Some("unauthorized")),
                "{key:?} {path}"
            );
        }
    }
}

#[test]
fn one_function_of_each_placement_and_no_other() {
    let shown: Vec<(&str, Placement)> = FUNCTIONS.iter().map(|f| (f.id, f.placement)).collect();
    assert_eq!(
        shown,
        [
            ("vault://captions/lines", Placement::Local),
            ("vault://media/moments", Placement::Hybrid),
            ("vault://media/analyze", Placement::Private),
        ]
    );
}
