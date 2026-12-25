//! The excerpt `vault://media/analyze` takes, checked as the company's door checks it
//! (`app/src/lib/vault-functions/media-analyze.ts`), so that nothing it would refuse is ever sent.

use serde_json::{Map, Value};

pub const MOST_LINES: usize = 120;
/// Counted in code points, as the door's schema (zod 4) counts a string's length.
pub const MOST_LINE: usize = 200;
pub const MOST_SECONDS: f64 = 240.0;
const MOST_NUMBER: f64 = 1_000_000.0;
const DAY_SECONDS: f64 = 24.0 * 60.0 * 60.0;
const MOST_INPUT_UNITS: usize = 64_000;

#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub n: u64,
    pub from: f64,
    pub to: f64,
    pub text: String,
}

#[derive(Debug, PartialEq, Eq)]
pub struct BadExcerpt(pub &'static str);

/// The whole input: `lines`, and an optional `language`.
pub fn check_excerpt(input: &Value) -> Result<(), BadExcerpt> {
    let object = only(input, &["lines", "language"])?;
    let lines = lines_of(object.get("lines"), MOST_LINE)?;
    if lines.len() > MOST_LINES {
        return Err(BadExcerpt("an excerpt holds at most 120 lines"));
    }
    let end = lines.iter().fold(0.0_f64, |end, line| end.max(line.to));
    if lines.first().is_some_and(|first| end - first.from > MOST_SECONDS) {
        return Err(BadExcerpt("an excerpt is at most 240 seconds"));
    }
    if object
        .get("language")
        .is_some_and(|value| !value.as_str().is_some_and(is_language))
    {
        return Err(BadExcerpt("language is not a language tag"));
    }
    if input.to_string().encode_utf16().count() > MOST_INPUT_UNITS {
        return Err(BadExcerpt("the excerpt is too long"));
    }
    Ok(())
}

pub(super) fn only<'a>(value: &'a Value, known: &[&str]) -> Result<&'a Map<String, Value>, BadExcerpt> {
    let object = value.as_object().ok_or(BadExcerpt("an object was expected"))?;
    if object.keys().any(|key| !known.contains(&key.as_str())) {
        return Err(BadExcerpt("there is a member that is not taken"));
    }
    Ok(object)
}

/// At least one line, each whole, the numbers rising and no start before the one above it.
pub(super) fn lines_of(value: Option<&Value>, most_text: usize) -> Result<Vec<Line>, BadExcerpt> {
    let values = value.and_then(Value::as_array).ok_or(BadExcerpt("lines is a list"))?;
    let lines = values
        .iter()
        .map(|value| line_of(value, most_text))
        .collect::<Result<Vec<_>, _>>()?;
    if lines.is_empty() {
        return Err(BadExcerpt("there is no line"));
    }
    let ordered = lines
        .windows(2)
        .all(|pair| pair[1].n > pair[0].n && pair[1].from >= pair[0].from);
    if !ordered {
        return Err(BadExcerpt("lines are not in order"));
    }
    Ok(lines)
}

fn line_of(value: &Value, most_text: usize) -> Result<Line, BadExcerpt> {
    let object = only(value, &["n", "from", "to", "text"])?;
    let number = |name: &str| object.get(name).and_then(Value::as_f64);
    let n = number("n").filter(|n| n.fract() == 0.0 && (1.0..=MOST_NUMBER).contains(n));
    let second = |name: &str| number(name).filter(|t| (0.0..=DAY_SECONDS).contains(t));
    let text = object.get("text").and_then(Value::as_str);
    let text = text.filter(|text| is_text(text, most_text));
    match (n, second("from"), second("to"), text) {
        (Some(n), Some(from), Some(to), Some(text)) if to > from => Ok(Line {
            // whole and within a million, so the cast is exact
            n: n as u64,
            from,
            to,
            text: text.to_owned(),
        }),
        _ => Err(BadExcerpt("a line is not a numbered, timed line")),
    }
}

fn is_text(text: &str, most: usize) -> bool {
    let length = text.chars().count();
    length >= 1 && length <= most && !text.chars().any(|c| c < ' ' || c == '\u{7f}')
}

/// `^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$`
pub(super) fn is_language(tag: &str) -> bool {
    let mut parts = tag.split('-');
    let first = parts.next().unwrap_or("");
    let rest: Vec<&str> = parts.collect();
    let letters = (2..=3).contains(&first.len()) && first.bytes().all(|b| b.is_ascii_alphabetic());
    letters
        && rest.len() <= 2
        && rest
            .iter()
            .all(|part| (2..=8).contains(&part.len()) && part.bytes().all(|b| b.is_ascii_alphanumeric()))
}
