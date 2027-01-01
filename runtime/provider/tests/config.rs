//! What the gateway's programs are started with: the settings of its environment, and the secrets the service manager
//! hands it as files.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::HashMap;
use std::ffi::OsString;
use std::fs::{self, Permissions};
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use uwu_provider::config::{load_reader, Common, Config};

/// A public key as the settings and the limits write one.
const OPS_KEY: &str = "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo";
/// Never to be read in a refusal.
const SECRET: &str = "a-secret-nobody-may-read";

/// A folder with everything the gateway is started with, which a test changes one thing of.
struct Handed {
    folder: PathBuf,
    settings: HashMap<&'static str, OsString>,
}

impl Handed {
    /// All of it in order, in a folder named after the test.
    fn new(name: &str) -> Self {
        let folder = std::env::temp_dir().join(format!("uwu-provider-config-{}-{name}", std::process::id()));
        fs::create_dir_all(folder.join("secrets")).unwrap();
        let settings = HashMap::from([
            ("UWU_PROVIDER_PORT", "7801".into()),
            ("UWU_PROVIDER_EXIT_PORT", "7802".into()),
            ("UWU_PROVIDER_LIMITS", folder.join("limits.json").into()),
            ("UWU_PROVIDER_OPS_SIGNER", OPS_KEY.into()),
            ("UWU_PROVIDER_TOLD", folder.join("mark").into()),
            ("UWU_PROVIDER_JOURNAL", "host=/run/postgresql dbname=postgres".into()),
            ("STATE_DIRECTORY", "/var/lib/uwu-provider".into()),
            ("CREDENTIALS_DIRECTORY", folder.join("secrets").into()),
        ]);
        let handed = Handed { folder, settings };
        handed.limits(|_| {});
        handed.account("contabo-reader").account("contabo-orderer")
    }

    /// Writes the limits file, with what `change` does to it.
    fn limits(&self, change: impl Fn(&mut Value)) {
        let mut file = json!({
            "v": 1, "provider": "contabo", "environment": "prod",
            "products": { "V153": 550 }, "regions": ["EU"], "servers": 1, "monthlyCents": 2_000,
            "ordersADay": 2, "endsADay": 2, "wipesADay": 0, "neverTouch": ["777"],
            "agent": { "door": "https://dashboard.example.test", "program": "e3".repeat(32), "signer": OPS_KEY },
        });
        change(&mut file);
        self.write("limits.json", &file.to_string(), 0o644);
    }

    /// A file in the folder, under the rights `mode` gives it.
    fn write(&self, name: &str, text: &str, mode: u32) {
        let path = self.folder.join(name);
        fs::write(&path, text).unwrap();
        fs::set_permissions(&path, Permissions::from_mode(mode)).unwrap();
    }

    /// A secret as systemd hands it over, for its owner's eyes alone.
    fn secret(self, name: &str, text: &str) -> Self {
        self.write(&format!("secrets/{name}"), text, 0o400);
        self
    }

    /// A user's sign-in at the provider, as `seal-users.py` seals it.
    fn account(self, name: &str) -> Self {
        let account = json!({ "clientId": "INT-1", "clientSecret": SECRET, "user": name, "password": SECRET });
        self.secret(name, &account.to_string())
    }

    /// The same without one of its secrets.
    fn without(self, name: &str) -> Self {
        fs::remove_file(self.folder.join("secrets").join(name)).unwrap();
        self
    }

    /// The same with one setting changed.
    fn set(mut self, name: &'static str, value: &str) -> Self {
        self.settings.insert(name, value.into());
        self
    }

    /// The same with one setting missing.
    fn unset(mut self, name: &str) -> Self {
        self.settings.remove(name);
        self
    }

    /// Who owns the files here, where Root owns them on the server.
    fn owner(&self) -> u32 {
        fs::metadata(&self.folder).unwrap().uid()
    }

    /// Starts from what was handed over. A refusal is told by what it is about, and never holds the secret.
    fn load(&self) -> Result<Config, String> {
        Config::load(&|name| self.settings.get(name).cloned(), self.owner()).map_err(|refused| {
            assert!(!refused.why.contains(SECRET));
            refused.what.to_owned()
        })
    }

    /// It does not start, and says that `what` is the reason.
    fn refuses(&self, what: &str) {
        assert_eq!(self.load().err().as_deref(), Some(what));
    }
}

/// Takes the folder away, a failed test's too.
impl Drop for Handed {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

#[test]
fn reads_everything_the_gateway_runs_with() {
    let config = Handed::new("whole").load().unwrap();
    assert_eq!(config.common.port, 7801);
    assert_eq!(config.common.record, Path::new("/var/lib/uwu-provider/record"));
    assert_eq!(config.common.limits.servers, 1);
    let exit = &config.common.exit;
    assert_eq!((exit.host(), exit.port()), ("127.0.0.1", 7802));
    assert!(config.accounts.orderer.is_some() && config.accounts.wiper.is_none());
    assert!(config.journal.root.is_none());
}

#[test]
fn runs_with_no_setting_missing() {
    let needed = [
        "UWU_PROVIDER_PORT",
        "UWU_PROVIDER_EXIT_PORT",
        "UWU_PROVIDER_LIMITS",
        "UWU_PROVIDER_OPS_SIGNER",
        "UWU_PROVIDER_JOURNAL",
        "STATE_DIRECTORY",
        "CREDENTIALS_DIRECTORY",
    ];
    for name in needed {
        Handed::new(name).unset(name).refuses(name);
    }
}

#[test]
fn refuses_a_setting_that_does_not_say_what_it_should() {
    let wrong = [
        ("UWU_PROVIDER_PORT", "0"),
        ("UWU_PROVIDER_PORT", "80"),
        ("UWU_PROVIDER_PORT", "70000"),
        ("UWU_PROVIDER_EXIT_PORT", "http://elsewhere.example:7802"),
        ("UWU_PROVIDER_OPS_SIGNER", "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHUR"),
        // a key every signature would hold under
        ("UWU_PROVIDER_OPS_SIGNER", "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
        ("STATE_DIRECTORY", "uwu-provider"),
    ];
    for (nth, (name, value)) in wrong.into_iter().enumerate() {
        Handed::new(&format!("wrong-{nth}")).set(name, value).refuses(name);
    }
}

#[test]
fn needs_the_user_that_reads_and_the_user_that_orders() {
    for name in ["contabo-reader", "contabo-orderer"] {
        Handed::new(&format!("no-{name}")).without(name).refuses(name);
        let half = json!({ "clientId": "INT-1", "clientSecret": SECRET, "user": "", "password": SECRET });
        Handed::new(&format!("half-{name}"))
            .without(name)
            .secret(name, &half.to_string())
            .refuses(name);
    }
}

#[test]
fn holds_the_user_that_wipes_only_while_a_wipe_is_allowed() {
    Handed::new("wiper-early")
        .account("contabo-wiper")
        .refuses("contabo-wiper");
    let open = Handed::new("wiper-missing");
    open.limits(|file| file["wipesADay"] = json!(1));
    open.refuses("contabo-wiper");
    assert!(open.account("contabo-wiper").load().unwrap().accounts.wiper.is_some());
}

/// `deploy/uwu-provider-gate.service`. A secret it is not handed is one that no server it orders can be told.
#[test]
fn is_handed_its_two_users_and_the_journals_password_and_nothing_beside() {
    let handed: Vec<&str> = include_str!("../deploy/uwu-provider-gate.service")
        .lines()
        .filter_map(|line| line.strip_prefix("LoadCredentialEncrypted="))
        .map(|secret| secret.split_once(':').map_or(secret, |(name, _)| name))
        .collect();
    assert_eq!(handed, ["journal-password", "contabo-reader", "contabo-orderer"]);
}

#[test]
fn runs_under_no_limits_but_the_owners_of_its_own_provider() {
    let another = Handed::new("another");
    another.limits(|file| file["provider"] = json!("another"));
    another.refuses("UWU_PROVIDER_LIMITS");

    let open = Handed::new("open");
    fs::set_permissions(open.folder.join("limits.json"), Permissions::from_mode(0o666)).unwrap();
    open.refuses("UWU_PROVIDER_LIMITS");

    let own = Handed::new("own");
    let common = Common::load(&|name| own.settings.get(name).cloned(), own.owner() + 1);
    assert_eq!(common.err().map(|refused| refused.what), Some("UWU_PROVIDER_LIMITS"));
}

#[test]
fn reads_how_far_the_record_was_told_where_only_its_owner_writes() {
    let mark = format!("1766300000000-3-{}", "0f".repeat(32));
    let handed = Handed::new("told");
    assert_eq!(handed.load().unwrap().told, None);
    handed.write("mark", &format!("{mark}\n"), 0o644);
    assert_eq!(handed.load().unwrap().told.unwrap().written(), mark);

    for text in ["", "\n", "yesterday", &mark[..20], &"0".repeat(300)] {
        handed.write("mark", text, 0o644);
        handed.refuses("UWU_PROVIDER_TOLD");
    }
    handed.write("mark", &mark, 0o666);
    handed.refuses("UWU_PROVIDER_TOLD");
    Handed::new("told-where")
        .set("UWU_PROVIDER_TOLD", "mark")
        .refuses("UWU_PROVIDER_TOLD");
}

#[test]
fn a_program_that_looks_asks_for_the_reader_alone() {
    let handed = Handed::new("looks").without("contabo-orderer");
    assert!(load_reader(&|name| handed.settings.get(name).cloned()).is_ok());
    let handed = handed.without("contabo-reader");
    let refused = load_reader(&|name| handed.settings.get(name).cloned()).err();
    assert_eq!(refused.map(|refused| refused.what), Some("contabo-reader"));
}

/// `deploy/uwu-provider.env.example` and `deploy/limits.example.json`: a host's own files are written from them.
#[test]
fn runs_with_the_examples_beside_its_units() {
    let handed = Handed::new("examples");
    handed.write("limits.json", include_str!("../deploy/limits.example.json"), 0o644);
    let example: HashMap<&str, &str> = include_str!("../deploy/uwu-provider.env.example")
        .lines()
        .filter(|line| !line.starts_with('#'))
        .filter_map(|line| line.split_once('='))
        .collect();
    let of_the_service_manager = ["STATE_DIRECTORY", "CREDENTIALS_DIRECTORY"];
    let config = Config::load(
        &|name| match name {
            "UWU_PROVIDER_LIMITS" => Some(handed.folder.join("limits.json").into()),
            _ if of_the_service_manager.contains(&name) => handed.settings.get(name).cloned(),
            _ => example.get(name).map(|value| value.trim_matches('"').into()),
        },
        handed.owner(),
    )
    .unwrap();
    assert_eq!(example["UWU_PROVIDER_LIMITS"], "/etc/uwu-provider/limits.json");
    assert_eq!(example["UWU_PROVIDER_TOLD"], "/var/lib/uwu-tell-provider/mark");
    assert_eq!(
        config.journal.settings,
        "host=/var/lib/uwu-data-socket dbname=postgres user=uwu_provider"
    );
    assert_eq!((config.common.limits.servers, config.common.limits.wipes_a_day), (1, 0));
}
