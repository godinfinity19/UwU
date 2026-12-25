//! `vault://media/moments`, **hybrid**: the captions of a whole video and a window in, moments with their times out.
//! The excerpt is cut here and only it is sent, as `vault://media/analyze`; the times of the moments are read from the
//! captions that never left.

use serde_json::{json, Map, Value};

use super::analyze::ANALYZE;
use super::captions::{line_json, parse_captions};
use super::excerpt::{is_language, lines_of, only, Line, MOST_LINE, MOST_LINES, MOST_SECONDS};
use super::{Context, Function, Placement};
use crate::answer::{Answer, Why};
use crate::company::Call;

pub(super) const MOMENTS: Function = Function {
    id: "vault://media/moments",
    version: 1,
    placement: Placement::Hybrid,
    run,
};

struct Request {
    lines: Vec<Line>,
    from: f64,
    to: f64,
    language: Option<String>,
}

fn run(context: &Context<'_>, input: &Value) -> (Answer, u32) {
    let request = match read(input) {
        Ok(request) => request,
        Err(detail) => return (Answer::bad_input(detail), 0),
    };
    let excerpt = match cut(&request) {
        Ok(excerpt) => excerpt,
        Err(detail) => return (Answer::bad_input(detail), 0),
    };
    let mut sent = json!({ "lines": excerpt.iter().map(line_json).collect::<Vec<_>>() });
    if let (Some(object), Some(language)) = (sent.as_object_mut(), &request.language) {
        object.insert("language".to_owned(), language.clone().into());
    }
    let (answer, tries) = context.company.call(&Call {
        request_id: context.request_id,
        function: ANALYZE.id,
        version: ANALYZE.version,
        input: &sent,
    });
    (timed(answer, &request.lines), tries)
}

fn read(input: &Value) -> Result<Request, String> {
    let object = only(input, &["captions", "lines", "from", "to", "language"]).map_err(|bad| bad.0)?;
    let second = |name: &str| {
        object
            .get(name)
            .and_then(Value::as_f64)
            .filter(|t| *t >= 0.0)
            .ok_or_else(|| format!("{name} is a second"))
    };
    let (from, to) = (second("from")?, second("to")?);
    if to <= from || to - from > MOST_SECONDS {
        return Err("a window ends after it starts and is at most 240 seconds".to_owned());
    }
    let language = match object.get("language") {
        None => None,
        Some(value) => Some(
            value
                .as_str()
                .filter(|tag| is_language(tag))
                .ok_or("language is not a language tag")?,
        ),
    };
    Ok(Request {
        lines: lines(object)?,
        from,
        to,
        language: language.map(str::to_owned),
    })
}

fn lines(object: &Map<String, Value>) -> Result<Vec<Line>, String> {
    match (object.get("captions"), object.get("lines")) {
        (Some(Value::String(text)), None) => Ok(parse_captions(text)?.lines),
        // a line longer than the door takes is shortened for the model alone, so any length is read here
        (None, Some(lines)) => Ok(lines_of(Some(lines), usize::MAX).map_err(|bad| bad.0)?),
        _ => Err("give captions, the text of a caption file, or lines, not both".to_owned()),
    }
}

/// The lines that lie wholly inside the window: one that crosses its edge would carry words from outside it.
fn cut(request: &Request) -> Result<Vec<Line>, String> {
    let excerpt: Vec<Line> = request
        .lines
        .iter()
        .filter(|line| line.from >= request.from && line.to <= request.to)
        .map(|line| Line {
            text: shortened(&line.text),
            ..line.clone()
        })
        .collect();
    match excerpt.len() {
        0 => Err("no caption line lies wholly inside the window".to_owned()),
        n if n > MOST_LINES => Err(format!(
            "the window holds {n} lines and the limit is {MOST_LINES}: take a shorter window"
        )),
        _ => Ok(excerpt),
    }
}

fn shortened(text: &str) -> String {
    text.chars().take(MOST_LINE).collect()
}

/// Each moment with the times of the lines it names, from the captions kept here.
fn timed(answer: Answer, lines: &[Line]) -> Answer {
    let Answer::Ok {
        mut output,
        charged,
        replayed,
    } = answer
    else {
        return answer;
    };
    let Some(moments) = output.get_mut("moments").and_then(Value::as_array_mut) else {
        return Answer::no(Why::BadOutput);
    };
    for moment in moments {
        let line = |name: &str| {
            let n = moment.get(name)?.as_u64()?;
            lines.iter().find(|line| line.n == n)
        };
        let (Some(first), Some(last)) = (line("first"), line("last")) else {
            return Answer::no(Why::BadOutput);
        };
        let (from, to) = (first.from, last.to);
        if let Some(object) = moment.as_object_mut() {
            object.insert("from".to_owned(), from.into());
            object.insert("to".to_owned(), to.into());
        }
    }
    Answer::Ok {
        output,
        charged,
        replayed,
    }
}
