//! What this gateway may order, end and wipe, whoever asks: a file that root writes and the gateway can only read
//! (ADR-249). The database keeps the same numbers and counts for itself, so either one that is broken into leaves the
//! other's ceiling standing. Every field is required, and no list may be empty: what the file does not say is refused,
//! never guessed.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use serde::{Deserialize, Serialize};
use uwu_protocol::{from_base64url, Endpoint, PublicKey};
use uwu_settings::{read_rules, refused, Refused};

use crate::wire::{is_reference, Allocation};

/// The only version of the limits file so far.
const VERSION: u8 = 1;
/// A file of limits is a page of text. Something much larger is another file put there by mistake.
const FILE_MAX: u64 = 64 * 1024;
/// What is said when the file is refused. It names the file's rules and never what was found in it.
const RULE: &str =
    "root's own file of limits, version 1, every field in it, no list empty, and nothing else (deploy/README.md)";
/// The setting the file is named by.
const SETTING: &str = "UWU_PROVIDER_LIMITS";

/// What one server is ordered on, for one month.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Terms {
    pub product: String,
    pub region: String,
    pub monthly_cents: u32,
}

/// The agent a new server is prepared with.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Agent {
    /// The origin its host reports to.
    pub door: String,
    /// The SHA-256 of the program, in hex.
    pub program: String,
    /// The public key its releases are signed under, in hex.
    pub signer: String,
}

/// The ceilings themselves: how many servers, for how much a month, and how many orders, ends and wipes a day.
#[derive(Clone, Debug)]
pub struct Limits {
    pub provider: String,
    /// The most servers standing at once.
    pub servers: u32,
    /// The most they may cost a month together.
    pub monthly_cents: u32,
    pub orders_a_day: u32,
    pub ends_a_day: u32,
    pub wipes_a_day: u32,
    pub agent: Agent,
    prefix: String,
    products: BTreeMap<String, u32>,
    regions: BTreeSet<String>,
    never_touch: BTreeSet<String>,
}

impl Limits {
    /// The limits in the file at `path`, which only the user `owner` may write.
    pub fn read(path: &Path, owner: u32) -> Result<Self, Refused> {
        let bytes = read_rules(path, FILE_MAX, owner).ok().flatten();
        Limits::parse(&bytes.ok_or(refused(SETTING, RULE))?)
    }

    /// Reads the limits out of the file's text, all of them or none.
    pub fn parse(bytes: &[u8]) -> Result<Self, Refused> {
        serde_json::from_slice::<Written>(bytes)
            .ok()
            .and_then(Written::checked)
            .ok_or(refused(SETTING, RULE))
    }

    /// Whether these are terms this gateway orders on: a product it names, at the price it names, in a region it names.
    pub fn sells(&self, provider: &str, terms: &Terms) -> bool {
        provider == self.provider
            && self.price(&terms.product) == Some(terms.monthly_cents)
            && self.regions.contains(&terms.region)
    }

    /// What `product` costs a month, in cents, none for one it does not name.
    pub fn price(&self, product: &str) -> Option<u32> {
        self.products.get(product).copied()
    }

    /// Whether the provider's server of this id is one the gateway never ends or wipes.
    pub fn protects(&self, reference: &str) -> bool {
        self.never_touch.contains(reference)
    }

    /// The name the allocation's server is ordered under. The environment is in it, so two databases on one provider
    /// account never take each other's servers for their own.
    pub fn server_name(&self, allocation: &Allocation) -> String {
        format!("{}{allocation}", self.prefix)
    }

    /// The allocation a server of this name belongs to, none when it is not this environment's.
    pub fn named(&self, name: &str) -> Option<Allocation> {
        name.strip_prefix(&self.prefix).and_then(Allocation::parse)
    }
}

/// The file as Root writes it, before its values were checked.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Written {
    v: u8,
    provider: String,
    environment: String,
    products: BTreeMap<String, u32>,
    regions: BTreeSet<String>,
    servers: u32,
    monthly_cents: u32,
    orders_a_day: u32,
    ends_a_day: u32,
    wipes_a_day: u32,
    never_touch: BTreeSet<String>,
    agent: WrittenAgent,
}

/// What the file says of the program that goes on every new server.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WrittenAgent {
    door: String,
    program: String,
    signer: String,
}

impl Written {
    /// Every rule of the file in one place. A value that is missing, empty or of another shape refuses the whole
    /// file, and the gateway does not start.
    fn checked(self) -> Option<Limits> {
        let lowercase = |text: &str| text.bytes().all(|byte| byte.is_ascii_lowercase());
        let whole = self.v == VERSION
            && (2..=20).contains(&self.provider.len())
            && lowercase(&self.provider)
            && (2..=12).contains(&self.environment.len())
            && lowercase(&self.environment)
            && !self.products.is_empty()
            && self
                .products
                .iter()
                .all(|(product, cents)| is_reference(product) && *cents > 0)
            && !self.regions.is_empty()
            && self.regions.iter().all(|region| is_reference(region))
            && !self.never_touch.is_empty()
            && self.never_touch.iter().all(|server| is_reference(server));
        if !whole {
            return None;
        }
        Some(Limits {
            provider: self.provider,
            servers: self.servers,
            monthly_cents: self.monthly_cents,
            orders_a_day: self.orders_a_day,
            ends_a_day: self.ends_a_day,
            wipes_a_day: self.wipes_a_day,
            agent: self.agent.checked()?,
            prefix: format!("uwu-{}-", self.environment),
            products: self.products,
            regions: self.regions,
            never_touch: self.never_touch,
        })
    }
}

impl WrittenAgent {
    /// The agent's address is a secure one, its digest and its signer are of the right shape: a server prepared with
    /// anything else would never call in.
    fn checked(self) -> Option<Agent> {
        let https = self.door.starts_with("https://") && Endpoint::parse(&self.door).is_ok();
        let digest = self.program.len() == 64
            && self
                .program
                .bytes()
                .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'));
        PublicKey::from_base64url(&self.signer)?;
        let signer = from_base64url(&self.signer)?;
        (https && digest).then(|| Agent {
            door: self.door,
            program: self.program,
            signer: signer.iter().map(|byte| format!("{byte:02x}")).collect(),
        })
    }
}
