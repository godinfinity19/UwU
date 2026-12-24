//! Where the product's doors are, as a program of ours is told it.

use std::fmt;

/// RFC 1035's limits on a name and on each of its labels.
const HOST_NAME_MAX: usize = 253;
const LABEL_MAX: usize = 63;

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
    /// else, so a request never goes in the clear over a network, and no user, path, query or fragment: the path is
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

    /// The origin as it was read, with no `/` after it.
    pub fn origin(&self) -> &str {
        &self.origin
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
