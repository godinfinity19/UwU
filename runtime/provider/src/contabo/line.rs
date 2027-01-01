//! The line to Contabo: one HTTPS request at a time, and what came of it.

use std::fmt;
use std::time::Duration;

use serde::de::DeserializeOwned;
use serde_json::Value;
use uwu_protocol::{agent_through, never_left, Proxy};

use super::account::Account;
use super::answers::{Problem, Token};
use crate::request_id;
use crate::servers::Trouble;

/// How the gateway names itself to Contabo.
const USER_AGENT: &str = "uwu-provider";
/// How long a look may take. Nothing is lost when it is given up: it is simply taken again.
const READ: Duration = Duration::from_secs(10);
/// How long a change may take, three times as long as a look: a change that was given up on may still have happened, and
/// then a person or a later look has to find out.
const WRITE: Duration = Duration::from_secs(30);
/// The most that is read of one answer. A page of a hundred servers, at a few kilobytes each, is far under it.
const ANSWER_MAX_BYTES: u64 = 4 * 1024 * 1024;
/// As much of Contabo's reason as is worth keeping in a log line or a mail.
const WORDS_MAX: usize = 300;

/// Where Contabo answers.
#[derive(Clone, Debug)]
pub struct Places {
    pub sign_in: String,
    pub api: String,
}

/// Contabo's real addresses. Only the tests name others.
impl Default for Places {
    fn default() -> Self {
        Places {
            sign_in: "https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token".to_owned(),
            api: "https://api.contabo.com".to_owned(),
        }
    }
}

/// Everything that is said to Contabo goes through here. Looks and changes have a line each, since a change is waited
/// for longer.
pub struct Line {
    places: Places,
    reads: ureq::Agent,
    writes: ureq::Agent,
}

/// A sign-in of one account, good for the operation it was made for.
pub struct SignedIn(String);

/// Why a request brought no answer that could be read.
#[derive(Debug, PartialEq, Eq)]
pub enum Failure {
    /// Nothing of it was sent.
    Unsent(String),
    /// Contabo answered with this status, and not a yes.
    Status(u16, String),
    /// It may have been heard, and nothing readable came back.
    Unheard(String),
}

/// The failure in words for the log: sent or not, Contabo's number, and its reason.
impl fmt::Display for Failure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Failure::Unsent(why) => write!(f, "not sent: {why}"),
            Failure::Status(status, words) => write!(f, "HTTP {status}: {words}"),
            Failure::Unheard(why) => write!(f, "no answer that could be read: {why}"),
        }
    }
}

/// Contabo's reference names these for a request it did not carry out. A limit reached, a conflict, a payment that
/// failed and an error of its own may each follow an order it took, so nothing is concluded from them.
impl From<Failure> for Trouble {
    fn from(failure: Failure) -> Trouble {
        let words = failure.to_string();
        match failure {
            Failure::Unsent(_) | Failure::Status(400 | 401 | 403 | 404, _) => Trouble::Refused(words),
            Failure::Status(..) | Failure::Unheard(_) => Trouble::Lost(words),
        }
    }
}

/// A request that changes something.
pub enum Write<'a> {
    Post {
        path: &'a str,
        body: Value,
    },
    /// The one change made under a name of its own, which Contabo's history keeps.
    Put {
        path: &'a str,
        body: Value,
        request: &'a str,
    },
}

impl Line {
    /// Opens both lines, through the one way out of the machine where there is one.
    pub fn new(places: Places, proxy: Option<Proxy>) -> Self {
        Line {
            places,
            reads: agent_through(proxy.clone(), USER_AGENT, READ),
            writes: agent_through(proxy, USER_AGENT, WRITE),
        }
    }

    /// Signs `account` in. Whatever goes wrong, nothing was asked of Contabo yet.
    pub fn sign_in(&self, account: &Account) -> Result<SignedIn, Trouble> {
        let form = [
            ("grant_type", "password"),
            ("client_id", &account.client_id),
            ("client_secret", &account.client_secret),
            ("username", &account.user),
            ("password", &account.password),
        ];
        read_answer(self.reads.post(&self.places.sign_in).send_form(form))
            .map(|token: Token| SignedIn(token.access_token))
            .map_err(|failure| Trouble::Refused(format!("signing in: {failure}")))
    }

    /// Asks Contabo something and reads the answer. It changes nothing there, so a caller may ask again.
    pub fn read<T: DeserializeOwned>(&self, who: &SignedIn, path: &str, query: &[(&str, &str)]) -> Result<T, Failure> {
        let mut request = self
            .reads
            .get(self.address(path))
            .header("authorization", who.bearer())
            .header("x-request-id", fresh_id()?);
        for (name, value) in query {
            request = request.query(name, value);
        }
        read_answer(request.call())
    }

    /// Sends one change to Contabo: an order, an end or a wipe. It goes once and is never tried again here, because a
    /// second try could buy a second server or wipe one twice.
    pub fn write<T: DeserializeOwned>(&self, who: &SignedIn, write: Write<'_>) -> Result<T, Failure> {
        let (request, id, body) = match write {
            Write::Post { path, body } => (self.writes.post(self.address(path)), fresh_id()?, body),
            Write::Put { path, body, request } => (self.writes.put(self.address(path)), request.to_owned(), body),
        };
        let sent = request
            .header("authorization", who.bearer())
            .header("content-type", "application/json")
            .header("x-request-id", id)
            .send(body.to_string());
        read_answer(sent)
    }

    /// The whole address of what is asked for.
    fn address(&self, path: &str) -> String {
        format!("{}{path}", self.places.api)
    }
}

impl SignedIn {
    /// How a signed-in user is shown to Contabo with each request.
    fn bearer(&self) -> String {
        format!("Bearer {}", self.0)
    }
}

/// Contabo wants a name on every request. Without one nothing is sent.
fn fresh_id() -> Result<String, Failure> {
    request_id::fresh().map_err(|error| Failure::Unsent(format!("no name for the request: {error}")))
}

/// Sorts what came back: what was asked for, a request that never left, an answer that is no yes, or nothing that can be
/// read. The caller concludes from it whether money may have been spent.
fn read_answer<T: DeserializeOwned>(
    answer: Result<ureq::http::Response<ureq::Body>, ureq::Error>,
) -> Result<T, Failure> {
    let mut answer = match answer {
        Ok(answer) => answer,
        Err(error) if never_left(&error) => return Err(Failure::Unsent(error.to_string())),
        Err(error) => return Err(Failure::Unheard(error.to_string())),
    };
    let status = answer.status();
    let body = answer.body_mut().with_config().limit(ANSWER_MAX_BYTES).read_to_vec();
    if !status.is_success() {
        return Err(Failure::Status(status.as_u16(), words(&body.unwrap_or_default())));
    }
    let body = body.map_err(|error| Failure::Unheard(error.to_string()))?;
    // where it stopped is said and what stood there is not: an answer holds a server's details
    serde_json::from_slice(&body)
        .map_err(|error| Failure::Unheard(format!("{:?} at {}:{}", error.classify(), error.line(), error.column())))
}

/// The reason Contabo gives for a no, cut to a length a log line can take.
fn words(body: &[u8]) -> String {
    let said = serde_json::from_slice(body)
        .ok()
        .and_then(|problem: Problem| problem.message);
    said.map_or_else(
        || "no reason given".to_owned(),
        |said| said.chars().take(WORDS_MAX).collect(),
    )
}
