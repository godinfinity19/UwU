//! `uwu-agent`, the agent of one managed server as a Linux service (ADR-206).
//!
//! ```text
//! uwu-agent run                  asks the product to let this host in, then for its releases, until it says no
//! uwu-agent setup                lays the files a host runs it by, so a host is brought one file (ADR-208)
//! uwu-agent fetch <component>    Root's one-shot: brings the images one component would run by the release handed over
//! uwu-agent install <component>  Root's one-shot: installs one component of the release the agent handed over
//! uwu-agent take <component>     a component's own unit: starts it on the images that install told it of, if any
//! ```
//!
//! `run` reads what its service manager hands it (`Start::read`), then turns until it is stopped or turned away. A stop
//! at any moment is safe: the key is on the disk before the product hears of it, and the product answers the same key
//! the same. It writes one JSON line to standard output for each thing it learns, and exits with 0 once it was turned
//! away for good, or with sysexits' codes: 64 for a command line it does not know and 78 for something it was handed
//! and refuses, which a person must look at; 69 for a disk that did not answer and 74 for a line it could not write,
//! after which its service manager starts it again (`deploy/uwu-agent.service`).
//!
//! The others end by the same codes, with 69 for images that could not be brought or started too.

use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::thread;
use std::time::Duration;

use uwu_agent::{
    lay_host_files, now_ms, Component, Fsync, Installer, Log, NotInstalled, NotTaken, ProductDoor, Program, Start,
    Systemd, Taker, Turn, Unready,
};

const DOCKER: &str = "/usr/bin/docker";
const USAGE: u8 = 64;
const UNAVAILABLE: u8 = 69;
const IO_ERROR: u8 = 74;
const CONFIG: u8 = 78;

fn main() -> ExitCode {
    let arguments: Vec<String> = std::env::args_os()
        .skip(1)
        .map(|argument| argument.to_string_lossy().into_owned())
        .collect();
    let words: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let ended = match words[..] {
        ["run"] => run(),
        ["setup"] => setup(),
        ["fetch", name] => one_shot("fetch", name, |root, component| root.fetch(component)),
        ["install", name] => one_shot("install", name, |root, component| root.install(component)),
        ["take", name] => take(name),
        _ => usage(),
    };
    ended.unwrap_or_else(|_| ExitCode::from(IO_ERROR))
}

fn usage() -> io::Result<ExitCode> {
    // nothing is left to say when standard error is closed
    let _ = writeln!(
        io::stderr(),
        "usage: uwu-agent run|setup|fetch|install|take engine|media|vault-runtime"
    );
    Ok(ExitCode::from(USAGE))
}

fn setup() -> io::Result<ExitCode> {
    if let Err(error) = lay_host_files(Path::new("/")) {
        Log::new(io::stdout()).unavailable(now_ms(), &error)?;
        return Ok(ExitCode::from(UNAVAILABLE));
    }
    Ok(ExitCode::SUCCESS)
}

/// A folder the service manager names in the program's environment.
fn folder(name: &str) -> Option<PathBuf> {
    std::env::var_os(name)
        .map(PathBuf::from)
        .filter(|folder| folder.is_absolute())
}

/// What Root is started for by the unit of one component, `word` in the log. An error is a line that could not be
/// written.
fn one_shot(
    word: &'static str,
    name: &str,
    run: fn(&Installer<'_>, Component) -> Result<(), NotInstalled>,
) -> io::Result<ExitCode> {
    let Ok(component) = Component::named(name) else {
        return usage();
    };
    let mut log = Log::new(io::stdout());
    let (Some(credentials), Some(stacks), Some(told)) = (
        folder("CREDENTIALS_DIRECTORY"),
        folder("STATE_DIRECTORY"),
        folder("RUNTIME_DIRECTORY"),
    ) else {
        log.refused(
            now_ms(),
            word,
            "the folders the service manager names (uwu-fetch@.service, uwu-install@.service)",
        )?;
        return Ok(ExitCode::from(CONFIG));
    };
    let installer = Installer {
        credentials: &credentials,
        stacks: &stacks,
        told: &told,
        docker: Path::new(DOCKER),
        disk: &Fsync,
    };
    match run(&installer, component) {
        Ok(()) => return Ok(ExitCode::SUCCESS),
        Err(NotInstalled::Refused(why)) => {
            log.refused(now_ms(), word, why)?;
            return Ok(ExitCode::from(CONFIG));
        }
        Err(NotInstalled::NoImages) => log.no_images(now_ms(), component)?,
        Err(NotInstalled::Disk(error)) => log.unavailable(now_ms(), &error)?,
    }
    Ok(ExitCode::from(UNAVAILABLE))
}

/// An error is a line that could not be written.
fn take(name: &str) -> io::Result<ExitCode> {
    let Ok(component) = Component::named(name) else {
        return usage();
    };
    let mut log = Log::new(io::stdout());
    let (Some(told), Some(stacks), Some(shapes)) = (
        folder("RUNTIME_DIRECTORY"),
        folder("STATE_DIRECTORY"),
        folder("CONFIGURATION_DIRECTORY"),
    ) else {
        log.refused(
            now_ms(),
            "take",
            "the folders the service manager names (uwu-component@.service)",
        )?;
        return Ok(ExitCode::from(CONFIG));
    };
    let taker = Taker {
        told: &told,
        stacks: &stacks,
        shapes: &shapes,
        docker: Path::new(DOCKER),
        disk: &Fsync,
    };
    match taker.take(component) {
        Ok(()) => return Ok(ExitCode::SUCCESS),
        Err(NotTaken::Refused(why)) => {
            log.refused(now_ms(), "take", why)?;
            return Ok(ExitCode::from(CONFIG));
        }
        Err(NotTaken::NotStarted) => log.not_started(now_ms(), component)?,
        Err(NotTaken::Disk(error)) => log.unavailable(now_ms(), &error)?,
    }
    Ok(ExitCode::from(UNAVAILABLE))
}

/// An error is a line that could not be written.
fn run() -> io::Result<ExitCode> {
    let mut log = Log::new(io::stdout());
    let start = match Start::read(|name| std::env::var_os(name)) {
        Ok(start) => start,
        Err(Unready::Refused { what, why }) => {
            log.refused(now_ms(), what, why)?;
            return Ok(ExitCode::from(CONFIG));
        }
        Err(Unready::Disk(error)) => {
            log.unavailable(now_ms(), &error)?;
            return Ok(ExitCode::from(UNAVAILABLE));
        }
    };
    log.started(now_ms(), &start.prepared.server)?;
    let product = ProductDoor::new(&start.prepared.door, start.identity);
    let host = Systemd::new(start.home_dir, start.patience);
    let mut program = Program::new(start.prepared, product, start.home, host, io::stdout());
    loop {
        match program.turn(now_ms)? {
            Turn::Again { wait_ms } => thread::sleep(Duration::from_millis(wait_ms)),
            Turn::TurnedAway => return Ok(ExitCode::SUCCESS),
        }
    }
}
