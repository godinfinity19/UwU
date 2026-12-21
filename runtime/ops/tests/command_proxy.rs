//! The hosting command takes no proxy from its environment (ADR-190): what a host sets for its other tools never
//! reroutes a signed order. A binary of its own, since it changes the process's environment.
#![cfg(feature = "command")]

mod door;

use door::{door, Reply};
use uwu_ops::{AllocationId, CommandKey, CommandProvider, Endpoint, Lookup, Provider};

#[test]
fn a_command_goes_straight_to_its_door_whatever_proxy_the_environment_names() {
    let proxy = door(vec![Reply::Answer(502, String::new())]);
    for name in [
        "ALL_PROXY",
        "all_proxy",
        "HTTPS_PROXY",
        "https_proxy",
        "HTTP_PROXY",
        "http_proxy",
    ] {
        std::env::set_var(name, proxy.origin());
    }
    for name in ["NO_PROXY", "no_proxy"] {
        std::env::remove_var(name);
    }
    let door = door(vec![Reply::Answer(200, r#"{"v":1,"lookup":"nothing"}"#.to_owned())]);
    let endpoint = Endpoint::parse(&door.origin()).unwrap_or_else(|error| panic!("{error}"));

    let found = CommandProvider::new(endpoint, CommandKey::from_seed([7; 32]))
        .lookup(&AllocationId("6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13".to_owned()));

    assert_eq!(
        proxy.finish().len(),
        0,
        "the command went through the environment's proxy"
    );
    assert_eq!(door.finish().len(), 1);
    assert_eq!(found, Ok(Lookup::Nothing));
}
