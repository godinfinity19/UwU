//! The program's log: one JSON line a thing. No line holds an input, an answer, the token, the key or a caller's id.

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
        company: bool,
    },
    /// Something handed to the program that it will not run with, and why, never its value.
    Refused { what: &'static str, why: &'static str },
    Call {
        /// The function's id, from the registry: a caller's own word for it is never written.
        #[serde(rename = "fn")]
        function: &'static str,
        version: u64,
        outcome: &'static str,
        ms: u64,
        tries: u32,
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

    /// Written whole and flushed; a log that cannot be written stops no call.
    pub fn write(&self, line: &Line<'_>) {
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |since| u64::try_from(since.as_millis()).unwrap_or(u64::MAX));
        let Ok(mut bytes) = serde_json::to_vec(&Stamped { at, line }) else {
            return;
        };
        bytes.push(b'\n');
        let mut out = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let _: io::Result<()> = out.write_all(&bytes).and_then(|()| out.flush());
    }
}
