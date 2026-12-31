//! Whether a server is the one that was asked for.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod world;

use uwu_provider::servers::Server;
use world::{name, server, terms};

#[test]
fn is_on_the_terms_only_when_the_provider_says_each_of_them() {
    assert!(server("42", &name(1)).is_on(&terms()));
    let others: [fn(&mut Server); 5] = [
        |server| server.product = Some("V154".to_owned()),
        |server| server.product = None,
        |server| server.region = Some("SIN".to_owned()),
        |server| server.region = None,
        |server| server.has_add_ons = true,
    ];
    for change in others {
        let mut other = server("42", &name(1));
        change(&mut other);
        assert!(!other.is_on(&terms()), "{other:?}");
    }
}
