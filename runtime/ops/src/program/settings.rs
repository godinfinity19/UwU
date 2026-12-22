//! The program's settings, read from its environment, and its two secrets, read from the files its service manager
//! hands it. A refusal names the setting or the file and what it should hold, never its value.

use std::ffi::OsString;
use std::fs::{self, File};
use std::io::{self, Read};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

use uwu_protocol::RequestKey;

use crate::clock::{At, OnController};
use crate::command::Endpoint;
use crate::journal::Holder;
use crate::password::JournalPassword;

/// A name of 40 characters keeps the holder (`name-pid-start`) within the journal's 120.
const NAME_MAX: usize = 40;
const JOURNAL_SETTINGS_MAX: usize = 4_096;
/// A PEM root is about 2 KiB.
const ROOT_MAX: u64 = 64 * 1024;
/// A key in hex is 65 bytes, a password 1,025.
const SECRET_MAX: u64 = 4_096;
/// Bits of a secret file's mode that let others read it, or anyone but its owner write it. systemd hands a credential
/// over as 0400 and lets the service's user read it through an ACL entry, which shows as the group's read bit.
const SECRET_MODE_REFUSED: u32 = 0o026;
const KEY_FILE: &str = "command-key";
const PASSWORD_FILE: &str = "journal-password";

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

/// A setting or secret the program will not run with: its name, and what it should hold. Never its value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ConfigRefused {
    pub what: &'static str,
    pub why: &'static str,
}

fn refused(what: &'static str, why: &'static str) -> ConfigRefused {
    ConfigRefused { what, why }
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
        let journal_rule = "libpq's settings for the journal, 1 to 4,096 bytes";
        let journal = text(&variable, "UWU_OPS_JOURNAL", journal_rule)?;
        if journal.is_empty() || journal.len() > JOURNAL_SETTINGS_MAX {
            return Err(refused("UWU_OPS_JOURNAL", journal_rule));
        }
        let journal_root = match variable("UWU_OPS_JOURNAL_ROOT") {
            None => None,
            Some(path) => Some(read_root(Path::new(&path))?),
        };
        let door_rule = "the dashboard's origin, https://host[:port]";
        let door = Endpoint::parse(&text(&variable, "UWU_OPS_DOOR", door_rule)?)
            .map_err(|_| refused("UWU_OPS_DOOR", door_rule))?;
        let credentials_rule = "the absolute folder the service manager hands the secrets in";
        let credentials = variable("CREDENTIALS_DIRECTORY")
            .map(PathBuf::from)
            .filter(|folder| folder.is_absolute())
            .ok_or(refused("CREDENTIALS_DIRECTORY", credentials_rule))?;
        let key = read_command_key(&credentials.join(KEY_FILE))?;
        let journal_password = read_password(&credentials.join(PASSWORD_FILE))?;
        if journal_root.is_some() && journal_password.is_none() {
            return Err(refused(
                PASSWORD_FILE,
                "a journal reached over the network signs in with a password (LoadCredentialEncrypted=journal-password)",
            ));
        }
        Ok(Config {
            name,
            journal,
            journal_root,
            journal_password,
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

/// A setting that must be set, in UTF-8.
fn text(
    variable: &impl Fn(&str) -> Option<OsString>,
    name: &'static str,
    rule: &'static str,
) -> Result<String, ConfigRefused> {
    variable(name)
        .and_then(|value| value.into_string().ok())
        .ok_or(refused(name, rule))
}

fn is_name(name: &str) -> bool {
    (1..=NAME_MAX).contains(&name.len())
        && name
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

fn read_root(path: &Path) -> Result<Vec<u8>, ConfigRefused> {
    let rule =
        "the path of the journal's root certificate, a file of 64 KiB at most; unset for a journal on this machine";
    let file = open_regular(path)
        .ok()
        .flatten()
        .ok_or(refused("UWU_OPS_JOURNAL_ROOT", rule))?;
    read_at_most(file, ROOT_MAX)
        .ok()
        .flatten()
        .ok_or(refused("UWU_OPS_JOURNAL_ROOT", rule))
}

/// The command key in a file: the Ed25519 seed as 64 hex digits, then at most one line end, in a secret file.
pub fn read_command_key(path: &Path) -> Result<RequestKey, ConfigRefused> {
    let bytes = read_secret(path, KEY_FILE)?.ok_or(refused(
        KEY_FILE,
        "the service manager handed no command key (LoadCredentialEncrypted=command-key)",
    ))?;
    let seed = seed_of(&bytes).ok_or(refused(
        KEY_FILE,
        "the command key is the Ed25519 seed as 64 hex digits, then at most one line end",
    ))?;
    Ok(RequestKey::from_seed(seed))
}

/// The journal's password, without the one line end a file written by hand ends in; none when no file was handed.
fn read_password(path: &Path) -> Result<Option<JournalPassword>, ConfigRefused> {
    let Some(mut bytes) = read_secret(path, PASSWORD_FILE)? else {
        return Ok(None);
    };
    if bytes.last() == Some(&b'\n') {
        bytes.pop();
    }
    JournalPassword::new(bytes).map(Some).map_err(|_| {
        refused(
            PASSWORD_FILE,
            "the password is 1 to 1,024 bytes, none of them NUL, then at most one line end",
        )
    })
}

/// A secret file's bytes, none when there is no such file: a regular file of `SECRET_MAX` bytes at most, that others
/// may not read and only its owner may write.
fn read_secret(path: &Path, what: &'static str) -> Result<Option<Vec<u8>>, ConfigRefused> {
    let rule =
        "a secret is a regular file of 4,096 bytes at most, others may not read it and only its owner may write it";
    let Some(file) = open_regular(path).map_err(|_| refused(what, rule))? else {
        return Ok(None);
    };
    // the mode of the file opened, which a rename after the path was looked up cannot change
    let mode = file.metadata().map_err(|_| refused(what, rule))?.permissions().mode();
    if mode & SECRET_MODE_REFUSED != 0 {
        return Err(refused(what, rule));
    }
    read_at_most(file, SECRET_MAX)
        .ok()
        .flatten()
        .map(Some)
        .ok_or(refused(what, rule))
}

/// The file at `path` opened for reading, none when there is none. Anything but a regular file is refused before it
/// is opened, since opening a FIFO waits for a writer that never comes.
fn open_regular(path: &Path) -> io::Result<Option<File>> {
    match fs::metadata(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
        Ok(metadata) if metadata.is_file() => File::open(path).map(Some),
        Ok(_) => Err(io::Error::from(io::ErrorKind::InvalidInput)),
    }
}

/// The whole of `file`, none when it holds more than `max` bytes.
fn read_at_most(file: File, max: u64) -> io::Result<Option<Vec<u8>>> {
    let mut bytes = Vec::new();
    file.take(max.saturating_add(1)).read_to_end(&mut bytes)?;
    Ok(u64::try_from(bytes.len())
        .is_ok_and(|length| length <= max)
        .then_some(bytes))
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
