//! What a new server is prepared with, held byte for byte to the document the agent's own tests read
//! (`runtime/agent/tests/contract/first-boot`).

#![allow(clippy::unwrap_used, clippy::expect_used)]

use serde_json::Value;
use uwu_provider::first_boot::{document, Reader};
use uwu_provider::journal::HostToken;
use uwu_provider::limits::Agent;
use uwu_provider::wire::Allocation;

const PREPARED: &str = include_str!("../../agent/tests/contract/first-boot/prepared.json");
/// The system the provider's image is asked for, which the agent is built for (`app/scripts/agent-programs.mjs`).
const PROGRAMS: &str = include_str!("../../../app/scripts/agent-programs.mjs");

fn prepared() -> Value {
    serde_json::from_str(PREPARED).unwrap()
}

fn given(prepared: &Value) -> (Allocation, HostToken, Agent, Reader) {
    let text = |at: &str| prepared.pointer(at).and_then(Value::as_str).unwrap().to_owned();
    let agent = Agent {
        door: text("/given/door"),
        program: text("/given/program"),
        signer: text("/given/signer"),
    };
    let reader = format!(
        "{} {} {}",
        text("/given/reader/registry"),
        text("/given/reader/user"),
        text("/given/reader/token")
    );
    let token = HostToken::parse(&text("/given/token")).unwrap();
    (
        Allocation::parse(&text("/given/server")).unwrap(),
        token,
        agent,
        Reader::parse(&reader).unwrap(),
    )
}

/// The files `document` has cloud-init write.
fn files(document: &str) -> Vec<Value> {
    let told: Value = serde_json::from_str(document.strip_prefix("#cloud-config\n").unwrap()).unwrap();
    told["write_files"].as_array().unwrap().clone()
}

#[test]
fn is_the_document_the_agents_tests_read_byte_for_byte() {
    let prepared = prepared();
    let (server, token, agent, reader) = given(&prepared);
    let written = document(&server, &token, &agent, Some(&reader)).unwrap();
    assert_eq!(written, prepared["document"].as_str().unwrap());
}

#[test]
fn brings_no_sign_in_to_a_registry_while_there_is_none() {
    let (server, token, agent, _) = given(&prepared());
    let written = document(&server, &token, &agent, None).unwrap();
    let paths: Vec<Value> = files(&written).iter().map(|file| file["path"].clone()).collect();
    assert!(!paths.contains(&Value::from("/etc/uwu-agent/registry.json")));
    assert_eq!(paths.len(), 5);
}

#[test]
fn names_dockers_own_hub_as_docker_does() {
    let (server, token, agent, _) = given(&prepared());
    // in base64 these words hold both letters the URL's alphabet writes another way, and end in a padding
    let hub = Reader::parse("docker.io a ~~~?>>").unwrap();
    let written = document(&server, &token, &agent, Some(&hub)).unwrap();
    let sign_in = files(&written)[1]["content"].as_str().unwrap().to_owned();
    assert_eq!(
        sign_in,
        r#"{"auths":{"https://index.docker.io/v1/":{"auth":"YTp+fn4/Pj4="}}}"#
    );
}

#[test]
fn takes_only_a_reader_that_names_somebody() {
    assert!(Reader::parse("registry-1.example.test uwu-reader t0ken+/=").is_some());
    let refused = [
        "",
        "registry.example.test uwu-reader",
        "registry.example.test uwu-reader one two",
        "registry.example.test uwu:reader token",
        "registry.example.test  token",
        "registry uwu-reader token",
        "Registry.example.test uwu-reader token",
        "https://registry.example.test uwu-reader token",
        "-registry.example.test uwu-reader token",
        "registry..test uwu-reader token",
        "registry.example.t uwu-reader token",
        "registry.example.test uwu-reader t\u{e9}ken",
        "registry.example.test uwu-reader token\n",
    ];
    for text in refused {
        assert!(Reader::parse(text).is_none(), "{text:?}");
    }
}

#[test]
fn takes_only_a_token_the_database_opens() {
    for text in ["", "a1a1", &"a1".repeat(33), &"A1".repeat(32), &"g1".repeat(32)] {
        assert!(HostToken::parse(text).is_none(), "{text}");
    }
    let token = HostToken::parse(&"a1".repeat(32)).unwrap();
    assert!(
        !format!("{token:?}").contains("a1a1"),
        "the token shows in a debug line"
    );
}

#[test]
fn says_no_token_of_a_reader_in_a_debug_line() {
    let reader = Reader::parse("registry.example.test uwu-reader s3cret").unwrap();
    assert!(!format!("{reader:?}").contains("s3cret"));
}

#[test]
fn prepares_the_system_the_agent_is_built_for() {
    let named = format!("export const HOST_SYSTEM = '{}'", uwu_provider::contabo::SYSTEM_IMAGE);
    assert!(PROGRAMS.contains(&named), "the agent is built for another system");
}
