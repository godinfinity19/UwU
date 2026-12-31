//! The gateway's settings, read from its environment, and its secrets, read from the files its service manager hands
//! it. A refusal names the setting or the file and what it should hold, never its value.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use uwu_protocol::{Proxy, PublicKey};
use uwu_settings::{credentials, read_rules, read_secret, refused, text, JournalAccess, JournalNames, Refused};

use crate::contabo::{Account, Accounts};
use crate::first_boot::Reader;
use crate::ledger::Mark;
use crate::limits::Limits;

const JOURNAL: JournalNames = JournalNames {
    settings: "UWU_PROVIDER_JOURNAL",
    root: "UWU_PROVIDER_JOURNAL_ROOT",
};
const PORT: &str = "UWU_PROVIDER_PORT";
const EXIT: &str = "UWU_PROVIDER_EXIT_PORT";
const OPS_SIGNER: &str = "UWU_PROVIDER_OPS_SIGNER";
const LIMITS: &str = "UWU_PROVIDER_LIMITS";
const TOLD: &str = "UWU_PROVIDER_TOLD";
const STATE: &str = "STATE_DIRECTORY";

const READER: &str = "contabo-reader";
const ORDERER: &str = "contabo-orderer";
const WIPER: &str = "contabo-wiper";
const REGISTRY: &str = "registry-reader";

const PORT_RULE: &str = "a port of this machine, 1024 to 65535";
/// The provider this program speaks to: the limits file has to mean the same one.
const PROVIDER: &str = "contabo";
/// The gateway's own record, in the folder the service manager keeps for it.
const RECORD: &str = "record";
/// More than a mark holds.
const MARK_MAX: u64 = 256;

/// What each of the gateway's programs runs with.
pub struct Common {
    pub port: u16,
    pub limits: Limits,
    pub record: PathBuf,
    /// The one way out of the machine, which opens to the provider and to nothing else.
    pub exit: Proxy,
}

/// What the gateway itself runs with.
pub struct Config {
    pub common: Common,
    /// How far the record was told, none before its first mail.
    pub told: Option<Mark>,
    pub journal: JournalAccess,
    /// Rust Ops' public key: who may command.
    pub ops: PublicKey,
    pub accounts: Accounts,
    /// What a new host reads the agent's image with, where the registry asks for it.
    pub registry: Option<Reader>,
}

impl Common {
    /// Reads every setting through `variable` (the environment, in the program). The limits file is `owner`'s to write
    /// and nobody else's: Root's, in the program.
    pub fn load(variable: &impl Fn(&str) -> Option<OsString>, owner: u32) -> Result<Common, Refused> {
        let limits = Limits::read(
            Path::new(&text(variable, LIMITS, "the path of the limits file")?),
            owner,
        )?;
        if limits.provider != PROVIDER {
            return Err(refused(
                LIMITS,
                "the limits of a provider this program does not speak to",
            ));
        }
        let state = variable(STATE).map(PathBuf::from).filter(|folder| folder.is_absolute());
        let state = state.ok_or(refused(
            STATE,
            "the absolute folder the service manager keeps for the record",
        ))?;
        let exit = format!("http://127.0.0.1:{}", exit_port(variable)?);
        Ok(Common {
            port: port(variable, PORT)?,
            limits,
            record: state.join(RECORD),
            exit: Proxy::new(&exit).map_err(|_| refused(EXIT, PORT_RULE))?,
        })
    }
}

impl Config {
    /// As `Common::load`, and every secret from the folder `CREDENTIALS_DIRECTORY` names. The key that wipes is handed
    /// over only while the limits allow a wipe, and has to be then.
    pub fn load(variable: &impl Fn(&str) -> Option<OsString>, owner: u32) -> Result<Config, Refused> {
        let common = Common::load(variable, owner)?;
        let ops_rule = "Rust Ops' Ed25519 public key, 43 letters of base64url";
        let ops =
            PublicKey::from_base64url(&text(variable, OPS_SIGNER, ops_rule)?).ok_or(refused(OPS_SIGNER, ops_rule))?;
        let handed = credentials(variable)?;
        let wiper = account(&handed, WIPER)?;
        match (common.limits.wipes_a_day > 0, &wiper) {
            (true, None) => return Err(refused(WIPER, "the limits allow a wipe, which needs the user that may")),
            (false, Some(_)) => return Err(refused(WIPER, "the limits allow no wipe, so its key stays out of here")),
            _ => {}
        }
        let accounts = Accounts {
            reader: needed(&handed, READER)?,
            orderer: Some(needed(&handed, ORDERER)?),
            wiper,
        };
        Ok(Config {
            common,
            told: told(variable, owner)?,
            journal: JournalAccess::load(variable, JOURNAL, &handed)?,
            ops,
            accounts,
            registry: registry(&handed)?,
        })
    }
}

/// The mark at the path `TOLD` names, which only `owner` may write: the teller's, that mails the record. Only a file that
/// is not there says that nothing was told yet; one that cannot be read or trusted is refused.
fn told(variable: &impl Fn(&str) -> Option<OsString>, owner: u32) -> Result<Option<Mark>, Refused> {
    let path = variable(TOLD).map(PathBuf::from).filter(|path| path.is_absolute());
    let path = path.ok_or(refused(
        TOLD,
        "the absolute path of the mark of what was told of the record",
    ))?;
    let rule = refused(TOLD, "a mark the teller wrote, which only its owner may write");
    if !path.try_exists().map_err(|_| rule)? {
        return Ok(None);
    }
    let written = read_rules(&path, MARK_MAX, owner).ok().flatten().ok_or(rule)?;
    let text = String::from_utf8(written).map_err(|_| rule)?;
    Mark::parse(text.trim_end_matches('\n')).map(Some).ok_or(rule)
}

/// Where the way out listens.
pub fn exit_port(variable: &impl Fn(&str) -> Option<OsString>) -> Result<u16, Refused> {
    port(variable, EXIT)
}

/// The user that only reads at the provider, for the programs that look and change nothing.
pub fn load_reader(variable: &impl Fn(&str) -> Option<OsString>) -> Result<Account, Refused> {
    needed(&credentials(variable)?, READER)
}

fn port(variable: &impl Fn(&str) -> Option<OsString>, name: &'static str) -> Result<u16, Refused> {
    text(variable, name, PORT_RULE)?
        .parse()
        .ok()
        .filter(|port| *port >= 1024)
        .ok_or(refused(name, PORT_RULE))
}

fn needed(handed: &Path, what: &'static str) -> Result<Account, Refused> {
    account(handed, what)?.ok_or(refused(what, "the service manager handed no account of this name"))
}

fn account(handed: &Path, what: &'static str) -> Result<Option<Account>, Refused> {
    let rule = "one user of the provider's API as JSON: clientId, clientSecret, user and password, nothing else";
    read_secret(&handed.join(what), what)?
        .map(|bytes| Account::parse(&bytes).ok_or(refused(what, rule)))
        .transpose()
}

fn registry(handed: &Path) -> Result<Option<Reader>, Refused> {
    let rule = "a registry, a user and a read-only token, with one space between them";
    let read = |bytes: Vec<u8>| Reader::parse(String::from_utf8(bytes).ok()?.trim_end());
    read_secret(&handed.join(REGISTRY), REGISTRY)?
        .map(|bytes| read(bytes).ok_or(refused(REGISTRY, rule)))
        .transpose()
}
