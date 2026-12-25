//! What a host reads of its server's first boot (ADR-206), held to the document the product writes there: the fixture
//! is `tests/contract/first-boot`, which `app/src/lib/ops/first-boot.test.ts` reads too.

#[path = "../../ops/tests/door/mod.rs"]
mod door;

use door::{door, Reply};
use serde_json::Value;
use uwu_agent::{Ask, Endpoint, Malformed, Prepared, Product, ProductDoor, RequestKey, Signature, Verifier};

const FIXTURE: &str = include_str!("contract/first-boot/prepared.json");

fn fixture() -> Value {
    serde_json::from_str(FIXTURE).unwrap_or_else(|error| panic!("a fixture that is not JSON: {error}"))
}

fn text<'v>(value: &'v Value, field: &str) -> &'v str {
    value[field]
        .as_str()
        .unwrap_or_else(|| panic!("{field} is not text in {value}"))
}

/// The file the product's document has the provider write for the agent: the first, and Root's to read.
fn written(fixture: &Value) -> String {
    let document = text(fixture, "document");
    let config = document
        .strip_prefix("#cloud-config\n")
        .unwrap_or_else(|| panic!("not a cloud-config: {document}"));
    let config: Value = serde_json::from_str(config).unwrap_or_else(|error| panic!("{error}"));
    let first = &config["write_files"][0];
    assert_eq!(text(first, "path"), "/etc/uwu-agent/enrollment.json");
    text(first, "content").to_owned()
}

#[test]
fn a_host_reads_what_the_product_wrote_for_it() {
    let fixture = fixture();
    let given = &fixture["given"];

    let prepared = Prepared::read(written(&fixture).as_bytes()).unwrap_or_else(|_| panic!("not read"));

    assert_eq!(prepared.server.as_str(), text(given, "server"));
    assert_eq!(prepared.door.origin(), text(given, "door"));
    let Some(signer) = &prepared.signer else {
        panic!("no signer's key");
    };
    assert!(signer.holds(b"", &rfc_8032_test_1()), "another signer's key");
    // the token is shown to nobody but the door, in the ask that brings it
    let door = door(vec![Reply::HangUp]);
    let endpoint = Endpoint::parse(&door.origin()).unwrap_or_else(|error| panic!("{error}"));
    let unheard = ProductDoor::new(&endpoint, RequestKey::from_seed([7; 32])).ask(Ask::Enroll {
        server: &prepared.server,
        token: &prepared.token,
    });
    let asked = door.finish();
    let body: Value = serde_json::from_slice(&asked[0].body).unwrap_or_else(|error| panic!("{error}"));
    assert_eq!(text(&body, "token"), text(given, "token"));
    assert!(!format!("{unheard:?}").contains(text(given, "token")));
    assert!(!format!("{prepared:?}").contains(text(given, "token")));
}

/// RFC 8032 section 7.1, test 1: the signature of nothing by the key whose public half the fixture gives.
fn rfc_8032_test_1() -> Signature {
    let hex = "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b";
    let byte = |at: usize| u8::from_str_radix(&hex[at * 2..at * 2 + 2], 16).unwrap_or_default();
    Signature((0..64).map(byte).collect())
}

/// The product wrote it while no release signer was set: the host is let in, and applies nothing.
#[test]
fn a_host_prepared_with_no_signer_knows_none() {
    let fixture = fixture();
    let prepared = Prepared::read(text(&fixture, "unsigned").as_bytes()).unwrap_or_else(|_| panic!("not read"));
    assert!(prepared.signer.is_none());
}

#[test]
fn a_file_that_is_not_exactly_the_product_s_prepares_no_host() {
    let fixture = fixture();
    let refused = fixture["refused"].as_array().map_or(&[][..], Vec::as_slice);
    assert_eq!(refused.len(), 18);
    for case in refused {
        let read = Prepared::read(text(case, "content").as_bytes());
        assert!(matches!(read, Err(Malformed)), "{}: {read:?}", text(case, "name"));
    }
}
