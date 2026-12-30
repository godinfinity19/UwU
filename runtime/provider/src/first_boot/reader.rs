//! Who reads the company's private images, and at which registry.

use std::collections::BTreeMap;
use std::fmt;

use serde::Serialize;
use uwu_protocol::base64url;

/// Docker's hub, whose sign-in stands under an older address than its images do.
const HUB: &str = "docker.io";
const HUB_SIGN_IN: &str = "https://index.docker.io/v1/";

pub struct Reader {
    registry: String,
    user: String,
    token: String,
}

impl fmt::Debug for Reader {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Reader({} at {}, ..)", self.user, self.registry)
    }
}

impl Reader {
    /// `text` as `registry user token`: the registry as an image names it, a user with no colon, which is what ends
    /// his name in a sign-in, and a token. None when it names nobody.
    pub fn parse(text: &str) -> Option<Self> {
        let mut words = text.split(' ');
        let (registry, user, token) = (words.next()?, words.next()?, words.next()?);
        let named = is_domain(registry) && is_word(user) && !user.contains(':') && is_word(token);
        (named && words.next().is_none()).then(|| Reader {
            registry: registry.to_owned(),
            user: user.to_owned(),
            token: token.to_owned(),
        })
    }

    /// Docker's own file of sign-ins, holding this one.
    pub(super) fn sign_in(&self) -> Result<String, serde_json::Error> {
        let known = if self.registry == HUB {
            HUB_SIGN_IN
        } else {
            &self.registry
        };
        let auth = base64(format!("{}:{}", self.user, self.token).as_bytes());
        serde_json::to_string(&SignIns {
            auths: BTreeMap::from([(known, SignIn { auth })]),
        })
    }
}

#[derive(Serialize)]
struct SignIns<'a> {
    auths: BTreeMap<&'a str, SignIn>,
}

#[derive(Serialize)]
struct SignIn {
    auth: String,
}

/// Base64 as HTTP's and Docker's sign-ins write it, padded, where ours is the URL's.
fn base64(bytes: &[u8]) -> String {
    let mut text = base64url(bytes).replace('-', "+").replace('_', "/");
    while !text.len().is_multiple_of(4) {
        text.push('=');
    }
    text
}

fn is_word(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_graphic())
}

/// Two labels or more, the last of letters alone.
fn is_domain(text: &str) -> bool {
    let label = |label: &str| {
        let edge = |byte: Option<u8>| byte.is_some_and(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit());
        let inside = |byte: u8| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-';
        edge(label.bytes().next()) && edge(label.bytes().last()) && label.bytes().all(inside)
    };
    text.rsplit_once('.').is_some_and(|(labels, last)| {
        last.len() >= 2 && last.bytes().all(|byte| byte.is_ascii_lowercase()) && labels.split('.').all(label)
    })
}
