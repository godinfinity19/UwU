//! The way to the journal, told the same way to every program that reads it.

use std::ffi::OsString;
use std::path::Path;

use uwu_database::Password;

use crate::{read_regular, read_secret, refused, text, Refused};

const SETTINGS_MAX: usize = 4_096;
/// A PEM root is about 2 KiB.
const ROOT_MAX: u64 = 64 * 1024;
const PASSWORD_FILE: &str = "journal-password";

/// What one program calls the two settings.
#[derive(Clone, Copy, Debug)]
pub struct JournalNames {
    pub settings: &'static str,
    pub root: &'static str,
}

pub struct JournalAccess {
    /// libpq's settings for the journal, without a password.
    pub settings: String,
    /// The one root the journal's certificate must chain to; none for a journal reached through a Unix socket.
    pub root: Option<Vec<u8>>,
    pub password: Option<Password>,
}

impl JournalAccess {
    /// A journal reached over the network, one with a root, signs in with a password.
    pub fn load(
        variable: &impl Fn(&str) -> Option<OsString>,
        names: JournalNames,
        credentials: &Path,
    ) -> Result<JournalAccess, Refused> {
        let rule = "libpq's settings for the journal, 1 to 4,096 bytes";
        let settings = text(variable, names.settings, rule)?;
        if settings.is_empty() || settings.len() > SETTINGS_MAX {
            return Err(refused(names.settings, rule));
        }
        let root = match variable(names.root) {
            None => None,
            Some(path) => Some(read_root(Path::new(&path), names.root)?),
        };
        let password = read_password(&credentials.join(PASSWORD_FILE))?;
        if root.is_some() && password.is_none() {
            return Err(refused(
                PASSWORD_FILE,
                "a journal reached over the network signs in with a password (LoadCredentialEncrypted=journal-password)",
            ));
        }
        Ok(JournalAccess {
            settings,
            root,
            password,
        })
    }
}

fn read_root(path: &Path, what: &'static str) -> Result<Vec<u8>, Refused> {
    let rule =
        "the path of the journal's root certificate, a file of 64 KiB at most; unset for a journal on this machine";
    read_regular(path, ROOT_MAX).ok().flatten().ok_or(refused(what, rule))
}

/// The journal's password, without the one line end a file written by hand ends in; none when no file was handed.
fn read_password(path: &Path) -> Result<Option<Password>, Refused> {
    let Some(mut bytes) = read_secret(path, PASSWORD_FILE)? else {
        return Ok(None);
    };
    if bytes.last() == Some(&b'\n') {
        bytes.pop();
    }
    Password::new(bytes).map(Some).map_err(|_| {
        refused(
            PASSWORD_FILE,
            "the password is 1 to 1,024 bytes, none of them NUL, then at most one line end",
        )
    })
}
