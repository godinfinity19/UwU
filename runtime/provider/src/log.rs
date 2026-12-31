//! The gateway's log: one JSON line a thing. No line holds a key, a token or what a server is prepared with.

use std::io::{self, Write};
use std::sync::{Mutex, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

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

#[derive(Serialize)]
struct Stamped<'a> {
    at: u64,
    #[serde(flatten)]
    line: &'a Line<'a>,
}

pub struct Log(Mutex<Box<dyn Write + Send>>);

impl Log {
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

const HIDDEN: &str = "[hidden]";
const HEX_HIDDEN_FROM: usize = 16;
const BASE64_HIDDEN_FROM: usize = 24;

/// `text` without what looks like a token or a sign-in, whole or cut short: a provider may repeat what it was sent in
/// the reason it gives.
pub fn hidden(text: &str) -> String {
    let is_letter = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/');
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

/// A word of 24 letters or more, or one with 16 hexadecimal digits in a row.
fn is_secret(word: &str) -> bool {
    let mut run = 0;
    word.len() >= BASE64_HIDDEN_FROM
        || word.bytes().any(|byte| {
            run = if matches!(byte, b'0'..=b'9' | b'a'..=b'f') {
                run + 1
            } else {
                0
            };
            run >= HEX_HIDDEN_FROM
        })
}
