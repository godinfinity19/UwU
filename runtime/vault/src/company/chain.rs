//! What is sent again, and under which id. The first try carries the caller's `requestId`. A try that needs a new id
//! takes one made from the caller's id and the number of the try, never a random one: a restart or a repeat walks the
//! same chain, finds what the door already recorded and pays once, so nothing has to be stored here.

use std::time::Duration;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use uwu_protocol::base64url;

use super::{Call, Clock, Door, Reply};
use crate::answer::{Answer, Why};
use crate::secret::Token;

/// How long one call may take in all, waits included.
const PATIENCE_MS: u64 = 150 * 1000;
const AFTER_FAILED: [u64; 2] = [1, 4];
const AFTER_BAD_OUTPUT: [u64; 1] = [1];
const AFTER_SILENCE: [u64; 2] = [2, 6];
const WHILE_IN_PROGRESS: [u64; 4] = [5, 10, 20, 30];

/// The id of the call's `number`th try, the first being the caller's own.
pub(super) fn try_id(request_id: &str, number: usize) -> String {
    if number <= 1 {
        return request_id.to_owned();
    }
    base64url(&Sha256::digest(
        format!("uwu-vault/retry\n{request_id}\n{number}").as_bytes(),
    ))
}

#[derive(Default)]
struct Spent {
    failed: usize,
    bad_output: usize,
    silence: usize,
    in_progress: usize,
}

impl Spent {
    /// The wait before another try of this kind, or `None` when there is none.
    fn next(&mut self, why: Why) -> Option<u64> {
        let (used, waits): (&mut usize, &[u64]) = match why {
            Why::Failed => (&mut self.failed, &AFTER_FAILED),
            Why::BadOutput => (&mut self.bad_output, &AFTER_BAD_OUTPUT),
            Why::Unavailable => (&mut self.silence, &AFTER_SILENCE),
            // asked again as long as the patience lasts, the longest wait repeating
            Why::InProgress => {
                let wait = WHILE_IN_PROGRESS[self.in_progress.min(WHILE_IN_PROGRESS.len() - 1)];
                self.in_progress += 1;
                return Some(wait);
            }
            _ => return None,
        };
        let wait = waits.get(*used).copied();
        *used += 1;
        wait
    }

    /// The ids spent so far: only an answer the door recorded for good spends one.
    fn ids(&self) -> usize {
        self.failed + self.bad_output
    }
}

pub(super) fn run(door: &dyn Door, clock: &dyn Clock, token: &Token, call: &Call<'_>) -> (Answer, u32) {
    let started = clock.now_ms();
    let mut spent = Spent::default();
    let mut tries = 0;
    loop {
        let id = try_id(call.request_id, spent.ids() + 1);
        let body = json!({ "requestId": id, "fn": call.function, "version": call.version, "input": call.input });
        let within = Duration::from_millis(PATIENCE_MS.saturating_sub(clock.now_ms() - started).max(1000));
        let answer = read(door.post(token, body.to_string().as_bytes(), within));
        tries += 1;
        let Answer::No { why, .. } = answer else {
            return (answer, tries);
        };
        let Some(wait) = spent.next(why) else {
            return (answer, tries);
        };
        if clock.now_ms() - started + wait * 1000 >= PATIENCE_MS {
            return (answer, tries);
        }
        clock.sleep(Duration::from_secs(wait));
    }
}

/// The door's answer in this program's words; anything it does not say is a door that could not be reached.
fn read(reply: Reply) -> Answer {
    let unread = Answer::no(Why::Unavailable);
    let Reply::Answered { status, body } = reply else {
        return unread;
    };
    let Ok(body) = serde_json::from_slice::<Value>(&body) else {
        return unread;
    };
    match body["ok"].as_bool() {
        Some(true) if status == 200 && !body["output"].is_null() => Answer::Ok {
            output: body["output"].clone(),
            charged: body["charged"].as_u64().unwrap_or(0),
            replayed: body["replayed"].as_bool().unwrap_or(false),
        },
        Some(false) => body["why"].as_str().and_then(Why::from_door).map_or(unread, Answer::no),
        _ => unread,
    }
}
