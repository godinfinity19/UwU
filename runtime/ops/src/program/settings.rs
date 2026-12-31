//! The program's settings, read from its environment, and its secrets, read from the files its service manager hands it:
//! the runner's (`Config`) and those of the one-shot that issues a release (`ReleaseConfig`), which share the way to the
//! journal and no key. A refusal names the setting or the file and what it should hold, never its value.

use std::ffi::OsString;
use std::path::Path;

use uwu_protocol::{Endpoint, RequestKey};
pub use uwu_settings::Refused as ConfigRefused;
use uwu_settings::{credentials, read_secret, refused, text, JournalAccess, JournalNames};

use crate::clock::{At, OnController};
use crate::journal::Holder;
use crate::journal::JournalPassword;
use crate::release_key::ReleaseKey;

/// A name of 40 characters keeps the holder (`name-pid-start`) within the journal's 120.
const NAME_MAX: usize = 40;
const KEY_FILE: &str = "command-key";
const RELEASE_KEY_FILE: &str = "release-key";
const STACK_FILE: &str = "stack";
/// The way to the journal, the same for every program of Rust Ops.
const JOURNAL: JournalNames = JournalNames {
    settings: "UWU_OPS_JOURNAL",
    root: "UWU_OPS_JOURNAL_ROOT",
};

/// What the program runs with.
#[derive(Debug)]
pub struct Config {
    /// This runner's name, unique among Rust Ops' hosts: lowercase letters, digits and hyphens, 40 at most.
    pub name: String,
    /// libpq's settings for the journal, without a password.
    pub journal: String,
    /// The one root the journal's certificate must chain to; none for a journal reached through a Unix socket.
    pub journal_root: Option<Vec<u8>>,
    pub journal_password: Option<JournalPassword>,
    pub door: Endpoint,
    pub key: RequestKey,
}

impl Config {
    /// Reads every setting through `variable` (the environment, in the program) and every secret from the folder
    /// `CREDENTIALS_DIRECTORY` names. A journal reached over the network (`UWU_OPS_JOURNAL_ROOT` set) needs a password.
    pub fn load(variable: impl Fn(&str) -> Option<OsString>) -> Result<Config, ConfigRefused> {
        let name = text(
            &variable,
            "UWU_OPS_NAME",
            "1 to 40 lowercase letters, digits and hyphens",
        )?;
        if !is_name(&name) {
            return Err(refused("UWU_OPS_NAME", "1 to 40 lowercase letters, digits and hyphens"));
        }
        let door_rule = "the provider gateway's address, http://127.0.0.1:<port>";
        let door = Endpoint::parse(&text(&variable, "UWU_OPS_DOOR", door_rule)?)
            .map_err(|_| refused("UWU_OPS_DOOR", door_rule))?;
        let credentials = credentials(&variable)?;
        let journal = JournalAccess::load(&variable, JOURNAL, &credentials)?;
        let key = read_command_key(&credentials.join(KEY_FILE))?;
        Ok(Config {
            name,
            journal: journal.settings,
            journal_root: journal.root,
            journal_password: journal.password,
            door,
            key,
        })
    }

    /// Who this run is in the journal: its name, its process and its start, so a restarted runner never writes with a
    /// claim it no longer remembers.
    pub fn holder(&self, pid: u32, started: At<OnController>) -> Holder {
        Holder(format!("{}-{pid}-{}", self.name, started.ms()))
    }
}

/// What the one-shot that issues a release runs with (`uwu-release@.service`).
#[derive(Debug)]
pub struct ReleaseConfig {
    pub journal: String,
    pub journal_root: Option<Vec<u8>>,
    pub journal_password: Option<JournalPassword>,
    pub key: ReleaseKey,
    /// The stack document of the server the release is for, as it was handed over.
    pub stack: Vec<u8>,
}

impl ReleaseConfig {
    /// As `Config::load`, for the journal, the release key and the stack.
    pub fn load(variable: impl Fn(&str) -> Option<OsString>) -> Result<ReleaseConfig, ConfigRefused> {
        let credentials = credentials(&variable)?;
        let journal = JournalAccess::load(&variable, JOURNAL, &credentials)?;
        let key = read_release_key(&credentials.join(RELEASE_KEY_FILE))?;
        let stack = read_secret(&credentials.join(STACK_FILE), STACK_FILE)?.ok_or(refused(
            STACK_FILE,
            "the service manager handed no stack document (LoadCredential=stack)",
        ))?;
        Ok(ReleaseConfig {
            journal: journal.settings,
            journal_root: journal.root,
            journal_password: journal.password,
            key,
            stack,
        })
    }
}

fn is_name(name: &str) -> bool {
    (1..=NAME_MAX).contains(&name.len())
        && name
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

/// The command key in a file: the Ed25519 seed as 64 hex digits, then at most one line end, in a secret file.
pub fn read_command_key(path: &Path) -> Result<RequestKey, ConfigRefused> {
    let none = "the service manager handed no command key (LoadCredentialEncrypted=command-key)";
    read_seed(path, KEY_FILE, none).map(RequestKey::from_seed)
}

/// The release key in a file, in the form of the command key.
fn read_release_key(path: &Path) -> Result<ReleaseKey, ConfigRefused> {
    let none = "the service manager handed no release key (LoadCredentialEncrypted=release-key)";
    read_seed(path, RELEASE_KEY_FILE, none).map(ReleaseKey::from_seed)
}

fn read_seed(path: &Path, what: &'static str, none: &'static str) -> Result<[u8; 32], ConfigRefused> {
    let bytes = read_secret(path, what)?.ok_or(refused(what, none))?;
    seed_of(&bytes).ok_or(refused(
        what,
        "a key is the Ed25519 seed as 64 hex digits, then at most one line end",
    ))
}

/// 64 hex digits, in either case, then at most one line end.
fn seed_of(bytes: &[u8]) -> Option<[u8; 32]> {
    let digits = bytes.strip_suffix(b"\n").unwrap_or(bytes);
    if digits.len() != 64 {
        return None;
    }
    let nibble = |digit: u8| char::from(digit).to_digit(16);
    let mut seed = [0u8; 32];
    for (byte, pair) in seed.iter_mut().zip(digits.chunks_exact(2)) {
        let [high, low] = pair else {
            return None;
        };
        *byte = u8::try_from(nibble(*high)? << 4 | nibble(*low)?).ok()?;
    }
    Some(seed)
}
