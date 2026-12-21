//! The provider behind the product's private hosting command (ADR-190): Rust Ops asks the product's hosting port,
//! which holds the provider's credentials, through one signed HTTPS request per command.
//!
//! A command is a version 1 JSON body, signed with Ed25519 over its purpose, its moment and its bytes; the door reads
//! the same fixtures this crate's tests send (`tests/contract/hosting`), so a word renamed on one side turns the
//! other's tests red. Its answers are read as strictly as it reads commands: a field neither side names, a version
//! other than 1 or an answer that is not exactly one of the door's makes the answer unread.
//!
//! How an order ends, in the port's words: a readable 200 is the door's own answer (its `unknown` is `Lost`); a
//! redirect or a 4xx is `Refused`, since the door answers those before its receipt records the order and an edge in
//! front of the Worker never reached it; a request that never connected, or whose TLS failed before a byte of it was
//! written, is `Refused`; anything else (a 5xx, another status, an unread 200, a connection that broke after the
//! request was sent, a timeout past the connect) is `Lost`, and the controller sends nothing again without a person.
//! A lookup is `Unreachable` unless its answer is a readable 200.
//!
//! The client takes nothing from its environment: no proxy, no redirect, the host's own TLS roots, one connection per
//! command (a pooled one the door closed would lose an order that never left), and an answer read to 16 KiB at most.

use std::fmt;
use std::io::ErrorKind;
use std::time::Duration;

use ed25519_dalek::{Signer, SigningKey};
use serde::{Deserialize, Deserializer, Serialize};
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
use ureq::Agent;

use crate::clock::{At, OnController};
use crate::http_date;
use crate::provider::{Answer, Lookup, Provider, ProviderRef, Unreachable};
use crate::state::{AllocationId, Intent, ServerStatus};

/// The purpose a command's signature covers ahead of its moment and body (the door's `COMMAND_CONTEXT`).
const CONTEXT: &str = "uwu-ops-hosting/v1";
const TIMESTAMP_HEADER: &str = "x-uwu-ops-timestamp";
const SIGNATURE_HEADER: &str = "x-uwu-ops-signature";
/// Where the door answers on the product's dashboard host.
const DOOR_PATH: &str = "/api/ops/hosting";
/// The door's answers are under 100 bytes.
const ANSWER_MAX_BYTES: u64 = 16 * 1024;
/// A create can take the door four provider calls of ten seconds each (`lib/engines/http.ts`).
const WHOLE_REQUEST: Duration = Duration::from_secs(60);
const CONNECT: Duration = Duration::from_secs(5);
const USER_AGENT: &str = concat!("uwu-ops/", env!("CARGO_PKG_VERSION"));
/// Half the door's minute (`MOMENT_WINDOW_MS`): clocks farther apart hold every command back.
const SKEW_MAX_MS: u64 = 30_000;
/// An answer slower than this says too little of when the door read its clock.
const ROUND_TRIP_MAX_MS: u64 = 5_000;
/// A `Date` names a second.
const SECOND_MS: u64 = 1_000;
/// The longest provider's reference the journal keeps (`ops_intents.provider_ref`, migration `0033`).
const REFERENCE_MAX: usize = 200;
/// `2027-01-31`.
const DAY_LENGTH: usize = 10;
/// RFC 1035's limits on a name and on each of its labels.
const HOST_NAME_MAX: usize = 253;
const LABEL_MAX: usize = 63;
const BASE64URL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// Rust Ops' signing key: the 32-byte Ed25519 seed whose public half the product's Worker holds as `OPS_COMMAND_KEY`.
/// Its `Debug` shows the public half only, and the seed is wiped when the key is dropped.
pub struct CommandKey(SigningKey);

impl CommandKey {
    /// The key whose seed is these 32 bytes (RFC 8032's private key).
    pub fn from_seed(seed: [u8; 32]) -> Self {
        CommandKey(SigningKey::from_bytes(&seed))
    }

    /// The public half, as the Worker's `OPS_COMMAND_KEY` holds it: 32 bytes in base64url without padding.
    pub fn public_base64url(&self) -> String {
        base64url(self.0.verifying_key().as_bytes())
    }

    /// The signature header's value for a command sent at `timestamp` with `body`.
    fn sign(&self, timestamp: &str, body: &[u8]) -> String {
        let mut signed = Vec::with_capacity(CONTEXT.len() + timestamp.len() + 2 + body.len());
        signed.extend_from_slice(CONTEXT.as_bytes());
        signed.push(b'\n');
        signed.extend_from_slice(timestamp.as_bytes());
        signed.push(b'\n');
        signed.extend_from_slice(body);
        base64url(&self.0.sign(&signed).to_bytes())
    }
}

impl fmt::Debug for CommandKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("CommandKey")
            .field("public", &self.public_base64url())
            .finish()
    }
}

/// Where the product's door is: an `https://` origin, or `http://127.0.0.1:<port>` for a door on this machine.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Endpoint {
    origin: String,
}

/// An address that is not a door's origin.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BadEndpoint;

impl fmt::Display for BadEndpoint {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("the door's address is https://host[:port], or http://127.0.0.1:port for a door on this machine")
    }
}

impl std::error::Error for BadEndpoint {}

impl Endpoint {
    /// The door's origin: `https://` and a host name with an optional port, or `http://127.0.0.1:<port>`. Nothing
    /// else, so a command never goes in the clear over a network, and no user, path, query or fragment: the path is
    /// the contract's.
    pub fn parse(text: &str) -> Result<Self, BadEndpoint> {
        let is_origin = if let Some(authority) = text.strip_prefix("https://") {
            match authority.rsplit_once(':') {
                Some((host, port)) => is_host_name(host) && is_port(port),
                None => is_host_name(authority),
            }
        } else {
            text.strip_prefix("http://127.0.0.1:").is_some_and(is_port)
        };
        if is_origin {
            Ok(Endpoint {
                origin: text.to_owned(),
            })
        } else {
            Err(BadEndpoint)
        }
    }
}

/// A DNS name: labels of letters, digits and inner hyphens, 63 characters at most, 253 in all.
fn is_host_name(host: &str) -> bool {
    host.len() <= HOST_NAME_MAX
        && host.split('.').all(|label| {
            (1..=LABEL_MAX).contains(&label.len())
                && label.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
                && !label.starts_with('-')
                && !label.ends_with('-')
        })
}

/// A TCP port in digits, 1 to 65535.
fn is_port(text: &str) -> bool {
    text.bytes().all(|byte| byte.is_ascii_digit()) && text.parse::<u16>().is_ok_and(|port| port > 0)
}

/// The hosting command's provider (the `Provider` port over the product's hosting door): one signed request per
/// command, on a connection of its own, its moment read from the clock it was given.
pub struct CommandProvider {
    door: String,
    key: CommandKey,
    agent: Agent,
    clock: Box<dyn Fn() -> At<OnController>>,
}

impl fmt::Debug for CommandProvider {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("CommandProvider")
            .field("door", &self.door)
            .field("key", &self.key)
            .finish_non_exhaustive()
    }
}

impl CommandProvider {
    /// Commands signed at the moment this machine's clock reads.
    pub fn new(endpoint: Endpoint, key: CommandKey) -> Self {
        Self::with_clock(endpoint, key, At::now)
    }

    /// Commands signed at the moment `clock` reads: the simulation's clock, or a fixture's moment.
    pub fn with_clock(endpoint: Endpoint, key: CommandKey, clock: impl Fn() -> At<OnController> + 'static) -> Self {
        CommandProvider {
            door: format!("{}{DOOR_PATH}", endpoint.origin),
            key,
            agent: agent(),
            clock: Box::new(clock),
        }
    }

    /// How far the door's clock is from the one commands are signed with: one GET of the door's path, unsigned and
    /// without a body, which the door answers without acting, read against the `Date` its answer carries.
    pub fn clock_skew(&self) -> Skew {
        let sent = (self.clock)();
        let answer = self.agent.get(&self.door).call();
        let answered = (self.clock)();
        let door_second = answer.ok().and_then(|response| {
            let date = response.headers().get("date")?.to_str().ok()?;
            http_date::parse(date)
        });
        match door_second {
            Some(door_second) if answered.since(sent) <= ROUND_TRIP_MAX_MS => skew(sent, answered, door_second),
            _ => Skew::Unread,
        }
    }

    /// Sends one signed command and says what came of it.
    fn exchange(&self, body: &[u8]) -> Reply {
        let timestamp = (self.clock)().ms().to_string();
        let signature = self.key.sign(&timestamp, body);
        let sent = self
            .agent
            .post(&self.door)
            .header("content-type", "application/json")
            .header(TIMESTAMP_HEADER, &timestamp)
            .header(SIGNATURE_HEADER, &signature)
            .send(body);
        let mut response = match sent {
            Ok(response) => response,
            Err(error) if never_left(&error) => return Reply::Unsent,
            Err(_) => return Reply::Silent,
        };
        if response.status().as_u16() != 200 {
            return Reply::Status(response.status().as_u16());
        }
        match response.body_mut().with_config().limit(ANSWER_MAX_BYTES).read_to_vec() {
            Ok(answer) => Reply::Read(answer),
            Err(_) => Reply::Silent,
        }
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
        let command = OrderCommand {
            v: 1,
            command: intent.kind.as_str(),
            allocation: &intent.allocation.0,
            generation: intent.generation.0,
            attempt: intent.attempt,
        };
        match self.exchange(&encode(&command)) {
            Reply::Unsent => Answer::Refused,
            Reply::Read(answer) => read_order(&answer).unwrap_or(Answer::Lost),
            // a redirect or a 4xx comes before the door's receipt records the order, or from an edge before the Worker
            Reply::Status(status) if (300..500).contains(&status) => Answer::Refused,
            // the door answers every order it read with a 200: anything else may follow the provider's call
            Reply::Status(_) | Reply::Silent => Answer::Lost,
        }
    }
}

/// How far the door's clock is from this provider's, the door's less this one's: a command's moment must be within a
/// minute of the door's (`MOMENT_WINDOW_MS`, `lib/ops/command.ts`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Skew {
    /// Thirty seconds apart or less: a command signed now is well inside the door's minute.
    Within { ms: i64 },
    /// Farther apart: commands would be turned away, or come near the edge of the door's minute.
    Beyond { ms: i64 },
    /// No answer, no `Date` in the door's form, or an answer too slow to say.
    Unread,
}

/// What came back for one command.
enum Reply {
    /// Nothing of the command left this machine: no connection was made, or its TLS failed before a byte of it.
    Unsent,
    /// A 200 whose body was read whole.
    Read(Vec<u8>),
    /// Any other status.
    Status(u16),
    /// The command may have reached the door, and nothing readable came back.
    Silent,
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
#[serde(rename_all = "lowercase")]
enum OrderWord {
    Accepted,
    Refused,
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

/// Whether a request that failed certainly wrote nothing of the command. Anything else may have reached the door.
fn never_left(error: &ureq::Error) -> bool {
    match error {
        ureq::Error::HostNotFound | ureq::Error::ConnectionFailed | ureq::Error::BadUri(_) | ureq::Error::Http(_) => {
            true
        }
        ureq::Error::Timeout(timeout) => matches!(timeout, ureq::Timeout::Resolve | ureq::Timeout::Connect),
        // TCP answers a refusal only to a connect; a connection that drops later is reset
        ureq::Error::Io(error) => error.kind() == ErrorKind::ConnectionRefused,
        // the handshake ended on an error of its own, before the request was written: an io error inside it, as a
        // reset, comes as `Io` instead
        ureq::Error::NativeTls(_) => true,
        _ => false,
    }
}

/// An order's answer, or None when the body is not exactly one of the door's.
fn read_order(body: &[u8]) -> Option<Answer> {
    let answer: OrderAnswer = serde_json::from_slice(body).ok()?;
    if answer.v != 1 {
        return None;
    }
    match (answer.answer, answer.reference, answer.why) {
        (OrderWord::Accepted, Some(reference), None) if is_reference(&reference) => {
            Some(Answer::Accepted(ProviderRef(reference)))
        }
        (OrderWord::Refused, None, Some(why)) if is_why(&why) => Some(Answer::Refused),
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

/// A refusal's reason in the door's words (`Refusal` in `lib/ops/command.ts`): lowercase words joined by hyphens. Rust
/// Ops reads that it was refused and leaves why to the door's log, so a reason the door adds later reads the same.
fn is_why(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_lowercase() || byte == b'-')
}

fn agent() -> Agent {
    let tls = TlsConfig::builder()
        .provider(TlsProvider::NativeTls)
        .root_certs(RootCerts::PlatformVerifier)
        .build();
    Agent::config_builder()
        .tls_config(tls)
        .proxy(None)
        .max_redirects(0)
        .max_idle_connections(0)
        .http_status_as_error(false)
        .timeout_global(Some(WHOLE_REQUEST))
        .timeout_connect(Some(CONNECT))
        .user_agent(USER_AGENT)
        .build()
        .new_agent()
}

/// Base64url without padding, RFC 4648 section 5.
fn base64url(bytes: &[u8]) -> String {
    let mut text = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let group = chunk
            .iter()
            .enumerate()
            .fold(0u32, |group, (at, byte)| group | u32::from(*byte) << (16 - 8 * at));
        for digit in 0..=chunk.len() {
            let index = (group >> (18 - 6 * digit)) & 0x3f;
            text.push(char::from(BASE64URL[index as usize]));
        }
    }
    text
}

#[cfg(test)]
mod tests {
    use std::io;

    use ureq::{Error, Timeout};

    use super::never_left;

    #[test]
    fn a_request_is_unsent_only_when_it_never_connected() {
        let unsent = [
            Error::HostNotFound,
            Error::ConnectionFailed,
            Error::BadUri("no host".to_owned()),
            Error::Timeout(Timeout::Resolve),
            Error::Timeout(Timeout::Connect),
            Error::Io(io::Error::from(io::ErrorKind::ConnectionRefused)),
        ];
        for error in &unsent {
            assert!(never_left(error), "{error:?}");
        }
    }

    #[test]
    fn a_request_that_may_have_reached_the_door_is_never_unsent() {
        let maybe_sent = [
            Error::Timeout(Timeout::Global),
            Error::Timeout(Timeout::PerCall),
            Error::Timeout(Timeout::PerRead),
            Error::Timeout(Timeout::PerWrite),
            Error::Timeout(Timeout::SendRequest),
            Error::Timeout(Timeout::Await100),
            Error::Timeout(Timeout::SendBody),
            Error::Timeout(Timeout::RecvResponse),
            Error::Timeout(Timeout::RecvBody),
            Error::Io(io::Error::from(io::ErrorKind::ConnectionReset)),
            Error::Io(io::Error::from(io::ErrorKind::ConnectionAborted)),
            Error::Io(io::Error::from(io::ErrorKind::BrokenPipe)),
            Error::Io(io::Error::from(io::ErrorKind::UnexpectedEof)),
            Error::Io(io::Error::from(io::ErrorKind::TimedOut)),
            // a route that went away can fail a write after the request left
            Error::Io(io::Error::from(io::ErrorKind::HostUnreachable)),
            Error::Io(io::Error::from(io::ErrorKind::NetworkUnreachable)),
            Error::BodyExceedsLimit(ANSWER_LIMIT_PAST),
            Error::LargeResponseHeader(65_536, 65_535),
            Error::TooManyRedirects,
            Error::StatusCode(500),
        ];
        for error in &maybe_sent {
            assert!(!never_left(error), "{error:?}");
        }
    }

    const ANSWER_LIMIT_PAST: u64 = super::ANSWER_MAX_BYTES + 1;
}
