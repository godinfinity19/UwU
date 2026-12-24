//! `uwu-ops`, Rust Ops' runner as a Linux service (ADR-192).
//!
//! ```text
//! uwu-ops run                 steps every allocation the product wants something of, every server whose handover
//!                             waits on the product's report, and every server that waits for its reinstall, until
//!                             it is stopped
//! uwu-ops public-key <file>   prints the public half of the command key in <file>, for the Worker's OPS_COMMAND_KEY
//! ```
//!
//! `run` reads its settings and secrets (`Config::load`), makes its first connection to the journal, then turns until
//! its service manager stops it. A stop at any moment is safe: the journal is the authority, and a lease it held ends
//! by itself. It writes one JSON line to standard output for each thing it does, and exits with sysexits' codes: 64
//! for a command line it does not know, 70 for a pace of its own build it refuses and 78 for a setting, a secret or a
//! journal that refused it, which a person must look at; 69 for a journal that did not answer and 74 for a line it
//! could not write, after which its service manager starts it again (`deploy/uwu-ops.service`).

use std::ffi::OsStr;
use std::io::{self, Stdout, Write};
use std::path::Path;
use std::process::ExitCode;
use std::thread;
use std::time::Duration;

use uwu_ops::{
    read_command_key, At, Authorities, CommandProvider, Config, Desires, Handovers, Holder, Journal, JournalFault, Log,
    OnController, PostgresJournal, Program, Rebuilds,
};

const USAGE: u8 = 64;
const UNAVAILABLE: u8 = 69;
const SOFTWARE: u8 = 70;
const IO_ERROR: u8 = 74;
const CONFIG: u8 = 78;

fn main() -> ExitCode {
    let mut arguments = std::env::args_os().skip(1);
    let (command, file, rest) = (arguments.next(), arguments.next(), arguments.next());
    match (command.as_deref().and_then(OsStr::to_str), file, rest) {
        (Some("run"), None, None) => run(),
        (Some("public-key"), Some(file), None) => public_key(Path::new(&file)),
        _ => {
            // nothing is left to say when standard error is closed
            let _ = writeln!(io::stderr(), "usage: uwu-ops run | uwu-ops public-key <file>");
            ExitCode::from(USAGE)
        }
    }
}

/// The public half of the key in `file`, as the Worker's `OPS_COMMAND_KEY` holds it. The file passes the rules the
/// key `run` is handed passes, so the half of a key others could read is never shown.
fn public_key(file: &Path) -> ExitCode {
    match read_command_key(file) {
        Ok(key) => match writeln!(io::stdout(), "{}", key.public_base64url()) {
            Ok(()) => ExitCode::SUCCESS,
            Err(_) => ExitCode::from(IO_ERROR),
        },
        Err(refused) => {
            let _ = writeln!(io::stderr(), "{}: {}", refused.what, refused.why);
            ExitCode::from(CONFIG)
        }
    }
}

fn run() -> ExitCode {
    let started = At::<OnController>::now();
    let mut log = Log::new(io::stdout());
    let config = match Config::load(|name| std::env::var_os(name)) {
        Ok(config) => config,
        Err(refused) => return told(log.refused(started, refused.what, refused.why), CONFIG),
    };
    let pid = std::process::id();
    let holder = config.holder(pid, started);
    // jitter only: two runners started in the same millisecond differ by their process
    let seed = started.ms() ^ (u64::from(pid) << 32);
    let Config {
        journal,
        journal_root,
        journal_password,
        door,
        key,
        ..
    } = config;
    let door = CommandProvider::new(door, key);
    match journal_root {
        Some(root) => match PostgresJournal::connect_verified(&journal, journal_password, &root) {
            Ok(store) => serve(store, door, holder, seed, log),
            Err(fault) => journal_refused(log, fault),
        },
        None => match PostgresJournal::connect_local(&journal, journal_password) {
            Ok(store) => serve(store, door, holder, seed, log),
            Err(fault) => journal_refused(log, fault),
        },
    }
}

fn serve<S: Journal + Desires + Authorities + Handovers + Rebuilds>(
    store: S,
    door: CommandProvider,
    holder: Holder,
    seed: u64,
    mut log: Log<Stdout>,
) -> ExitCode {
    if log.started(At::<OnController>::now(), &holder).is_err() {
        return ExitCode::from(IO_ERROR);
    }
    let mut program = match Program::new(holder, seed, store, door, io::stdout()) {
        Ok(program) => program,
        Err(pace) => return told(log.refused(At::<OnController>::now(), "pace", pace.0), SOFTWARE),
    };
    loop {
        match program.turn(At::<OnController>::now) {
            Ok(wait) => thread::sleep(Duration::from_millis(wait)),
            Err(_) => return ExitCode::from(IO_ERROR),
        }
    }
}

fn journal_refused(mut log: Log<Stdout>, fault: JournalFault) -> ExitCode {
    let now = At::<OnController>::now();
    match fault {
        JournalFault::Refused(why) => told(log.refused(now, "journal", why), CONFIG),
        JournalFault::Unavailable(why) => told(log.unavailable(now, "journal", why), UNAVAILABLE),
    }
}

/// `code`, once its line is written; 74 when it could not be.
fn told(line: io::Result<()>, code: u8) -> ExitCode {
    ExitCode::from(if line.is_ok() { code } else { IO_ERROR })
}
