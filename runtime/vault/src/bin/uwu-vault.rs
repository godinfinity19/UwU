//! Reads its settings, listens, and answers until it is stopped.

use std::env;
use std::io;
use std::net::TcpListener;
use std::process::ExitCode;
use std::sync::Arc;

use uwu_vault::company::{Company, Door, HttpDoor, SystemClock};
use uwu_vault::config::Config;
use uwu_vault::http::serve;
use uwu_vault::log::{Line, Log};
use uwu_vault::secret::{InnerKey, TokenFile};
use uwu_vault::service::Service;

fn main() -> ExitCode {
    let log = Log::new(io::stdout());
    match run(log) {
        Ok(()) => ExitCode::SUCCESS,
        Err((what, why)) => {
            Log::new(io::stdout()).write(&Line::Refused { what, why });
            ExitCode::FAILURE
        }
    }
}

fn run(log: Log) -> Result<(), (&'static str, &'static str)> {
    let config = Config::read(|name| env::var(name).ok()).map_err(|bad| (bad.what, bad.why))?;
    let key = InnerKey::read(&config.key_file).map_err(|bad| ("UWU_VAULT_KEY_FILE", bad.why()))?;
    let token = TokenFile::new(config.token_file.clone());
    if let Err(bad) = token.read() {
        // not a failure: the local functions work without one
        log.write(&Line::Refused {
            what: "UWU_VAULT_TOKEN_FILE",
            why: bad.why(),
        });
    }
    let listener = TcpListener::bind(&config.bind).map_err(|_| ("UWU_VAULT_BIND", "it cannot be listened on"))?;
    let clock = Arc::new(SystemClock::default());
    let door = config
        .company
        .as_ref()
        .map(|at| Box::new(HttpDoor::new(at)) as Box<dyn Door>);
    log.write(&Line::Started {
        version: env!("CARGO_PKG_VERSION"),
        listening: &config.bind,
        company: door.is_some(),
    });
    let company = Company::new(door, token, clock.clone());
    let service = Service::new(key, company, clock, log);
    serve(listener, move |request| service.route(request)).map_err(|_| ("UWU_VAULT_BIND", "listening ended"))
}
