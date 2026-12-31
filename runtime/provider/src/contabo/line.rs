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

const USER_AGENT: &str = "uwu-provider";
const READ: Duration = Duration::from_secs(10);
/// An order is given longer: one that is not heard in time has to be asked about.
const WRITE: Duration = Duration::from_secs(30);
/// The longest list the gateway reads is a page of servers, a few kilobytes each.
const ANSWER_MAX_BYTES: u64 = 4 * 1024 * 1024;
const WORDS_MAX: usize = 300;

/// Where Contabo answers.
#[derive(Clone, Debug)]
pub struct Places {
    pub sign_in: String,
    pub api: String,
}

impl Default for Places {
    fn default() -> Self {
        Places {
            sign_in: "https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token".to_owned(),
            api: "https://api.contabo.com".to_owned(),
        }
    }
}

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

    fn address(&self, path: &str) -> String {
        format!("{}{path}", self.places.api)
    }
}

impl SignedIn {
    fn bearer(&self) -> String {
        format!("Bearer {}", self.0)
    }
}

fn fresh_id() -> Result<String, Failure> {
    request_id::fresh().map_err(|error| Failure::Unsent(format!("no name for the request: {error}")))
}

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

fn words(body: &[u8]) -> String {
    let said = serde_json::from_slice(body)
        .ok()
        .and_then(|problem: Problem| problem.message);
    said.map_or_else(
        || "no reason given".to_owned(),
        |said| said.chars().take(WORDS_MAX).collect(),
    )
}
