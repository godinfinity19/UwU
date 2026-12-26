//! What the rehearsal says of a host can be believed (`rehearsal/look.sh`). The rest of that script needs the host.

use std::process::Command;

/// Whoever typed a part's name wrong has looked at nothing, and is told so before anything else is looked at.
#[test]
fn a_part_it_does_not_have_is_not_said_to_hold() {
    let look = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/rehearsal/look.sh");
    let looked = Command::new("bash")
        .args([look, "is_gone", "frist_boot"])
        .output()
        .unwrap_or_else(|e| panic!("{e}"));

    let (out, err) = (
        String::from_utf8_lossy(&looked.stdout),
        String::from_utf8_lossy(&looked.stderr),
    );
    assert_eq!(looked.status.code(), Some(2), "{out}{err}");
    assert_eq!(out, "");
    assert!(err.contains("frist_boot"), "{err}");
}
