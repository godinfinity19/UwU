//! What a new server is prepared with, held byte for byte to the document the agent's own tests read
//! (`runtime/agent/tests/contract/first-boot`).

#![allow(clippy::unwrap_used, clippy::expect_used)]

use serde_json::Value;
use uwu_provider::first_boot::document;
use uwu_provider::journal::HostToken;
use uwu_provider::limits::Agent;
use uwu_provider::wire::Allocation;

/// The first boot both sides are held to: what it is made from, and the words that come of it.
const PREPARED: &str = include_str!("../../agent/tests/contract/first-boot/prepared.json");
/// The system the provider's image is asked for, which the agent is built for (`app/scripts/agent-programs.mjs`).
const PROGRAMS: &str = include_str!("../../../app/scripts/agent-programs.mjs");

/// Those fixtures, read.
fn prepared() -> Value {
    serde_json::from_str(PREPARED).unwrap()
}

/// What the gateway knows when it writes a first boot.
fn given(prepared: &Value) -> (Allocation, HostToken, Agent) {
    let text = |at: &str| prepared.pointer(at).and_then(Value::as_str).unwrap().to_owned();
    let agent = Agent {
        door: text("/given/door"),
        program: text("/given/program"),
        signer: text("/given/signer"),
    };
    let token = HostToken::parse(&text("/given/token")).unwrap();
    (Allocation::parse(&text("/given/server")).unwrap(), token, agent)
}

/// The files `document` has cloud-init write.
fn files(document: &str) -> Vec<Value> {
    let told: Value = serde_json::from_str(document.strip_prefix("#cloud-config\n").unwrap()).unwrap();
    told["write_files"].as_array().unwrap().clone()
}

#[test]
fn is_the_document_the_agents_tests_read_byte_for_byte() {
    let prepared = prepared();
    let (server, token, agent) = given(&prepared);
    let written = document(&server, &token, &agent).unwrap();
    assert_eq!(written, prepared["document"].as_str().unwrap());
}

#[test]
fn gives_a_host_the_token_that_lets_it_in_and_no_other_secret() {
    let (server, token, agent) = given(&prepared());
    let written = document(&server, &token, &agent).unwrap();
    let under = "/etc/uwu-agent/";
    let settings: Vec<Value> = files(&written)
        .iter()
        .map(|file| file["path"].clone())
        .filter(|path| path.as_str().unwrap().starts_with(under))
        .collect();
    assert_eq!(settings, ["/etc/uwu-agent/enrollment.json"]);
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
fn prepares_the_system_the_agent_is_built_for() {
    let named = format!("export const HOST_SYSTEM = '{}'", uwu_provider::contabo::SYSTEM_IMAGE);
    assert!(PROGRAMS.contains(&named), "the agent is built for another system");
}
