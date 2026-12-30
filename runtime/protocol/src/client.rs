//! How a program of ours knocks at one of the product's doors: one signed HTTPS request at a time, and what came of it.
//!
//! The client takes nothing from its environment: no proxy, no redirect, the host's own TLS roots, one connection per
//! request (a pooled one the door closed would lose a request that never left), and an answer read to 16 KiB at most.

use std::fmt;
use std::io::ErrorKind;
use std::time::Duration;

use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
use ureq::Agent;
pub use ureq::Proxy;

use crate::{Endpoint, RequestKey, SignedWire};

/// The doors' answers are under 100 bytes.
const ANSWER_MAX_BYTES: u64 = 16 * 1024;
/// The slowest door is the provider gateway's, a few reads of ten seconds each and one order of thirty at the most
/// (`runtime/provider/src/contabo/line.rs`). A command not answered by then is asked about, never sent again.
const WHOLE_REQUEST: Duration = Duration::from_secs(60);
const CONNECT: Duration = Duration::from_secs(5);

/// What came back for one request.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Reply {
    /// Nothing of the request left this machine: no connection was made, or its TLS failed before a byte of it.
    Unsent,
    /// A 200 whose body was read whole.
    Read(Vec<u8>),
    /// Any other status.
    Status(u16),
    /// The request may have reached the door, and nothing readable came back.
    Silent,
}

/// One door, and the key its requests are signed with.
pub struct DoorClient {
    address: String,
    wire: SignedWire,
    key: RequestKey,
    agent: Agent,
}

impl fmt::Debug for DoorClient {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("DoorClient")
            .field("address", &self.address)
            .field("key", &self.key)
            .finish_non_exhaustive()
    }
}

impl DoorClient {
    /// The door of `wire` at `endpoint`. `user_agent` names the program and its version to the door's log.
    pub fn new(endpoint: &Endpoint, wire: SignedWire, key: RequestKey, user_agent: &str) -> Self {
        DoorClient {
            address: format!("{}{}", endpoint.origin(), wire.path),
            wire,
            key,
            agent: agent(user_agent, WHOLE_REQUEST),
        }
    }

    /// Sends one JSON body, signed at `now_ms`, and says what came of it.
    pub fn post(&self, now_ms: u64, body: &[u8]) -> Reply {
        let timestamp = now_ms.to_string();
        let signature = self.key.sign(&self.wire, &timestamp, body);
        let sent = self
            .agent
            .post(&self.address)
            .header("content-type", "application/json")
            .header(self.wire.timestamp_header, &timestamp)
            .header(self.wire.signature_header, &signature)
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

    /// The `Date` the door answers with: one GET of its path, unsigned and without a body, which it answers without
    /// acting.
    pub fn date(&self) -> Option<String> {
        let answer = self.agent.get(&self.address).call().ok()?;
        Some(answer.headers().get("date")?.to_str().ok()?.to_owned())
    }
}

/// Whether a request that failed certainly wrote nothing of itself. Anything else may have been heard.
pub fn never_left(error: &ureq::Error) -> bool {
    match error {
        ureq::Error::HostNotFound | ureq::Error::ConnectionFailed | ureq::Error::BadUri(_) | ureq::Error::Http(_) => {
            true
        }
        // the proxy on the way opened no tunnel, and the request goes only through one
        ureq::Error::ConnectProxyFailed(_) => true,
        ureq::Error::Timeout(timeout) => matches!(timeout, ureq::Timeout::Resolve | ureq::Timeout::Connect),
        // TCP answers a refusal only to a connect; a connection that drops later is reset
        ureq::Error::Io(error) => error.kind() == ErrorKind::ConnectionRefused,
        // the handshake ended on an error of its own, before the request was written: an io error inside it, as a
        // reset, comes as `Io` instead
        ureq::Error::NativeTls(_) => true,
        _ => false,
    }
}

/// An outgoing HTTPS agent with the doors' safe settings: the host's TLS roots, no proxy, no redirect, one connection a
/// request, and `whole_request` for all of it.
pub fn agent(user_agent: &str, whole_request: Duration) -> Agent {
    agent_through(None, user_agent, whole_request)
}

/// The same agent for a program that may leave its machine only through `proxy`, which it was told of by name.
pub fn agent_through(proxy: Option<Proxy>, user_agent: &str, whole_request: Duration) -> Agent {
    let tls = TlsConfig::builder()
        .provider(TlsProvider::NativeTls)
        .root_certs(RootCerts::PlatformVerifier)
        .build();
    Agent::config_builder()
        .tls_config(tls)
        .proxy(proxy)
        .max_redirects(0)
        .max_idle_connections(0)
        .http_status_as_error(false)
        .timeout_global(Some(whole_request))
        .timeout_connect(Some(CONNECT))
        .user_agent(user_agent)
        .build()
        .new_agent()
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
            Error::ConnectProxyFailed("403".to_owned()),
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
