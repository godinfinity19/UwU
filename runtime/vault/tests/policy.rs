//! The `again` table is held to `tests/contract/door.json` line by line, the file the company's door is tested with.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use serde_json::Value;
use uwu_vault::answer::Why;

const DOOR: &str = include_str!("contract/door.json");

#[test]
fn every_answer_of_the_door_has_the_same_status_and_again_here() {
    let door: Value = serde_json::from_str(DOOR).unwrap();
    let answers = door["answers"].as_array().unwrap();
    let mut seen = 0;
    for answer in answers.iter().filter(|answer| answer["name"] != "ok") {
        let word = answer["name"].as_str().unwrap();
        let why = Why::from_door(word).expect(word);
        assert_eq!(u64::from(why.status()), answer["status"].as_u64().unwrap(), "{word}");
        assert_eq!(why.again().as_str(), answer["again"].as_str().unwrap(), "{word}");
        assert_eq!(why.as_str(), answer["body"]["why"].as_str().unwrap(), "{word}");
        seen += 1;
    }
    assert_eq!(seen, 19);
}

#[test]
fn the_programs_own_words_are_not_taken_from_the_door() {
    for word in ["not-connected", "busy", "unauthorized", "ok"] {
        assert_eq!(Why::from_door(word), None, "{word}");
    }
}
