//! The gateway's log: one JSON line a thing. No line holds a key, a token or what a server is prepared with.

use std::io::{self, Write};
use std::sync::{Mutex, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

/// Everything the gateway ever logs. Whatever is not one of these lines does not get into the log.
#[derive(Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum Line<'a> {
    Started {
        version: &'static str,
        listening: &'a str,
        /// What the gateway's own record holds; the way out keeps none.
        #[serde(skip_serializing_if = "Option::is_none")]
        lines: Option<u64>,
    },
    /// Something handed to the program that it will not run with, and why, never its value.
    Refused { what: &'a str, why: &'a str },
    /// A request the door did not take a command from.
    Turned { status: u16, why: &'a str },
    /// A way out of the machine that was asked for and not opened.
    Shut { to: &'a str, why: &'a str },
    /// A command and what it was answered.
    Command {
        command: &'a str,
        allocation: &'a str,
        #[serde(skip_serializing_if = "Option::is_none")]
        generation: Option<i64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        attempt: Option<i32>,
        answer: &'a str,
        ms: u64,
    },
    /// Something on the way of a command that a person may have to know.
    Trouble {
        at: &'a str,
        allocation: &'a str,
        why: &'a str,
    },
}

/// A line with the moment it was written.
#[derive(Serialize)]
struct Stamped<'a> {
    at: u64,
    #[serde(flatten)]
    line: &'a Line<'a>,
}

/// Where the lines go: standard output, which the server keeps in its journal. They are written one at a time.
pub struct Log(Mutex<Box<dyn Write + Send>>);

impl Log {
    /// Logs to `out`. The tests hand in a place they can read back.
    pub fn new(out: impl Write + Send + 'static) -> Self {
        Log(Mutex::new(Box::new(out)))
    }

    /// Written whole and flushed; a log that cannot be written stops no command.
    pub fn write(&self, line: &Line<'_>) {
        let at = now_ms();
        let Ok(mut bytes) = serde_json::to_vec(&Stamped { at, line }) else {
            return;
        };
        bytes.push(b'\n');
        let mut out = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let _: io::Result<()> = out.write_all(&bytes).and_then(|()| out.flush());
    }
}

/// Milliseconds since 1970.
pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| u64::try_from(since.as_millis()).unwrap_or(u64::MAX))
}

/// What stands in a line where something looked like a key.
const HIDDEN: &str = "[hidden]";
/// A shorter word, and a shorter run of hexadecimal digits, is too short to be a key of anybody's.
const TOKEN_HIDDEN_FROM: usize = 24;
/// From this many digits of hexadecimal in a row on, a word is taken for a key.
const HEX_HIDDEN_FROM: usize = 16;

/// `text` without what looks like a token or a sign-in, whole or cut short: a provider may repeat what it was sent in
/// the reason it gives.
pub fn hidden(text: &str) -> String {
    let is_letter = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/' | b'-' | b'_' | b'.');
    let mut shown = String::with_capacity(text.len());
    let mut rest = text;
    while !rest.is_empty() {
        let word = rest.bytes().take_while(|byte| is_letter(*byte)).count();
        if word == 0 {
            let next = rest.char_indices().nth(1).map_or(rest.len(), |(at, _)| at);
            shown.push_str(&rest[..next]);
            rest = &rest[next..];
            continue;
        }
        shown.push_str(if is_secret(&rest[..word]) {
            HIDDEN
        } else {
            &rest[..word]
        });
        rest = &rest[word..];
    }
    shown
}

/// Whether `word` is shaped like a key: a part of it between two signs of a token is long or has many hexadecimal digits
/// in a row, or the whole of it is long and made as random letters are. A server's name, an id and an address are long too,
/// and are neither.
fn is_secret(word: &str) -> bool {
    let has = |kind: fn(&u8) -> bool| word.bytes().any(|byte| kind(&byte));
    let is_random = has(u8::is_ascii_uppercase) && has(u8::is_ascii_lowercase) && has(u8::is_ascii_digit);
    (word.len() >= TOKEN_HIDDEN_FROM && is_random) || word.split(['-', '_', '.']).any(is_long)
}

/// Whether one part of a word is long enough to be a key by itself.
fn is_long(part: &str) -> bool {
    let is_hex = |byte: &u8| matches!(byte, b'0'..=b'9' | b'a'..=b'f');
    part.len() >= TOKEN_HIDDEN_FROM
        || part
            .as_bytes()
            .windows(HEX_HIDDEN_FROM)
            .any(|run| run.iter().all(is_hex))
}
