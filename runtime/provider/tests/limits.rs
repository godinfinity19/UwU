//! The file of limits: root writes it, and what it does not say is refused, never guessed.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fs;
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::PathBuf;

use serde_json::{json, Value};
use uwu_provider::limits::{Limits, Terms};
use uwu_provider::wire::Allocation;

/// The SHA-256 a limits file names the agent's program by.
const DIGEST: &str = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";

/// A whole limits file, for a test to spoil one thing of.
fn file() -> Value {
    json!({
        "v": 1,
        "provider": "contabo",
        "environment": "prod",
        "products": {"V153": 550, "V155": 1500},
        "regions": ["EU"],
        "servers": 1,
        "monthlyCents": 2000,
        "ordersADay": 2,
        "endsADay": 2,
        "wipesADay": 0,
        "neverTouch": ["100500"],
        "agent": {
            "door": "https://dashboard.example.com",
            "program": DIGEST,
            "signer": "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo"
        }
    })
}

/// The file read as the gateway reads it, or none.
fn parse(file: &Value) -> Option<Limits> {
    Limits::parse(file.to_string().as_bytes()).ok()
}

/// What an order asks for.
fn terms(product: &str, region: &str, monthly_cents: u32) -> Terms {
    Terms {
        product: product.to_owned(),
        region: region.to_owned(),
        monthly_cents,
    }
}

#[test]
fn orders_only_a_product_and_a_region_it_names_at_the_price_it_names() {
    let limits = parse(&file()).unwrap();
    assert!(limits.sells("contabo", &terms("V153", "EU", 550)));
    let refused = [
        ("contabo", terms("V153", "EU", 549)),
        ("contabo", terms("V153", "EU", 551)),
        ("contabo", terms("V158", "EU", 550)),
        ("contabo", terms("V153", "US-east", 550)),
        ("contabo", terms("V155", "EU", 550)),
        ("another", terms("V153", "EU", 550)),
    ];
    for (provider, terms) in refused {
        assert!(!limits.sells(provider, &terms), "{provider} {terms:?}");
    }
    assert_eq!(limits.price("V155"), Some(1500));
    assert_eq!(limits.price("V1"), None);
}

#[test]
fn names_a_server_after_its_environment_and_its_allocation() {
    let limits = parse(&file()).unwrap();
    let id = "3f0c1f0e-9b7a-4c55-8a53-0e4f0f6f2b11";
    let allocation = Allocation::parse(id).unwrap();
    assert_eq!(limits.server_name(&allocation), format!("uwu-prod-{id}"));
    assert_eq!(limits.named(&format!("uwu-prod-{id}")), Some(allocation));
    for name in [
        format!("uwu-dev-{id}"),
        format!("uwu-prod-{id}x"),
        "uwu-prod-".to_owned(),
        id.to_owned(),
    ] {
        assert_eq!(limits.named(&name), None, "{name}");
    }
}

#[test]
fn keeps_a_list_of_servers_nothing_touches() {
    let limits = parse(&file()).unwrap();
    assert!(limits.protects("100500"));
    assert!(!limits.protects("100501"));
}

#[test]
fn refuses_a_file_that_leaves_a_number_out() {
    let whole = file();
    for field in whole.as_object().unwrap().keys() {
        let mut short = whole.clone();
        short.as_object_mut().unwrap().remove(field);
        assert!(parse(&short).is_none(), "taken without {field}");
    }
    for field in ["door", "program", "signer"] {
        let mut short = whole.clone();
        short["agent"].as_object_mut().unwrap().remove(field);
        assert!(parse(&short).is_none(), "taken without agent.{field}");
    }
}

#[test]
fn refuses_a_field_it_does_not_know_and_a_value_out_of_its_shape() {
    let cases = [
        ("/v", json!(2)),
        ("/provider", json!("Contabo GmbH")),
        ("/environment", json!("p")),
        ("/environment", json!("prod-eu")),
        ("/environment", json!("Prod")),
        ("/products", json!({})),
        ("/products/V153", json!(0)),
        ("/products/V153", json!(5.5)),
        ("/regions", json!([])),
        ("/regions", json!(["EU west"])),
        ("/servers", json!(-1)),
        ("/servers", json!("1")),
        ("/monthlyCents", json!(null)),
        ("/ordersADay", json!(1.5)),
        ("/wipesADay", json!(-1)),
        ("/neverTouch", json!([])),
        ("/neverTouch", json!(["one server"])),
        ("/agent/door", json!("http://dashboard.example.com")),
        ("/agent/door", json!("http://127.0.0.1:3000")),
        ("/agent/door", json!("https://dashboard.example.com/path")),
        ("/agent/program", json!("9f86")),
        ("/agent/program", json!(DIGEST.to_uppercase())),
        ("/agent/signer", json!("AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")),
    ];
    for (at, value) in cases {
        let mut wrong = file();
        *wrong.pointer_mut(at).unwrap() = value.clone();
        assert!(parse(&wrong).is_none(), "{at} taken as {value}");
    }
    let mut unknown = file();
    unknown["serversEach"] = json!(3);
    assert!(parse(&unknown).is_none(), "a field nobody reads");
    let twice = file()
        .to_string()
        .replacen("\"servers\":1", "\"servers\":1,\"servers\":9", 1);
    assert!(Limits::parse(twice.as_bytes()).is_err(), "a number said twice");
}

#[test]
fn reads_only_a_file_its_owner_alone_may_write() {
    let folder = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("limits-{}", std::process::id()));
    fs::create_dir_all(&folder).unwrap();
    let path = folder.join("limits.json");
    fs::write(&path, file().to_string()).unwrap();
    let owner = fs::metadata(&path).unwrap().uid();
    let mode = |mode| fs::set_permissions(&path, fs::Permissions::from_mode(mode)).unwrap();

    mode(0o644);
    assert!(Limits::read(&path, owner).is_ok());
    assert!(Limits::read(&path, owner + 1).is_err(), "another owner's file");
    for open in [0o664, 0o646, 0o666] {
        mode(open);
        assert!(Limits::read(&path, owner).is_err(), "{open:o}");
    }
    mode(0o644);
    let link = folder.join("link.json");
    std::os::unix::fs::symlink(&path, &link).unwrap();
    assert!(Limits::read(&folder.join("none.json"), owner).is_err());
    fs::remove_dir_all(&folder).unwrap();
}
