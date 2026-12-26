//! Every answer there is, in the words of the company's door (`tests/contract/door.json`) with two of this program's
//! own, and what a caller may do about each: this is the one table of that policy.

use serde_json::{json, Value};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Why {
    Malformed,
    NotAConsumer,
    Quota,
    NoRight,
    Revoked,
    Expired,
    Disabled,
    UnknownFunction,
    Conflict,
    InProgress,
    Unresolved,
    Forgotten,
    Length,
    TooLarge,
    BadInput,
    TooMany,
    Failed,
    BadOutput,
    Unavailable,
    /// There is no token, or the company refused it.
    NotConnected,
    /// This program is at its bound of callers.
    Busy,
    /// The caller of this program has not its key.
    Unauthorized,
}

/// What may be done with the same call: send it under the same id, under a new one, or not at all.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Again {
    Same,
    New,
    No,
}

impl Again {
    pub fn as_str(self) -> &'static str {
        match self {
            Again::Same => "same",
            Again::New => "new",
            Again::No => "no",
        }
    }
}

/// (the word, its HTTP status, `again`, the wait that helps)
type Row = (&'static str, u16, Again, Option<u64>);

impl Why {
    /// The words the company's door says; the other two are this program's alone.
    const DOOR: [Why; 19] = [
        Why::Malformed,
        Why::NotAConsumer,
        Why::Quota,
        Why::NoRight,
        Why::Revoked,
        Why::Expired,
        Why::Disabled,
        Why::UnknownFunction,
        Why::Conflict,
        Why::InProgress,
        Why::Unresolved,
        Why::Forgotten,
        Why::Length,
        Why::TooLarge,
        Why::BadInput,
        Why::TooMany,
        Why::Failed,
        Why::BadOutput,
        Why::Unavailable,
    ];

    fn row(self) -> Row {
        use Again::{New, No, Same};
        match self {
            Why::Malformed => ("malformed", 400, No, None),
            Why::NotAConsumer => ("not-a-consumer", 401, No, None),
            Why::Quota => ("quota", 402, Same, None),
            Why::NoRight => ("no-right", 403, Same, None),
            Why::Revoked => ("revoked", 403, Same, None),
            Why::Expired => ("expired", 403, Same, None),
            Why::Disabled => ("disabled", 403, Same, None),
            Why::UnknownFunction => ("unknown-function", 404, No, None),
            Why::Conflict => ("conflict", 409, New, None),
            Why::InProgress => ("in-progress", 409, Same, Some(30)),
            Why::Unresolved => ("unresolved", 409, Same, Some(300)),
            Why::Forgotten => ("forgotten", 410, No, None),
            Why::Length => ("length", 411, Same, None),
            Why::TooLarge => ("too-large", 413, No, None),
            Why::BadInput => ("bad-input", 422, No, None),
            Why::TooMany => ("too-many", 429, Same, Some(60)),
            Why::Failed => ("failed", 502, New, Some(60)),
            Why::BadOutput => ("bad-output", 502, New, None),
            Why::Unavailable => ("unavailable", 503, Same, Some(30)),
            Why::NotConnected => ("not-connected", 503, Same, None),
            Why::Busy => ("busy", 429, Same, Some(5)),
            Why::Unauthorized => ("unauthorized", 401, No, None),
        }
    }

    pub fn as_str(self) -> &'static str {
        self.row().0
    }

    pub fn status(self) -> u16 {
        self.row().1
    }

    pub fn again(self) -> Again {
        self.row().2
    }

    pub fn wait_seconds(self) -> Option<u64> {
        self.row().3
    }

    /// The word as the company's door writes it.
    pub fn from_door(word: &str) -> Option<Why> {
        Why::DOOR.into_iter().find(|why| why.as_str() == word)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Answer {
    Ok {
        output: Value,
        charged: u64,
        replayed: bool,
    },
    No {
        why: Why,
        /// A sentence of this program's own, never a caller's words, for a refusal the word alone does not explain.
        detail: Option<String>,
    },
}

impl Answer {
    pub fn no(why: Why) -> Self {
        Answer::No { why, detail: None }
    }

    pub fn bad_input(detail: impl Into<String>) -> Self {
        Answer::No {
            why: Why::BadInput,
            detail: Some(detail.into()),
        }
    }

    /// The word of the log: `ok`, or why not.
    pub fn outcome(&self) -> &'static str {
        match self {
            Answer::Ok { .. } => "ok",
            Answer::No { why, .. } => why.as_str(),
        }
    }

    pub fn status(&self) -> u16 {
        match self {
            Answer::Ok { .. } => 200,
            Answer::No { why, .. } => why.status(),
        }
    }

    pub fn body(&self) -> Value {
        match self {
            Answer::Ok {
                output,
                charged,
                replayed,
            } => json!({ "ok": true, "output": output, "charged": charged, "replayed": replayed }),
            Answer::No { why, detail } => {
                let mut body = json!({ "ok": false, "why": why.as_str(), "again": why.again().as_str() });
                if let Some(object) = body.as_object_mut() {
                    if let Some(seconds) = why.wait_seconds() {
                        object.insert("waitSeconds".to_owned(), seconds.into());
                    }
                    if let Some(detail) = detail {
                        object.insert("detail".to_owned(), detail.clone().into());
                    }
                }
                body
            }
        }
    }
}
