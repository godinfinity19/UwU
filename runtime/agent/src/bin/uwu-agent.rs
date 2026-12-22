//! `uwu-agent`, the agent of one managed server as a Linux service (ADR-206).
//!
//! ```text
//! uwu-agent run    asks the product to let this host in, then where it stands, until the product says no
//! uwu-agent unit   prints the unit its service manager starts it by, so a host is brought one file (ADR-208)
//! ```
//!
//! `run` reads what its service manager hands it (`Start::read`), then turns until it is stopped or turned away. A stop
//! at any moment is safe: the key is on the disk before the product hears of it, and the product answers the same key
//! the same. It writes one JSON line to standard output for each thing it learns, and exits with 0 once it was turned
//! away for good, or with sysexits' codes: 64 for a command line it does not know and 78 for something it was handed
//! and refuses, which a person must look at; 69 for a disk that did not answer and 74 for a line it could not write,
//! after which its service manager starts it again (`deploy/uwu-agent.service`).

use std::io::{self, Write};
use std::process::ExitCode;
use std::thread;
use std::time::Duration;

use uwu_agent::{now_ms, Log, ProductDoor, Program, Start, Turn, Unready};

const USAGE: u8 = 64;
const UNAVAILABLE: u8 = 69;
const IO_ERROR: u8 = 74;
const CONFIG: u8 = 78;

const UNIT: &[u8] = include_bytes!("../../deploy/uwu-agent.service");

fn main() -> ExitCode {
    let arguments: Vec<_> = std::env::args_os().skip(1).collect();
    let ended = if arguments == ["run"] {
        run()
    } else if arguments == ["unit"] {
        io::stdout().write_all(UNIT).map(|()| ExitCode::SUCCESS)
    } else {
        // nothing is left to say when standard error is closed
        let _ = writeln!(io::stderr(), "usage: uwu-agent run|unit");
        Ok(ExitCode::from(USAGE))
    };
    ended.unwrap_or_else(|_| ExitCode::from(IO_ERROR))
}

/// An error is a line that could not be written.
fn run() -> io::Result<ExitCode> {
    let mut log = Log::new(io::stdout());
    let Start { prepared, identity } = match Start::read(|name| std::env::var_os(name)) {
        Ok(start) => start,
        Err(Unready::Refused { what, why }) => {
            log.refused(now_ms(), what, why)?;
            return Ok(ExitCode::from(CONFIG));
        }
        Err(Unready::Disk(why)) => {
            log.unavailable(now_ms(), why)?;
            return Ok(ExitCode::from(UNAVAILABLE));
        }
    };
    log.started(now_ms(), &prepared.server)?;
    let product = ProductDoor::new(&prepared.door, identity);
    let mut program = Program::new(prepared, product, io::stdout());
    loop {
        match program.turn(now_ms)? {
            Turn::Again { wait_ms } => thread::sleep(Duration::from_millis(wait_ms)),
            Turn::TurnedAway => return Ok(ExitCode::SUCCESS),
        }
    }
}
