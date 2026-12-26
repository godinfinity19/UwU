//! What the rehearsal says of a host can be believed (`rehearsal/look.sh`). The rest of that script needs the host.

use std::process::Command;

/// Whoever asked for something it does not look at, a part whose name is typed wrong or what is there to help a part, has
/// looked at nothing, and is told so before anything else is looked at.
#[test]
fn what_is_no_part_of_it_is_not_said_to_hold() {
    let look = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/rehearsal/look.sh");
    for asked in [
        &["outlives_the_agent", "frist_boot"][..],
        &["is_gone"],
        &["part_releases"],
        &[""],
    ] {
        let looked = Command::new("bash")
            .arg(look)
            .args(asked)
            .output()
            .unwrap_or_else(|e| panic!("{e}"));

        let (out, err) = (
            String::from_utf8_lossy(&looked.stdout),
            String::from_utf8_lossy(&looked.stderr),
        );
        assert_eq!(looked.status.code(), Some(2), "{asked:?}: {out}{err}");
        assert_eq!(out, "", "{asked:?}");
        let no_part = format!("look.sh has no part named {}\n", asked.last().unwrap_or(&""));
        assert_eq!(err, no_part, "{asked:?}");
    }
}
