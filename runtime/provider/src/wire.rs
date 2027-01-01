//! The commands Rust Ops sends and what it is answered (ADR-190, ADR-249): version 1 JSON, read as strictly as it is
//! written. A command names an allocation and never an organisation, a price or a server of the provider's: what is
//! ordered is what the database holds for that allocation, and which server is ended is what the provider says.

use std::fmt;

use serde::{Deserialize, Serialize};

use crate::Day;

/// The longest command is under 200 bytes.
pub const MOST_BODY: usize = 2_048;
/// The largest whole number every reader of the wire holds exactly.
const GENERATION_MAX: i64 = 9_007_199_254_740_991;
/// The highest number a try of one command may have, the same as in the journal.
const ATTEMPT_MAX: i32 = 20;
/// The longest id or product name that may travel on this wire.
const REFERENCE_MAX: usize = 200;
/// The only version of the wire so far. A command that says another is not taken.
const VERSION: u8 = 1;

/// The place of one server in the database: its id, a lowercase UUID.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Allocation(String);

impl Allocation {
    /// Takes an id only in the spelling the database gives it, so one server never goes by two names here.
    pub fn parse(text: &str) -> Option<Self> {
        is_uuid(text).then(|| Allocation(text.to_owned()))
    }

    /// The id as text, for the database and for a log line.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// An id is no secret: people search the logs and the mails by it.
impl fmt::Display for Allocation {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// An id that comes inside a message or a line of the record is checked as it is read, so nothing later has to doubt
/// it.
impl TryFrom<String> for Allocation {
    type Error = &'static str;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        Allocation::parse(&text).ok_or("an allocation is a lowercase UUID")
    }
}

/// The same id on its way out, into an answer or a line of the record.
impl From<Allocation> for String {
    fn from(allocation: Allocation) -> Self {
        allocation.0
    }
}

/// 36 characters, lowercase, with the hyphens in their four places: what an id of our database looks like.
fn is_uuid(text: &str) -> bool {
    text.len() == 36
        && text.bytes().enumerate().all(|(at, byte)| match at {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => matches!(byte, b'0'..=b'9' | b'a'..=b'f'),
        })
}

/// Whether `text` can name a server of a provider's on this wire: 1 to 200 letters, digits, dots and hyphens.
pub fn is_reference(text: &str) -> bool {
    let plain = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-');
    (1..=REFERENCE_MAX).contains(&text.len()) && text.bytes().all(plain)
}

/// The three things that cost money or data: ordering a server, ending one, wiping one.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Create,
    Cancel,
    Reinstall,
}

impl Kind {
    /// The word that Rust Ops, the database and the logs all use for it.
    pub fn word(self) -> &'static str {
        match self {
            Kind::Create => "create",
            Kind::Cancel => "cancel",
            Kind::Reinstall => "reinstall",
        }
    }

    /// The kind this word names, as the database spells it.
    pub fn parse(word: &str) -> Option<Self> {
        [Kind::Create, Kind::Cancel, Kind::Reinstall]
            .into_iter()
            .find(|kind| kind.word() == word)
    }
}

/// One command that changes something, as the journal reserved it.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Order {
    pub kind: Kind,
    pub allocation: Allocation,
    pub generation: i64,
    pub attempt: i32,
}

/// One command in one short line, which is how a person follows one attempt from the record into the logs.
impl fmt::Display for Order {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let Order {
            kind,
            allocation,
            generation,
            attempt,
        } = self;
        write!(f, "{allocation}:{generation}:{}#{attempt}", kind.word())
    }
}

/// Everything that Rust Ops can ask of the gateway. Two of the three only look.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Command {
    /// What stands at the provider under an allocation.
    Lookup(Allocation),
    /// Order it, end it or wipe it.
    Send(Order),
    /// What became of a command whose answer was lost.
    Outcome(Order),
}

/// A command as it is written in the message, before its version and its numbers were checked.
#[derive(Deserialize)]
#[serde(tag = "command", rename_all = "lowercase", deny_unknown_fields)]
enum Written {
    Lookup {
        v: u8,
        allocation: Allocation,
    },
    Create(Sent),
    Cancel(Sent),
    Reinstall(Sent),
    Outcome {
        v: u8,
        kind: Kind,
        allocation: Allocation,
        generation: i64,
        attempt: i32,
    },
}

/// What an order, an end and a wipe all say of themselves: which server's place, in which of its lives, and which
/// try.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Sent {
    v: u8,
    allocation: Allocation,
    generation: i64,
    attempt: i32,
}

/// The command `body` holds, or none when it is not one of version 1.
pub fn parse(body: &[u8]) -> Option<Command> {
    let order = |kind, sent: Sent| {
        let order = Order {
            kind,
            allocation: sent.allocation,
            generation: sent.generation,
            attempt: sent.attempt,
        };
        let counted = (1..=GENERATION_MAX).contains(&order.generation) && (1..=ATTEMPT_MAX).contains(&order.attempt);
        (sent.v == VERSION && counted).then_some(order)
    };
    match serde_json::from_slice(body).ok()? {
        Written::Lookup { v, allocation } => (v == VERSION).then_some(Command::Lookup(allocation)),
        Written::Create(sent) => order(Kind::Create, sent).map(Command::Send),
        Written::Cancel(sent) => order(Kind::Cancel, sent).map(Command::Send),
        Written::Reinstall(sent) => order(Kind::Reinstall, sent).map(Command::Send),
        Written::Outcome {
            v,
            kind,
            allocation,
            generation,
            attempt,
        } => order(
            kind,
            Sent {
                v,
                allocation,
                generation,
                attempt,
            },
        )
        .map(Command::Outcome),
    }
}

/// Why a command was turned down before it left for the provider. None of it happened, and its attempt is still free.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The journal holds no such reservation, or no longer.
    Unreserved,
    /// The allocation went on to another generation.
    Stale,
    /// Nobody asked for it: the database holds no such wish.
    Unwanted,
    /// Not until a person says so again.
    Held,
    /// The allocation's server is there already.
    HasAddress,
    /// No server was ordered for the allocation, or the provider has it no more.
    NoServer,
    /// Past what the database or this gateway may order, end or wipe.
    Ceiling,
    /// Not a product, a region or a price this gateway orders.
    Terms,
    /// The provider's server is not the one that was ordered.
    Mismatch,
    /// A server this gateway never touches.
    Protected,
    /// No wipe is allowed.
    WipesOff,
    /// Lost on its way before anything was sent.
    NeverSent,
    /// Nothing was sent, since the provider could not be asked first.
    ProviderUnreachable,
    /// The gateway's own record cannot be written, so nothing is sent.
    Unrecorded,
}

impl Refusal {
    /// Every refusal there is, so that the tests can go through them and miss none.
    pub const ALL: [Refusal; 14] = [
        Refusal::Unreserved,
        Refusal::Stale,
        Refusal::Unwanted,
        Refusal::Held,
        Refusal::HasAddress,
        Refusal::NoServer,
        Refusal::Ceiling,
        Refusal::Terms,
        Refusal::Mismatch,
        Refusal::Protected,
        Refusal::WipesOff,
        Refusal::NeverSent,
        Refusal::ProviderUnreachable,
        Refusal::Unrecorded,
    ];

    /// The word Rust Ops is answered with and the logs show, for whoever asks why nothing was ordered.
    pub fn word(self) -> &'static str {
        match self {
            Refusal::Unreserved => "unreserved",
            Refusal::Stale => "stale",
            Refusal::Unwanted => "unwanted",
            Refusal::Held => "held",
            Refusal::HasAddress => "has-address",
            Refusal::NoServer => "no-server",
            Refusal::Ceiling => "ceiling",
            Refusal::Terms => "terms",
            Refusal::Mismatch => "mismatch",
            Refusal::Protected => "protected",
            Refusal::WipesOff => "wipes-off",
            Refusal::NeverSent => "never-sent",
            Refusal::ProviderUnreachable => "provider-unreachable",
            Refusal::Unrecorded => "unrecorded",
        }
    }
}

/// What a command that changes something is answered, and an ask about one.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Answer {
    /// It happened, to the provider's server of this id.
    Accepted(String),
    /// It did nothing, and this attempt of it is spent: the provider said no to it, or a person found so.
    Refused,
    /// It never left, and the same attempt may be asked for again.
    TurnedDown(Refusal),
    /// It may have happened: nothing is sent again until it is known.
    Unknown,
}

/// What stands at the provider under an allocation.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Seen {
    /// Nothing by its name, and nothing was ever ordered for it.
    Nothing,
    /// A server was ordered, and the provider has it no more.
    Gone,
    Several,
    Server {
        reference: String,
        status: Status,
        ends_on: Option<Day>,
    },
}

/// How a server is doing, in our words, whichever provider it stands at.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Provisioning,
    Running,
    Stopped,
    NeedsAction,
    Failed,
    Unknown,
}

/// The reply to a command that changes something, as it is written to Rust Ops.
#[derive(Serialize)]
struct AnswerBody<'a> {
    v: u8,
    answer: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    reference: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    why: Option<&'static str>,
}

/// The reply to a look that found no single server.
#[derive(Serialize)]
struct SeenBody {
    v: u8,
    lookup: &'static str,
}

/// The reply to a look that found the server: its id, how it is doing, and the day it ends if it was ended.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerBody<'a> {
    v: u8,
    lookup: &'static str,
    reference: &'a str,
    status: Status,
    ends_on: Option<&'a str>,
}

impl Answer {
    /// The reply as Rust Ops reads it. Its spelling is fixed by examples that both programs are tested against.
    pub fn body(&self) -> String {
        let (answer, reference, why) = match self {
            Answer::Accepted(reference) => ("accepted", Some(reference.as_str()), None),
            Answer::Refused => ("refused", None, None),
            Answer::TurnedDown(refusal) => ("turned-down", None, Some(refusal.word())),
            Answer::Unknown => ("unknown", None, None),
        };
        json(&AnswerBody {
            v: VERSION,
            answer,
            reference,
            why,
        })
    }
}

impl Seen {
    /// What was found, as Rust Ops reads it, in the same fixed spelling.
    pub fn body(&self) -> String {
        let word = |lookup| json(&SeenBody { v: VERSION, lookup });
        match self {
            Seen::Nothing => word("nothing"),
            Seen::Gone => word("gone"),
            Seen::Several => word("several"),
            Seen::Server {
                reference,
                status,
                ends_on,
            } => json(&ServerBody {
                v: VERSION,
                lookup: "server",
                reference,
                status: *status,
                ends_on: ends_on.as_ref().map(Day::as_str),
            }),
        }
    }
}

/// These bodies are words, numbers and nulls, which JSON always holds; an empty body would be read as no answer.
fn json(body: &impl Serialize) -> String {
    serde_json::to_string(body).unwrap_or_default()
}
