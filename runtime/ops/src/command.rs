//! The provider behind its gateway's one command (ADR-190, ADR-249): Rust Ops asks `uwu-provider`, which alone holds the
//! provider's keys, through one signed request per command.
//!
//! A command is a version 1 JSON body, signed with Ed25519 over its purpose, its moment and its bytes; the door reads
//! the same fixtures this crate's tests send (`tests/contract/hosting`), so a word renamed in one program turns the
//! other's tests red. Its answers are read as strictly as it reads commands: a field neither side names, a version
//! other than 1 or an answer that is not exactly one of the door's makes the answer unread.
//!
//! How an order ends, in the port's words: a readable 200 is the door's own answer (its `unknown` is `Lost`), and
//! `Refused` is only ever the provider's no, in it; a redirect or a 4xx is `TurnedDown`, since the door answers those
//! before its receipt records the order and whatever stands in front of it never reached it; a request that never
//! connected, or whose TLS failed before a byte of it was written, is `TurnedDown`; anything else (a 5xx, another
//! status, an unread 200, a connection that broke after the request was sent, a timeout past the connect) is `Lost`,
//! and the controller sends nothing again before it knows more. A lookup is `Unreachable` unless its answer is a
//! readable 200. So is the ask about a command whose answer was lost, answered in an order's words: that it was turned
//! down is read only from `never-sent`, the one reason that says the command never left the door: any other read so
//! could send a wipe a second time.
//!
//! The request itself is `uwu_protocol::DoorClient`'s, the agent's too.

use std::fmt;

use serde::{Deserialize, Deserializer, Serialize};
use uwu_protocol::{DoorClient, Endpoint, Reply, RequestKey, HOSTING};

use crate::clock::{At, OnController};
use crate::http_date;
use crate::provider::{Answer, Lookup, Provider, ProviderRef, Unreachable};
use crate::state::{AllocationId, Intent, ServerStatus};

const USER_AGENT: &str = concat!("uwu-ops/", env!("CARGO_PKG_VERSION"));
/// Why a command was not made when no door could be reached, beside the door's own words.
const NOT_REACHED: &str = "not-reached";
/// Half the door's minute (`uwu_protocol::MOMENT_WINDOW_MS`): clocks farther apart hold every command back.
const SKEW_MAX_MS: u64 = 30_000;
/// An answer slower than this says too little of when the door read its clock.
const ROUND_TRIP_MAX_MS: u64 = 5_000;
/// A `Date` names a second.
const SECOND_MS: u64 = 1_000;
/// The longest provider's reference the journal keeps (`ops_intents.provider_ref`, migration `0033`).
const REFERENCE_MAX: usize = 200;
/// `2027-01-31`.
const DAY_LENGTH: usize = 10;

/// The hosting command's provider (the `Provider` port over the gateway's door): one signed request per
/// command, on a connection of its own, its moment read from the clock it was given.
pub struct CommandProvider {
    door: DoorClient,
    clock: Box<dyn Fn() -> At<OnController>>,
}

impl fmt::Debug for CommandProvider {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("CommandProvider")
            .field("door", &self.door)
            .finish_non_exhaustive()
    }
}

impl CommandProvider {
    /// Commands signed at the moment this machine's clock reads.
    pub fn new(endpoint: Endpoint, key: RequestKey) -> Self {
        Self::with_clock(endpoint, key, At::now)
    }

    /// Commands signed at the moment `clock` reads: the simulation's clock, or a fixture's moment.
    pub fn with_clock(endpoint: Endpoint, key: RequestKey, clock: impl Fn() -> At<OnController> + 'static) -> Self {
        CommandProvider {
            door: DoorClient::new(&endpoint, HOSTING, key, USER_AGENT),
            clock: Box::new(clock),
        }
    }

    /// How far the door's clock is from the one commands are signed with: one GET of the door's path, unsigned and
    /// without a body, which the door answers without acting, read against the `Date` its answer carries.
    pub fn clock_skew(&self) -> Skew {
        let sent = (self.clock)();
        let date = self.door.date();
        let answered = (self.clock)();
        match date.as_deref().and_then(http_date::parse) {
            Some(door_second) if answered.since(sent) <= ROUND_TRIP_MAX_MS => skew(sent, answered, door_second),
            _ => Skew::Unread,
        }
    }

    /// Sends one signed command and says what came of it.
    fn exchange(&self, body: &[u8]) -> Reply {
        self.door.post((self.clock)().ms(), body)
    }
}

impl Provider for CommandProvider {
    fn lookup(&mut self, allocation: &AllocationId) -> Result<Lookup, Unreachable> {
        let command = LookupCommand {
            v: 1,
            command: "lookup",
            allocation: &allocation.0,
        };
        match self.exchange(&encode(&command)) {
            Reply::Read(answer) => read_lookup(&answer).ok_or(Unreachable),
            Reply::Unsent | Reply::Status(_) | Reply::Silent => Err(Unreachable),
        }
    }

    fn send(&mut self, intent: &Intent) -> Answer {
        match self.exchange(&encode(&OrderCommand::of(intent.kind.as_str(), intent))) {
            Reply::Unsent => Answer::TurnedDown(NOT_REACHED.into()),
            Reply::Read(answer) => read_order(&answer, is_why).unwrap_or(Answer::Lost),
            // a redirect or a 4xx comes before the door's receipt records the order, or from whatever stands before it
            Reply::Status(status) if (300..500).contains(&status) => Answer::TurnedDown(format!("http-{status}")),
            // the door answers every order it read with a 200: anything else may follow the provider's call
            Reply::Status(_) | Reply::Silent => Answer::Lost,
        }
    }

    fn outcome(&mut self, command: &Intent) -> Result<Answer, Unreachable> {
        match self.exchange(&encode(&OutcomeCommand::of(command))) {
            Reply::Read(answer) => read_order(&answer, is_outcome).ok_or(Unreachable),
            Reply::Unsent | Reply::Status(_) | Reply::Silent => Err(Unreachable),
        }
    }
}

/// How far the door's clock is from this provider's, the door's less this one's: a command's moment must be within a
/// minute of the door's (`uwu_protocol::MOMENT_WINDOW_MS`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Skew {
    /// Thirty seconds apart or less: a command signed now is well inside the door's minute.
    Within { ms: i64 },
    /// Farther apart: commands would be turned away, or come near the edge of the door's minute.
    Beyond { ms: i64 },
    /// No answer, no `Date` in the door's form, or an answer too slow to say.
    Unread,
}

#[derive(Serialize)]
struct LookupCommand<'a> {
    v: u8,
    command: &'static str,
    allocation: &'a str,
}

#[derive(Serialize)]
struct OrderCommand<'a> {
    v: u8,
    command: &'static str,
    allocation: &'a str,
    generation: u64,
    attempt: u32,
}

impl<'a> OrderCommand<'a> {
    fn of(command: &'static str, intent: &'a Intent) -> Self {
        OrderCommand {
            v: 1,
            command,
            allocation: &intent.allocation.0,
            generation: intent.generation.0,
            attempt: intent.attempt,
        }
    }
}

/// The question what became of a command, which it names by its kind.
#[derive(Serialize)]
struct OutcomeCommand<'a> {
    v: u8,
    command: &'static str,
    kind: &'static str,
    allocation: &'a str,
    generation: u64,
    attempt: u32,
}

impl<'a> OutcomeCommand<'a> {
    fn of(intent: &'a Intent) -> Self {
        OutcomeCommand {
            v: 1,
            command: "outcome",
            kind: intent.kind.as_str(),
            allocation: &intent.allocation.0,
            generation: intent.generation.0,
            attempt: intent.attempt,
        }
    }
}

/// A command's body: serde writes the fields in their declared order, which is the door's fixtures' order.
fn encode(command: &impl Serialize) -> Vec<u8> {
    serde_json::to_vec(command).unwrap_or_default()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct OrderAnswer {
    v: u64,
    answer: OrderWord,
    reference: Option<String>,
    why: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
enum OrderWord {
    Accepted,
    Refused,
    TurnedDown,
    Unknown,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LookupAnswer {
    v: u64,
    lookup: LookupWord,
    reference: Option<String>,
    status: Option<StatusWord>,
    /// Not there, or there as a day or as null: a server's answer always says, and no other answer may.
    #[serde(rename = "endsOn", default, deserialize_with = "present")]
    ends_on: Option<Option<String>>,
}

/// A field that is there, as null or as its value, told apart from one that is not there at all (`default`).
fn present<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(deserializer).map(Some)
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum LookupWord {
    Nothing,
    Gone,
    Server,
    Several,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
enum StatusWord {
    Provisioning,
    Running,
    Stopped,
    NeedsAction,
    Failed,
    Unknown,
}

impl From<StatusWord> for ServerStatus {
    fn from(word: StatusWord) -> Self {
        match word {
            StatusWord::Provisioning => ServerStatus::Provisioning,
            StatusWord::Running => ServerStatus::Running,
            StatusWord::Stopped => ServerStatus::Stopped,
            StatusWord::NeedsAction => ServerStatus::NeedsAction,
            StatusWord::Failed => ServerStatus::Failed,
            StatusWord::Unknown => ServerStatus::Unknown,
        }
    }
}

/// The door's second, at its middle, against the middle of the round trip that read it.
fn skew(sent: At<OnController>, answered: At<OnController>, door_second: u64) -> Skew {
    let here = sent.after(answered.since(sent) / 2).ms();
    let ms = i128::from(door_second) + i128::from(SECOND_MS / 2) - i128::from(here);
    let ms = i64::try_from(ms).unwrap_or(if ms < 0 { i64::MIN } else { i64::MAX });
    if ms.unsigned_abs() <= SKEW_MAX_MS {
        Skew::Within { ms }
    } else {
        Skew::Beyond { ms }
    }
}

/// An order's answer, its refusal one whose reason `refuses`, or None when the body is not exactly one of the door's.
fn read_order(body: &[u8], turns_down: impl FnOnce(&str) -> bool) -> Option<Answer> {
    let answer: OrderAnswer = serde_json::from_slice(body).ok()?;
    if answer.v != 1 {
        return None;
    }
    match (answer.answer, answer.reference, answer.why) {
        (OrderWord::Accepted, Some(reference), None) if is_reference(&reference) => {
            Some(Answer::Accepted(ProviderRef(reference)))
        }
        (OrderWord::Refused, None, None) => Some(Answer::Refused),
        (OrderWord::TurnedDown, None, Some(why)) if turns_down(&why) => Some(Answer::TurnedDown(why)),
        (OrderWord::Unknown, None, None) => Some(Answer::Lost),
        _ => None,
    }
}

/// A lookup's answer, or None when the body is not exactly one of the door's.
fn read_lookup(body: &[u8]) -> Option<Lookup> {
    let answer: LookupAnswer = serde_json::from_slice(body).ok()?;
    if answer.v != 1 {
        return None;
    }
    match (answer.lookup, answer.reference, answer.status, answer.ends_on) {
        (LookupWord::Nothing, None, None, None) => Some(Lookup::Nothing),
        (LookupWord::Gone, None, None, None) => Some(Lookup::Gone),
        (LookupWord::Server, Some(reference), Some(status), Some(ends_on))
            if is_reference(&reference) && ends_on.as_deref().is_none_or(is_day) =>
        {
            Some(Lookup::Server {
                reference: ProviderRef(reference),
                status: status.into(),
                ending: ends_on.is_some(),
            })
        }
        (LookupWord::Several, None, None, None) => Some(Lookup::Several),
        _ => None,
    }
}

/// A provider's id as the journal and the logs carry it: Contabo's number, or a name of letters, digits, dots and
/// hyphens as OVH gives its servers. No path, no space, no markup.
fn is_reference(text: &str) -> bool {
    (1..=REFERENCE_MAX).contains(&text.len())
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-'))
}

/// A day as the door writes one, `yyyy-mm-dd`, that the calendar has: no time and no zone after it. Rust Ops reads that
/// the provider ends the server and leaves which day to the door's log and the provider's panel.
fn is_day(text: &str) -> bool {
    if text.len() != DAY_LENGTH || !text.is_ascii() || &text[4..5] != "-" || &text[7..8] != "-" {
        return false;
    }
    let (Some(year), Some(month), Some(day)) = (
        http_date::digits(&text[0..4]),
        http_date::digits(&text[5..7]),
        http_date::digits(&text[8..10]),
    ) else {
        return false;
    };
    let month = usize::try_from(month).unwrap_or(0);
    (1..=12).contains(&month) && (1..=http_date::days_in(year, month)).contains(&day)
}

/// The one reason that says what became of a command: it never left and never will. Any other is of the question itself,
/// which leaves the command as unknown as it was.
fn is_outcome(why: &str) -> bool {
    why == "never-sent"
}

/// Why the door turned a command down, in its own words (`Refusal` in `runtime/provider/src/wire.rs`): lowercase words
/// joined by hyphens. Rust Ops treats every one alike and says it in its log, so a reason the door adds later reads the
/// same.
fn is_why(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_lowercase() || byte == b'-')
}
