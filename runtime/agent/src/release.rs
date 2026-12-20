//! What a release says: which server and generation it is for, which agent can run it, the digest of its artifact,
//! what to roll back to, and the allowlisted actions that apply it. Every field is parsed into its own alphabet, so the
//! signed bytes (`canonical_bytes`) read one way only.

use std::fmt;

const ID_MAX: usize = 64;
const SERVER_ID_LEN: usize = 36;
const SERVER_ID_HYPHENS: [usize; 4] = [8, 13, 18, 23];
/// SHA-256, and no other: a manifest never chooses its own digest.
const DIGEST_HEX_LEN: usize = 64;

/// A text that is not in the field's alphabet.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Malformed;

/// A release's name: lowercase letters, digits, dots and hyphens, starting with a letter or a digit, so it is never a
/// path, a flag or two words.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct ReleaseId(String);

impl ReleaseId {
    pub fn parse(text: &str) -> Result<Self, Malformed> {
        let starts_plain = text.bytes().next().is_some_and(|b| b.is_ascii_alphanumeric());
        let in_alphabet = text
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-');
        if starts_plain && in_alphabet && text.len() <= ID_MAX {
            Ok(ReleaseId(text.to_owned()))
        } else {
            Err(Malformed)
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// The managed server's id in the canonical database, a lowercase UUID.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct ServerId(String);

impl ServerId {
    pub fn parse(text: &str) -> Result<Self, Malformed> {
        let shaped = text.len() == SERVER_ID_LEN
            && text.bytes().enumerate().all(|(at, b)| {
                if SERVER_ID_HYPHENS.contains(&at) {
                    b == b'-'
                } else {
                    b.is_ascii_digit() || (b'a'..=b'f').contains(&b)
                }
            });
        if shaped {
            Ok(ServerId(text.to_owned()))
        } else {
            Err(Malformed)
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// The management generation the release was issued under: the same fencing token Rust Ops keeps.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Generation(pub u64);

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Version(pub u32, pub u32, pub u32);

impl fmt::Display for Version {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}.{}.{}", self.0, self.1, self.2)
    }
}

/// The agents a release runs on: from `from`, and below `below` when it is set.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Compat {
    pub from: Version,
    pub below: Option<Version>,
}

impl Compat {
    pub fn admits(&self, agent: Version) -> bool {
        agent >= self.from && self.below.map_or(true, |below| agent < below)
    }
}

/// What the agent may touch on the host. Nothing else can be asked: there is no command, path or address to send.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Component {
    Engine,
    Media,
    VaultRuntime,
}

impl Component {
    pub fn name(self) -> &'static str {
        match self {
            Component::Engine => "engine",
            Component::Media => "media",
            Component::VaultRuntime => "vault-runtime",
        }
    }
}

/// An allowlisted host action. Each is idempotent (an install of the artifact by its digest, a restart), so a step a
/// reboot interrupted is run again whole.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Action {
    Install(Component),
    Restart(Component),
}

/// The artifact's SHA-256, lowercase hex.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Digest(String);

impl Digest {
    pub fn from_hex(text: &str) -> Result<Self, Malformed> {
        let hex = text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
        if hex && text.len() == DIGEST_HEX_LEN {
            Ok(Digest(text.to_owned()))
        } else {
            Err(Malformed)
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Signature(pub Vec<u8>);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Manifest {
    pub release: ReleaseId,
    pub target: ServerId,
    pub generation: Generation,
    /// Milliseconds since the epoch; a release is begun only before it.
    pub expires_at_ms: u64,
    pub digest: Digest,
    pub agent: Compat,
    /// The last compatible release, applied when this one is unhealthy.
    pub rollback: Option<ReleaseId>,
    pub actions: Vec<Action>,
}

impl Manifest {
    /// The bytes the signature covers: one field a line, every field in its own alphabet.
    pub fn canonical_bytes(&self) -> Vec<u8> {
        let below = self.agent.below.map_or_else(|| "-".to_owned(), |v| v.to_string());
        let rollback = self.rollback.as_ref().map_or("-", ReleaseId::as_str);
        let mut text = format!(
            "uwu-release 1\nrelease {}\ntarget {}\ngeneration {}\nexpires {}\ndigest {}\nagent {} {}\nrollback {}\n",
            self.release.as_str(),
            self.target.as_str(),
            self.generation.0,
            self.expires_at_ms,
            self.digest.0,
            self.agent.from,
            below,
            rollback,
        );
        for action in &self.actions {
            let (verb, component) = match action {
                Action::Install(c) => ("install", c),
                Action::Restart(c) => ("restart", c),
            };
            text.push_str(&format!("{verb} {}\n", component.name()));
        }
        text.into_bytes()
    }
}
