//! What a release says: which server and generation it is for, which agent can run it, the digest of its artifact,
//! what to roll back to, and the allowlisted actions that apply it. Every field is parsed into its own alphabet, so the
//! signed bytes (`canonical_bytes`) read one way only.

use std::fmt;

const ID_MAX: usize = 64;
const SERVER_ID_LEN: usize = 36;
const SERVER_ID_HYPHENS: [usize; 4] = [8, 13, 18, 23];
/// SHA-256, and no other: a manifest never chooses its own digest.
const DIGEST_HEX_LEN: usize = 64;
/// The first line of a manifest: its format and that format's version.
const HEADER: &str = "uwu-release 1";
/// An optional field left out.
pub(crate) const NONE: &str = "-";
/// The longest manifest the agent reads. Its fields at their longest take 466 bytes and an action at most 22, so this
/// holds 165 actions, where installing and restarting all three components takes 6.
pub(crate) const MANIFEST_MAX: usize = 4096;

/// The bytes these lowercase hex digits spell, when they spell exactly `N` of them.
pub(crate) fn bytes_of<const N: usize>(hex: &str) -> Result<[u8; N], Malformed> {
    if hex.len() != N * 2 {
        return Err(Malformed);
    }
    let mut bytes = [0; N];
    for (byte, pair) in bytes.iter_mut().zip(hex.as_bytes().chunks_exact(2)) {
        *byte = pair.iter().try_fold(0, |high, digit| {
            let value = match digit {
                b'0'..=b'9' => digit - b'0',
                b'a'..=b'f' => digit - b'a' + 10,
                _ => return Err(Malformed),
            };
            Ok(high << 4 | value)
        })?;
    }
    Ok(bytes)
}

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

/// A signed release's place among all the releases of its server, whatever their generation. The signer gives each
/// manifest it signs for a server the next number and gives none twice, so of two signed manifests the newer is known;
/// going back to an older version is a new release with a number of its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Sequence(pub u64);

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Version(pub u32, pub u32, pub u32);

impl Version {
    /// The agent this program is.
    pub(crate) fn of_this_agent() -> Result<Version, Malformed> {
        version(env!("CARGO_PKG_VERSION"))
    }
}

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
        agent >= self.from && self.below.is_none_or(|below| agent < below)
    }
}

/// What the agent may touch on the host. Nothing else can be asked: there is no command, path or address to send.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Component {
    Engine,
    Media,
    VaultRuntime,
}

impl Component {
    pub const ALL: [Component; 3] = [Component::Engine, Component::Media, Component::VaultRuntime];

    pub fn named(name: &str) -> Result<Component, Malformed> {
        Component::ALL.into_iter().find(|c| c.name() == name).ok_or(Malformed)
    }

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

impl Action {
    /// What a release of the whole server does, and so does the way back from one: each component is installed, then each
    /// is started again.
    pub fn all() -> impl Iterator<Item = Action> {
        let every = |action: fn(Component) -> Action| Component::ALL.into_iter().map(action);
        every(Action::Install).chain(every(Action::Restart))
    }

    pub(crate) fn component(self) -> Component {
        match self {
            Action::Install(component) | Action::Restart(component) => component,
        }
    }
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

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Signature(pub Vec<u8>);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Manifest {
    pub release: ReleaseId,
    pub target: ServerId,
    pub generation: Generation,
    pub sequence: Sequence,
    /// Milliseconds since the epoch; a release is begun only before it.
    pub expires_at_ms: u64,
    pub digest: Digest,
    /// How many bytes the artifact is: the most the agent ever reads of it, so a source that never ends cannot fill the
    /// host's disk.
    pub size: u64,
    pub agent: Compat,
    /// The release put back when this one is unhealthy: the healthy one it replaces, or none when this one changes
    /// something that release could not read.
    pub rollback: Option<ReleaseId>,
    pub actions: Vec<Action>,
}

impl Manifest {
    pub(crate) fn installs(&self) -> impl Iterator<Item = Component> + '_ {
        let installs = |action: &&Action| matches!(action, Action::Install(_));
        self.actions.iter().filter(installs).map(|action| action.component())
    }

    /// The bytes the signature covers, and the bytes a manifest travels as (`open` reads them back): one field a line,
    /// every field in its own alphabet.
    pub fn canonical_bytes(&self) -> Vec<u8> {
        let below = self.agent.below.map_or_else(|| NONE.to_owned(), |v| v.to_string());
        let rollback = self.rollback.as_ref().map_or(NONE, ReleaseId::as_str);
        let mut text = format!(
            "{HEADER}\nrelease {}\ntarget {}\ngeneration {}\nsequence {}\nexpires {}\ndigest {}\nsize {}\nagent {} {}\nrollback {}\n",
            self.release.as_str(),
            self.target.as_str(),
            self.generation.0,
            self.sequence.0,
            self.expires_at_ms,
            self.digest.as_str(),
            self.size,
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

    /// The manifest these bytes spell, when they are exactly what `canonical_bytes` writes for it: the one spelling read,
    /// so a signature holds for one manifest and one meaning.
    pub(crate) fn from_canonical(bytes: &[u8]) -> Result<Manifest, Malformed> {
        let text = std::str::from_utf8(bytes).map_err(|_| Malformed)?;
        // The header is not read: it is held, with every other byte, by the comparison at the end.
        let mut lines = text.strip_suffix('\n').ok_or(Malformed)?.split('\n').skip(1);
        let mut field = |name: &str| {
            let line = lines.next().ok_or(Malformed)?;
            line.strip_prefix(name)
                .and_then(|rest| rest.strip_prefix(' '))
                .ok_or(Malformed)
        };
        let release = ReleaseId::parse(field("release")?)?;
        let target = ServerId::parse(field("target")?)?;
        let generation = Generation(number(field("generation")?)?);
        let sequence = Sequence(number(field("sequence")?)?);
        let expires_at_ms = number(field("expires")?)?;
        let digest = Digest::from_hex(field("digest")?)?;
        let size = number(field("size")?)?;
        let agent = compat(field("agent")?)?;
        let rollback = optional(field("rollback")?, ReleaseId::parse)?;
        let actions = lines.map(action).collect::<Result<Vec<_>, _>>()?;
        let manifest = Manifest {
            release,
            target,
            generation,
            sequence,
            expires_at_ms,
            digest,
            size,
            agent,
            rollback,
            actions,
        };
        // Numbers read leniently (`+3`, `03`), so the one spelling is held here: what was read must be written back
        // byte for byte, and two byte strings never mean the same manifest.
        if manifest.canonical_bytes() == bytes {
            Ok(manifest)
        } else {
            Err(Malformed)
        }
    }
}

fn number(text: &str) -> Result<u64, Malformed> {
    text.parse().map_err(|_| Malformed)
}

fn version(text: &str) -> Result<Version, Malformed> {
    let mut parts = text.split('.').map(|part| part.parse::<u32>().map_err(|_| Malformed));
    match (parts.next(), parts.next(), parts.next(), parts.next()) {
        (Some(major), Some(minor), Some(patch), None) => Ok(Version(major?, minor?, patch?)),
        _ => Err(Malformed),
    }
}

fn compat(text: &str) -> Result<Compat, Malformed> {
    let (from, below) = text.split_once(' ').ok_or(Malformed)?;
    Ok(Compat {
        from: version(from)?,
        below: optional(below, version)?,
    })
}

/// `-` is "none": no field's alphabet holds it alone.
fn optional<T>(text: &str, parse: impl Fn(&str) -> Result<T, Malformed>) -> Result<Option<T>, Malformed> {
    if text == NONE {
        Ok(None)
    } else {
        parse(text).map(Some)
    }
}

fn action(line: &str) -> Result<Action, Malformed> {
    match line.split_once(' ').ok_or(Malformed)? {
        ("install", name) => Component::named(name).map(Action::Install),
        ("restart", name) => Component::named(name).map(Action::Restart),
        _ => Err(Malformed),
    }
}
