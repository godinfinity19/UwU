//! The door's half of a signed request, held to the cases both sides of the hosting door read
//! (`runtime/ops/tests/contract/hosting`), and to the keys no door may open under.

use std::fs;
use std::path::Path;

use serde_json::Value;
use uwu_protocol::{base64url, from_base64url, NotSigned, PublicKey, RequestKey, HOSTING};

fn fixture(name: &str) -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../ops/tests/contract/hosting")
        .join(name);
    let text = fs::read(&path).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    serde_json::from_slice(&text).unwrap_or_else(|error| panic!("{name}: {error}"))
}

fn text<'a>(case: &'a Value, field: &str) -> &'a str {
    case[field].as_str().unwrap_or_else(|| panic!("{field} of {case}"))
}

fn hex(text: &str) -> Vec<u8> {
    (0..text.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&text[at..at + 2], 16).unwrap_or_else(|error| panic!("{error}")))
        .collect()
}

fn key() -> PublicKey {
    let vector = fixture("rfc8032-test-1.json");
    PublicKey::from_base64url(text(&vector, "public")).unwrap_or_else(|| panic!("the vector's key opens"))
}

/// What the door says of a case, read `ms` away from the moment the cases are read at.
fn read(case: &Value, ms: i64) -> Result<(), NotSigned> {
    let now = fixture("requests.json")["now"]
        .as_u64()
        .unwrap_or_else(|| panic!("now"));
    let header = |name: &str| match name {
        name if name == HOSTING.timestamp_header => case["timestamp"].as_str(),
        name if name == HOSTING.signature_header => case["signature"].as_str(),
        other => panic!("the door asked for {other}"),
    };
    key().check(
        &HOSTING,
        header,
        text(case, "body").as_bytes(),
        now.saturating_add_signed(ms),
    )
}

fn cases(kind: &str) -> Vec<Value> {
    fixture("requests.json")[kind]
        .as_array()
        .unwrap_or_else(|| panic!("{kind}"))
        .clone()
}

#[test]
fn takes_what_the_program_signed() {
    for case in cases("valid") {
        assert_eq!(read(&case, 0), Ok(()), "{}", case["name"]);
    }
}

#[test]
fn turns_away_what_was_not_signed_for_this_door_at_this_moment() {
    let mut told = 0;
    for case in cases("refused") {
        let expected = match text(&case, "why") {
            // signed well, and refused by whoever reads the command
            "command" => Ok(()),
            "unsigned" => Err(NotSigned::Unsigned),
            "signature" => Err(NotSigned::Signature),
            "moment" => Err(NotSigned::Moment),
            other => panic!("{other}"),
        };
        told += usize::from(expected.is_err());
        assert_eq!(read(&case, 0), expected, "{}", case["name"]);
    }
    assert_eq!(told, 9);
}

#[test]
fn holds_a_request_to_a_minute_of_its_own_clock_either_way() {
    let case = &cases("valid")[0];
    let signed_ago = 10_000;
    assert_eq!(read(case, 60_000 - signed_ago), Ok(()));
    assert_eq!(read(case, 60_001 - signed_ago), Err(NotSigned::Moment));
    assert_eq!(read(case, -60_000 - signed_ago), Ok(()));
    assert_eq!(read(case, -60_001 - signed_ago), Err(NotSigned::Moment));
}

#[test]
fn reads_a_moment_written_as_its_digits_alone() {
    let seed = <[u8; 32]>::try_from(hex(text(&fixture("rfc8032-test-1.json"), "seedHex")));
    let program = RequestKey::from_seed(seed.unwrap_or_else(|_| panic!("a seed is 32 bytes")));
    for (timestamp, expected) in [
        ("1766300000000", Ok(())),
        ("001766300000000", Ok(())),
        ("0001766300000000", Err(NotSigned::Unsigned)),
        ("+1766300000000", Err(NotSigned::Unsigned)),
        ("", Err(NotSigned::Unsigned)),
    ] {
        let signature = program.sign(&HOSTING, timestamp, b"{}");
        let header = |name: &str| {
            Some(if name == HOSTING.timestamp_header {
                timestamp
            } else {
                &signature
            })
        };
        assert_eq!(
            key().check(&HOSTING, header, b"{}", 1_766_300_000_000),
            expected,
            "{timestamp:?}"
        );
    }
}

#[test]
fn opens_under_no_key_a_signature_can_be_made_for_without_its_secret() {
    // libsodium's list of the points of small order (`has_small_order`), and the first of them with its sign bit set
    let small_order = [
        "0000000000000000000000000000000000000000000000000000000000000000",
        "0100000000000000000000000000000000000000000000000000000000000000",
        "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05",
        "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a",
        "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
        "edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
        "eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
        "0000000000000000000000000000000000000000000000000000000000000080",
    ];
    for point in small_order {
        assert!(PublicKey::from_base64url(&base64url(&hex(point))).is_none(), "{point}");
    }
}

#[test]
fn opens_under_nothing_that_is_not_a_public_key() {
    let whole = text(&fixture("rfc8032-test-1.json"), "public").to_owned();
    for refused in [
        String::new(),
        whole[1..].to_owned(),
        format!("{whole}A"),
        format!("{whole}="),
        whole.replace('_', "/"),
        format!(" {whole}"),
    ] {
        assert!(PublicKey::from_base64url(&refused).is_none(), "{refused:?}");
    }
}

#[test]
fn reads_base64url_as_it_is_written_and_no_other_way() {
    for bytes in [&b""[..], b"f", b"fo", b"foo", b"foob", b"\xff\xfe\xfd\xfc", &[0; 32]] {
        assert_eq!(from_base64url(&base64url(bytes)).as_deref(), Some(bytes));
    }
    // RFC 4648 section 10's vectors, without their padding
    assert_eq!(from_base64url("Zm9vYmE").as_deref(), Some(&b"fooba"[..]));
    // a lone digit, padding, the other alphabet, a line end, bits left over that say nothing
    for refused in ["Z", "A", "Zm9vA", "Zg==", "Zm9vYg+", "Zm9v/w", "Zm9v\n", "Zh", "Zm9"] {
        assert_eq!(from_base64url(refused), None, "{refused:?}");
    }
}
