//! `uwu-provider-exit`, the gateway's one way out of the machine as a Linux service of its own (`exit.rs`, ADR-249).
//! It takes one setting, the port it listens on, and exits with sysexits' codes: 78 for a setting it refuses and 69
//! for a port that is taken.

use std::io;
use std::net::{Ipv4Addr, TcpListener};
use std::process::ExitCode;
use std::sync::Arc;

use uwu_provider::config::exit_port;
use uwu_provider::exit::{reach, serve, IDLE};
use uwu_provider::log::{Line, Log};

/// The port could not be had. The service manager tries again.
const UNAVAILABLE: u8 = 69;
/// The setting is wrong. Trying again would not help, so the service stays down for a person.
const CONFIG: u8 = 78;

/// Reads the port, takes it on this machine alone, and opens tunnels until the service is stopped.
fn main() -> ExitCode {
    let log = Arc::new(Log::new(io::stdout()));
    let refused = |what, why, code| {
        log.write(&Line::Refused { what, why });
        ExitCode::from(code)
    };
    let port = match exit_port(&|name| std::env::var_os(name)) {
        Ok(port) => port,
        Err(bad) => return refused(bad.what, bad.why, CONFIG),
    };
    let Ok(listener) = TcpListener::bind((Ipv4Addr::LOCALHOST, port)) else {
        return refused("the port", "it cannot be listened on", UNAVAILABLE);
    };
    log.write(&Line::Started {
        version: env!("CARGO_PKG_VERSION"),
        listening: &format!("127.0.0.1:{port}"),
        lines: None,
    });
    serve(listener, IDLE, log, reach);
    ExitCode::from(UNAVAILABLE)
}
