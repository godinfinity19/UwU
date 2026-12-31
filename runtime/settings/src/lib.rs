//! What the service manager hands our programs on the company's host (ADR-192, ADR-249): settings in the environment,
//! secrets in files of their own, and the way to the journal. A program starts with all of it as it should be or not at
//! all, and a refusal names the setting or the file and what it should hold, never its value.

mod files;
mod journal;

use std::ffi::OsString;
use std::path::PathBuf;

pub use files::{read_regular, read_rules, read_secret};
pub use journal::{JournalAccess, JournalNames};

/// A setting or secret a program will not run with: its name, and what it should hold. Never its value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Refused {
    pub what: &'static str,
    pub why: &'static str,
}

pub fn refused(what: &'static str, why: &'static str) -> Refused {
    Refused { what, why }
}

/// A setting that must be set, in UTF-8.
pub fn text(
    variable: &impl Fn(&str) -> Option<OsString>,
    name: &'static str,
    rule: &'static str,
) -> Result<String, Refused> {
    variable(name)
        .and_then(|value| value.into_string().ok())
        .ok_or(refused(name, rule))
}

/// The folder the service manager hands the secrets in.
pub fn credentials(variable: &impl Fn(&str) -> Option<OsString>) -> Result<PathBuf, Refused> {
    let rule = "the absolute folder the service manager hands the secrets in";
    variable("CREDENTIALS_DIRECTORY")
        .map(PathBuf::from)
        .filter(|folder| folder.is_absolute())
        .ok_or(refused("CREDENTIALS_DIRECTORY", rule))
}
