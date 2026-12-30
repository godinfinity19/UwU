//! One user of the company's Contabo account. The gateway holds up to three, each with the rights of its own work.

use std::fmt;

use serde::Deserialize;

/// What Contabo's identity server asks for: the account's API client, and a user of the account with its password.
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Account {
    pub(super) client_id: String,
    pub(super) client_secret: String,
    pub(super) user: String,
    pub(super) password: String,
}

/// Names nobody: what is printed of an account ends up in a log.
impl fmt::Debug for Account {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Account(..)")
    }
}

impl Account {
    /// The account a credential's file holds, as JSON. None when a value is missing, empty or unknown.
    pub fn parse(file: &[u8]) -> Option<Account> {
        let account: Account = serde_json::from_slice(file).ok()?;
        let values = [
            &account.client_id,
            &account.client_secret,
            &account.user,
            &account.password,
        ];
        values.iter().all(|value| !value.trim().is_empty()).then_some(account)
    }
}

/// The accounts, one for each kind of work: a key that leaks does no more than its own.
#[derive(Clone, Debug)]
pub struct Accounts {
    /// Reads servers, their history and the images.
    pub reader: Account,
    /// Orders servers and ends their contracts. None in a program that only looks.
    pub orderer: Option<Account>,
    /// Installs a server anew, which wipes it. None while wipes are off.
    pub wiper: Option<Account>,
}

impl Accounts {
    /// What a program that changes nothing holds.
    pub fn only_reading(reader: Account) -> Self {
        Accounts {
            reader,
            orderer: None,
            wiper: None,
        }
    }
}
