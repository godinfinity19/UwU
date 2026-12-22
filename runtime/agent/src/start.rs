//! What the program starts with, from what its service manager hands it: the folder of credentials that holds what the
//! server was prepared with, and the agent's home.

use std::ffi::OsString;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use uwu_protocol::RequestKey;

use crate::file_journal::JournalError;
use crate::home::{Home, HomeError};
use crate::identity::IdentityError;
use crate::prepared::Prepared;

/// `LoadCredential=`'s name for the file of the first boot.
const ENROLLMENT: &str = "enrollment";
/// The product writes under 250 bytes.
const ENROLLMENT_MAX: u64 = 4_096;

/// Everything the program needs before its first ask.
#[derive(Debug)]
pub struct Start {
    pub prepared: Prepared,
    pub identity: RequestKey,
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
    /// Read what `CREDENTIALS_DIRECTORY` holds and open the home `STATE_DIRECTORY` names, through `variable` (the
    /// environment, in the program). On a clean host this makes its key.
    pub fn read(variable: impl Fn(&str) -> Option<OsString>) -> Result<Self, Unready> {
        let credentials = folder(&variable, "CREDENTIALS_DIRECTORY")?;
        let prepared = read_prepared(&credentials.join(ENROLLMENT)).ok_or(Unready::Refused {
            what: ENROLLMENT,
            why: "what the product prepared the server with at its first boot (LoadCredential=enrollment)",
        })?;
        // the service manager names the home by a link when it makes the agent's user itself (DynamicUser=)
        let home = fs::canonicalize(folder(&variable, "STATE_DIRECTORY")?).map_err(HomeError::Io)?;
        let identity = Home::open(&home)?.identity()?;
        Ok(Start { prepared, identity })
    }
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

fn read_prepared(path: &Path) -> Option<Prepared> {
    let mut bytes = Vec::new();
    File::open(path)
        .ok()?
        .take(ENROLLMENT_MAX + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > ENROLLMENT_MAX {
        return None;
    }
    Prepared::read(&bytes).ok()
}
