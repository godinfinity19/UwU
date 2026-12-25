//! `uwu-ops`, Rust Ops' runner as a Linux service (ADR-192).
//!
//! ```text
//! uwu-ops run                 steps every allocation the product wants something of, every server whose handover
//!                             waits on the product's report, and every server that waits for its reinstall, until
//!                             it is stopped
//! uwu-ops release <server>    issues one release for a managed server: the stack document it is handed, signed with
//!                             the release key it is handed (`deploy/uwu-release@.service`)
//! uwu-ops public-key <file>   prints the public half of the key in <file>, for the Worker: the command key's is its
//!                             OPS_COMMAND_KEY, the release key's its OPS_RELEASE_KEY
//! ```
//!
//! `run` reads its settings and secrets (`Config::load`), makes its first connection to the journal, then turns until
//! its service manager stops it. A stop at any moment is safe: the journal is the authority, and a lease it held ends
//! by itself. It writes one JSON line to standard output for each thing it does, and exits with sysexits' codes: 64
//! for a command line it does not know, 70 for a pace of its own build it refuses and 78 for a setting, a secret or a
//! journal that refused it, which a person must look at; 69 for a journal that did not answer and 74 for a line it
//! could not write, after which its service manager starts it again (`deploy/uwu-ops.service`). `release` writes one
//! line and exits with the same codes, 65 for a stack or a server's id no host would take, and 75 when the journal takes
//! no release for the server now.

use std::ffi::OsStr;
use std::io::{self, Stdout, Write};
use std::path::Path;
use std::process::ExitCode;
use std::thread;
use std::time::Duration;

use uwu_ops::{
    issue, read_command_key, AllocationId, At, Authorities, CommandProvider, Config, Desires, Handovers, Holder,
    Journal, JournalFault, Log, NotIssued, OnController, Order, PostgresJournal, Program, Rebuilds, ReleaseConfig,
    ReleaseKey, ReleaseReserved, Releases,
};

const USAGE: u8 = 64;
const DATA: u8 = 65;
const UNAVAILABLE: u8 = 69;
const SOFTWARE: u8 = 70;
const IO_ERROR: u8 = 74;
const NOT_NOW: u8 = 75;
const CONFIG: u8 = 78;

fn main() -> ExitCode {
    let mut arguments = std::env::args_os().skip(1);
    let (command, file, rest) = (arguments.next(), arguments.next(), arguments.next());
    match (command.as_deref().and_then(OsStr::to_str), file, rest) {
        (Some("run"), None, None) => run(),
        (Some("release"), Some(server), None) => release(AllocationId(server.to_string_lossy().into_owned())),
        (Some("public-key"), Some(file), None) => public_key(Path::new(&file)),
        _ => {
            // nothing is left to say when standard error is closed
            let _ = writeln!(
                io::stderr(),
                "usage: uwu-ops run | uwu-ops release <server> | uwu-ops public-key <file>"
            );
            ExitCode::from(USAGE)
        }
    }
}

/// The public half of the key in `file`, as the Worker holds it: the command key and the release key are in one form. The
/// file passes the rules a key handed to `run` or `release` passes, so the half of a key others could read is never shown.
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

fn release(server: AllocationId) -> ExitCode {
    let mut log = Log::new(io::stdout());
    let config = match ReleaseConfig::load(|name| std::env::var_os(name)) {
        Ok(config) => config,
        Err(refused) => {
            return told(
                log.refused(At::<OnController>::now(), refused.what, refused.why),
                CONFIG,
            )
        }
    };
    let ReleaseConfig {
        journal,
        journal_root,
        journal_password,
        key,
        stack,
    } = config;
    match journal_root {
        Some(root) => match PostgresJournal::connect_verified(&journal, journal_password, &root) {
            Ok(store) => issue_for(&server, &stack, store, key, log),
            Err(fault) => journal_refused(log, fault),
        },
        None => match PostgresJournal::connect_local(&journal, journal_password) {
            Ok(store) => issue_for(&server, &stack, store, key, log),
            Err(fault) => journal_refused(log, fault),
        },
    }
}

/// One release for `server`, under the generation the journal holds for it now.
fn issue_for<S: Authorities + Releases>(
    server: &AllocationId,
    stack: &[u8],
    mut store: S,
    mut key: ReleaseKey,
    mut log: Log<Stdout>,
) -> ExitCode {
    let now = At::<OnController>::now();
    let issued = match store.authority(server) {
        Ok(Some(authority)) => {
            let order = Order {
                allocation: server,
                generation: authority.generation,
                stack,
            };
            issue(&order, now, &mut store, &mut key)
        }
        Ok(None) => Err(NotIssued::NotTaken(ReleaseReserved::Unadopted)),
        Err(fault) => Err(NotIssued::Journal(fault)),
    };
    match issued {
        Ok(sequence) => match log.release_issued(now, server, sequence) {
            Ok(()) => ExitCode::SUCCESS,
            Err(_) => ExitCode::from(IO_ERROR),
        },
        Err(why) => told(log.release_refused(now, server, why), code_of(why)),
    }
}

fn code_of(why: NotIssued) -> u8 {
    match why {
        NotIssued::NotAStack | NotIssued::NotRunnable | NotIssued::NotAServer => DATA,
        NotIssued::Journal(JournalFault::Unavailable(_)) => UNAVAILABLE,
        NotIssued::Journal(JournalFault::Refused(_)) => CONFIG,
        NotIssued::NotTaken(_) | NotIssued::NotKept(_) | NotIssued::Unsigned => NOT_NOW,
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
