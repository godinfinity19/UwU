//! What the program is told at its start, from its environment: read once, and refused when it is wrong.

use std::path::PathBuf;

use uwu_protocol::Endpoint;

const DEFAULT_BIND: &str = "127.0.0.1:8090";

#[derive(Debug)]
pub struct Config {
    pub bind: String,
    pub key_file: PathBuf,
    pub token_file: Option<PathBuf>,
    /// The company's door; without one the functions it holds are not connected.
    pub company: Option<Endpoint>,
}

/// The setting that is wrong, and what it should hold.
#[derive(Debug, PartialEq, Eq)]
pub struct BadConfig {
    pub what: &'static str,
    pub why: &'static str,
}

impl Config {
    pub fn read(env: impl Fn(&str) -> Option<String>) -> Result<Self, BadConfig> {
        let set = |name: &str| env(name).filter(|value| !value.is_empty());
        let key_file = set("UWU_VAULT_KEY_FILE").map(PathBuf::from).ok_or(BadConfig {
            what: "UWU_VAULT_KEY_FILE",
            why: "the file of the key this program's callers show",
        })?;
        let company = set("UWU_VAULT_COMPANY")
            .map(|address| Endpoint::parse(&address))
            .transpose()
            .map_err(|_| BadConfig {
                what: "UWU_VAULT_COMPANY",
                why: "https://host[:port], or http://127.0.0.1:port for a door on this machine",
            })?;
        Ok(Config {
            bind: set("UWU_VAULT_BIND").unwrap_or_else(|| DEFAULT_BIND.to_owned()),
            key_file,
            token_file: set("UWU_VAULT_TOKEN_FILE").map(PathBuf::from),
            company,
        })
    }
}
