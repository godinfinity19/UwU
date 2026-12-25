//! What the program starts with, from what its service manager hands it: the folder of credentials that holds what the
//! server was prepared with, the agent's home, and how long a component has to come up.

use std::ffi::OsString;
use std::fs::{self, File};
use std::io::{self, Read};
use std::ops::RangeInclusive;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::Duration;

use uwu_protocol::RequestKey;

use crate::disk::Fsync;
use crate::file_journal::JournalError;
use crate::home::{Home, HomeError};
use crate::identity::IdentityError;
use crate::prepared::Prepared;

/// `LoadCredential=`'s name for the file of the first boot.
pub(crate) const ENROLLMENT: &str = "enrollment";
/// What the file of the first boot should be, said when it is not.
pub(crate) const ENROLLMENT_IS: &str =
    "what the product prepared the server with at its first boot (LoadCredential=enrollment)";
/// The longest file a credential is read from: the product writes under 350 bytes of enrollment, and neither a manifest
/// nor an artifact is longer.
const CREDENTIAL_MAX: u64 = 4_096;

/// The setting of how long a component has to come up, in seconds. A machine that is slower than a server says more.
const PATIENCE: &str = "UWU_PATIENCE_SECONDS";
const PATIENCE_S: RangeInclusive<u64> = 60..=3_600;
/// Where nothing is said: n8n moves its database forward before it answers.
const PATIENCE_UNSAID: Duration = Duration::from_secs(180);

/// Everything the program needs before its first ask.
#[derive(Debug)]
pub struct Start {
    pub prepared: Prepared,
    pub identity: RequestKey,
    pub home: Home,
    /// Where the home is, by its own path.
    pub home_dir: PathBuf,
    /// How long a component has to come up after a restart.
    pub patience: Duration,
}

/// Why the program cannot start. Neither names an address, a token or a path.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Unready {
    /// Something handed to the program that it will not run with, and what it should hold: a person looks at it.
    Refused { what: &'static str, why: &'static str },
    /// The host's disk did not do what was asked of it; another start may find that it does.
    Disk(io::ErrorKind),
}

impl From<HomeError> for Unready {
    fn from(error: HomeError) -> Self {
        let why = match error {
            HomeError::Io(error) | HomeError::Journal(JournalError::Io(error)) => return Unready::Disk(error.kind()),
            HomeError::NotADirectory => "the agent's home is a directory",
            HomeError::OpenToOthers => "nobody else on the host may open the agent's home (StateDirectoryMode=0700)",
            HomeError::OtherOwner => "the agent's home is the agent's own",
            HomeError::Journal(JournalError::Unreadable { .. }) => {
                "the agent's journal holds only what the agent wrote"
            }
        };
        Unready::Refused { what: "home", why }
    }
}

impl From<IdentityError> for Unready {
    fn from(error: IdentityError) -> Self {
        match error {
            IdentityError::Io(error) => Unready::Disk(error.kind()),
            IdentityError::Damaged => Unready::Refused {
                what: "home",
                why: "the host's key is the 32 bytes the agent wrote",
            },
        }
    }
}

impl Start {
    /// Read what `CREDENTIALS_DIRECTORY` holds and the unit's one setting, and open the home `STATE_DIRECTORY` names,
    /// through `variable` (the environment, in the program). On a clean host this makes its key.
    pub fn read(variable: impl Fn(&str) -> Option<OsString>) -> Result<Self, Unready> {
        let patience = patience(&variable)?;
        let credentials = folder(&variable, "CREDENTIALS_DIRECTORY")?;
        let prepared = read_prepared(&credentials).ok_or(Unready::Refused {
            what: ENROLLMENT,
            why: ENROLLMENT_IS,
        })?;
        // by its own path, whatever link the service manager names it by
        let home_dir = fs::canonicalize(folder(&variable, "STATE_DIRECTORY")?).map_err(HomeError::Io)?;
        let home = Home::open(&home_dir, Rc::new(Fsync))?;
        Ok(Start {
            prepared,
            identity: home.identity()?,
            home,
            home_dir,
            patience,
        })
    }
}

fn patience(variable: &impl Fn(&str) -> Option<OsString>) -> Result<Duration, Unready> {
    let Some(said) = variable(PATIENCE) else {
        return Ok(PATIENCE_UNSAID);
    };
    said.to_str()
        .filter(|said| said.bytes().all(|byte| byte.is_ascii_digit()))
        .and_then(|said| said.parse().ok())
        .filter(|seconds| PATIENCE_S.contains(seconds))
        .map(Duration::from_secs)
        .ok_or(Unready::Refused {
            what: PATIENCE,
            why: "a whole number of seconds from 60 to 3600",
        })
}

fn folder(variable: &impl Fn(&str) -> Option<OsString>, name: &'static str) -> Result<PathBuf, Unready> {
    variable(name)
        .map(PathBuf::from)
        .filter(|folder| folder.is_absolute())
        .ok_or(Unready::Refused {
            what: name,
            why: "the absolute folder the service manager names",
        })
}

/// What the server was prepared with, from the folder of credentials.
pub(crate) fn read_prepared(credentials: &Path) -> Option<Prepared> {
    Prepared::read(&read_credential(credentials, ENROLLMENT)?).ok()
}

/// A credential's bytes, or none when it is not there or longer than any the agent is handed.
pub(crate) fn read_credential(credentials: &Path, name: &str) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    File::open(credentials.join(name))
        .ok()?
        .take(CREDENTIAL_MAX + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    (bytes.len() as u64 <= CREDENTIAL_MAX).then_some(bytes)
}
