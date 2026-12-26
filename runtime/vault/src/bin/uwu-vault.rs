//! Reads its settings, listens, and answers until it is stopped. With `--health`, asks the program listening here
//! whether it is up: the image has no shell and no tool to ask with.

use std::env;
use std::io::{self, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

use uwu_vault::company::{Company, Door, HttpDoor, SystemClock};
use uwu_vault::config::Config;
use uwu_vault::http::serve;
use uwu_vault::log::{Line, Log};
use uwu_vault::secret::{InnerKey, TokenFile};
use uwu_vault::service::Service;

fn main() -> ExitCode {
    if env::args().nth(1).as_deref() == Some("--health") {
        return if healthy() {
            ExitCode::SUCCESS
        } else {
            ExitCode::FAILURE
        };
    }
    let log = Log::new(io::stdout());
    match run(log) {
        Ok(()) => ExitCode::SUCCESS,
        Err((what, why)) => {
            Log::new(io::stdout()).write(&Line::Refused { what, why });
            ExitCode::FAILURE
        }
    }
}

fn healthy() -> bool {
    let bind = env::var("UWU_VAULT_BIND").unwrap_or_default();
    let port = bind
        .rsplit(':')
        .next()
        .and_then(|port| port.parse::<u16>().ok())
        .unwrap_or(8090);
    let limit = Duration::from_secs(3);
    let Ok(mut stream) = TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), limit) else {
        return false;
    };
    let mut start = [0; 12];
    stream.set_read_timeout(Some(limit)).is_ok()
        && stream.write_all(b"GET /healthz HTTP/1.0\r\n\r\n").is_ok()
        && stream.read_exact(&mut start).is_ok()
        && start == *b"HTTP/1.1 200"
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
