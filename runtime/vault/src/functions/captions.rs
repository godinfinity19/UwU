//! `vault://captions/lines`, **local**: the text of an SRT or WebVTT file in, numbered timed lines out. Nothing leaves
//! the server.

use serde_json::{json, Value};

use super::excerpt::{only, Line};
use super::{Context, Function, Placement};
use crate::answer::Answer;

pub(super) const LINES: Function = Function {
    id: "vault://captions/lines",
    version: 1,
    placement: Placement::Local,
    run,
};

/// A caption file holds a few thousand cues; more than this is not one.
const MOST_CUES: usize = 20_000;

#[derive(Debug, Default, PartialEq)]
pub struct Parsed {
    pub lines: Vec<Line>,
    /// Cues with no words left after markup, or ending where they start: left out.
    pub dropped: usize,
    /// Lines that start before the one above ends.
    pub overlaps: usize,
    /// Cues that stood before an earlier start in the file, now in the order of their starts.
    pub reordered: usize,
}

fn run(_: &Context<'_>, input: &Value) -> (Answer, u32) {
    let text = only(input, &["captions"])
        .ok()
        .and_then(|o| o.get("captions")?.as_str());
    let answer = match text.map(parse_captions) {
        None => Answer::bad_input("the input is { \"captions\": the text of an SRT or WebVTT file }"),
        Some(Err(detail)) => Answer::bad_input(detail),
        Some(Ok(parsed)) => Answer::Ok {
            output: output_of(&parsed),
            charged: 0,
            replayed: false,
        },
    };
    (answer, 0)
}

fn output_of(parsed: &Parsed) -> Value {
    let lines: Vec<Value> = parsed.lines.iter().map(line_json).collect();
    json!({ "lines": lines, "dropped": parsed.dropped, "overlaps": parsed.overlaps, "reordered": parsed.reordered })
}

pub(super) fn line_json(line: &Line) -> Value {
    json!({ "n": line.n, "from": line.from, "to": line.to, "text": line.text })
}

/// Reads either format: blocks separated by empty lines, each with its `start --> end` line above its words.
pub fn parse_captions(text: &str) -> Result<Parsed, String> {
    let text = text
        .strip_prefix('\u{feff}')
        .unwrap_or(text)
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    let mut parsed = Parsed::default();
    let mut cues: Vec<(f64, f64, String)> = Vec::new();
    for (at, block) in text
        .split("\n\n")
        .map(|b| b.trim_matches('\n'))
        .filter(|b| !b.is_empty())
        .enumerate()
    {
        let mut rows = block.lines().skip_while(|row| !row.contains("-->"));
        let Some(timing) = rows.next() else {
            // a header, a NOTE, a STYLE or a REGION block has no timing line
            continue;
        };
        let (from, to) =
            times(timing).ok_or_else(|| format!("block {} has a timing line that cannot be read", at + 1))?;
        let words = clean(&rows.collect::<Vec<_>>().join(" "));
        if words.is_empty() || to <= from {
            parsed.dropped += 1;
        } else if cues.len() == MOST_CUES {
            return Err(format!("a file of more than {MOST_CUES} cues is not taken"));
        } else {
            cues.push((from, to, words));
        }
    }
    if cues.is_empty() {
        return Err("there is no caption in this text".to_owned());
    }
    parsed.reordered = cues.windows(2).filter(|pair| pair[1].0 < pair[0].0).count();
    cues.sort_by(|a, b| a.0.total_cmp(&b.0));
    parsed.overlaps = cues.windows(2).filter(|pair| pair[1].0 < pair[0].1).count();
    parsed.lines = cues
        .into_iter()
        .zip(1..)
        .map(|((from, to, text), n)| Line { n, from, to, text })
        .collect();
    Ok(parsed)
}

fn times(timing: &str) -> Option<(f64, f64)> {
    let (start, rest) = timing.split_once("-->")?;
    let end = rest.split_whitespace().next()?;
    Some((clock(start.trim())?, clock(end)?))
}

/// `hh:mm:ss.mmm` or `mm:ss.mmm`, the fraction after a comma or a point, within a day.
fn clock(stamp: &str) -> Option<f64> {
    let (whole, fraction) = stamp.split_once([',', '.'])?;
    let digits = |part: &str, most: usize| -> Option<u64> {
        (!part.is_empty() && part.len() <= most && part.bytes().all(|b| b.is_ascii_digit()))
            .then(|| part.parse().ok())?
    };
    let parts: Vec<&str> = whole.split(':').collect();
    let (hours, minutes, seconds) = match parts.as_slice() {
        [h, m, s] => (digits(h, 3)?, digits(m, 2)?, digits(s, 2)?),
        [m, s] => (0, digits(m, 2)?, digits(s, 2)?),
        _ => return None,
    };
    if minutes >= 60 || seconds >= 60 || fraction.len() != 3 {
        return None;
    }
    let ms = (hours * 3600 + minutes * 60 + seconds) * 1000 + digits(fraction, 3)?;
    // at most a thousand hours in milliseconds, far within what f64 holds exactly
    let at = ms as f64 / 1000.0;
    (at <= 24.0 * 3600.0).then_some(at)
}

/// The words alone: tags and `{\an8}` marks taken away, entities read, spaces and control characters made one space.
fn clean(text: &str) -> String {
    let plain = without_marks(text)
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
        .replace("&lrm;", "\u{200e}")
        .replace("&rlm;", "\u{200f}")
        .replace("&amp;", "&");
    let words: Vec<&str> = plain
        .split(|c: char| c.is_whitespace() || c.is_control())
        .filter(|w| !w.is_empty())
        .collect();
    words.join(" ")
}

/// Takes `<…>` and `{\…}` away. Past the last place its kind closes an opening is a letter, and nothing is looked for:
/// each search that is made ends at what it takes away, so the text is read once however many openings it holds.
fn without_marks(text: &str) -> String {
    let left_at_last = |close: char| text.rfind(close).map_or(usize::MAX, |at| text.len() - at);
    let (tag, style) = (left_at_last('>'), left_at_last('}'));
    let mut plain = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(c) = rest.chars().next() {
        let close = match c {
            '<' if rest.len() > tag => Some('>'),
            '{' if rest.len() > style && rest.starts_with("{\\") => Some('}'),
            _ => None,
        };
        match close.and_then(|close| rest.find(close)) {
            Some(end) => rest = &rest[end + 1..],
            None => {
                plain.push(c);
                rest = &rest[c.len_utf8()..];
            }
        }
    }
    plain
}
