//! `uwu-provider`, the gateway as a Linux service, and the looks that are taken at its record (ADR-249).
//!
//! ```text
//! uwu-provider run                     takes Rust Ops' commands until it is stopped
//! uwu-provider open-record             begins a record, where there is none, with what stands at the provider
//! uwu-provider compare                 holds everything at the provider against the record, tries the readings an order
//!                                      begins with, and prints each thing a person has to look at
//! uwu-provider untold <record> <mark>  prints the mark that stands now, then each line of <record> after <mark> in
//!                                      words; `-` is the mark of a record nothing was told of
//! ```
//!
//! `run` binds its port before it opens its record, and `open-record` binds the same one, so no two programs count in
//! one record. It writes one JSON line to standard output for each thing it does. The codes are sysexits': 64 for a
//! command line it does not know, 65 for a record that is missing or was changed, 78 for a setting, a secret or a
//! journal that refused it, all of which a person must look at; 69 for a port, a journal or a provider that did not
//! answer and 74 for a record that could not be read or written, after which its service manager starts it again.
//! `compare` exits with 1 when it printed anything to look at (`deploy/README.md`).

use std::env;
use std::ffi::OsString;
use std::io::{self, Write};
use std::net::{Ipv4Addr, TcpListener};
use std::path::Path;
use std::process::{self, ExitCode};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime};

use uwu_database::Fault;
use uwu_listener::serve;
use uwu_provider::config::{load_reader, Common, Config};
use uwu_provider::contabo::{Accounts, Contabo};
use uwu_provider::door::{Door, MANNERS};
use uwu_provider::gate::{Gate, Parts};
use uwu_provider::journal::{Journal, PostgresJournal};
use uwu_provider::ledger::{look, Ledger, Mark, Unreadable};
use uwu_provider::log::{now_ms, Line, Log};
use uwu_provider::servers::{Provider, Trouble};
use uwu_provider::standing::{compare, opening, Unfinished, Unpriced};
use uwu_provider::told::untold;
use uwu_provider::Day;
use uwu_settings::Refused;

/// What the program ends with. The service manager reads these numbers: after some it starts the gateway again, and
/// after the others it waits for a person.
const DIFFERS: u8 = 1;
/// A word on the command line that the program does not know.
const USAGE: u8 = 64;
/// The record is missing, damaged or altered.
const DATA: u8 = 65;
/// The port, the database or the provider could not be had.
const UNAVAILABLE: u8 = 69;
/// Something could not be written.
const IO_ERROR: u8 = 74;
/// A setting, a secret or a right that only a person can mend.
const CONFIG: u8 = 78;

/// What is shown to somebody who started the program with other words.
const USAGE_IS: &str =
    "usage: uwu-provider run | uwu-provider open-record | uwu-provider compare | uwu-provider untold <record> <mark>";
/// Who alone may write the limits file.
const ROOT: u32 = 0;
/// How often the running gateway is asked whether its record can still be written.
const WATCHED_EVERY: Duration = Duration::from_secs(1);
/// How long the answer of the command that stopped the gateway has to leave.
const LAST_WORD: Duration = Duration::from_secs(1);

/// Why a program ended, and the code it ends with.
struct Stop {
    code: u8,
    what: &'static str,
    why: String,
}

/// Makes one, whatever kind of text the reason comes in.
fn stop(code: u8, what: &'static str, why: impl Into<String>) -> Stop {
    let why = why.into();
    Stop { code, what, why }
}

/// A setting or a secret that is not as it should be. Starting again would not mend it.
impl From<Refused> for Stop {
    fn from(refused: Refused) -> Self {
        stop(CONFIG, refused.what, refused.why)
    }
}

/// The database: one that does not answer is tried again, one that says no is for a person.
impl From<Fault> for Stop {
    fn from(fault: Fault) -> Self {
        match fault {
            Fault::Unavailable(why) => stop(UNAVAILABLE, "the journal", format!("{why:?}")),
            Fault::Refused(why) => stop(CONFIG, "the journal", why),
        }
    }
}

/// The gateway's record. Without it, or with a changed one, nobody knows what stands, so the gateway does not start.
impl From<Unreadable> for Stop {
    fn from(unreadable: Unreadable) -> Self {
        let record = "the record";
        match unreadable {
            Unreadable::Missing => stop(DATA, record, "there is none: open one, as deploy/README.md says"),
            Unreadable::Changed(line) => stop(DATA, record, format!("line {line} is not as it was written")),
            Unreadable::WentBack => stop(DATA, record, "lines that were told are not in it: see deploy/README.md"),
            Unreadable::File(error) => stop(IO_ERROR, record, error.to_string()),
        }
    }
}

/// The provider did not answer, or said no. Only looks end this way, so nothing was changed there.
impl From<Trouble> for Stop {
    fn from(trouble: Trouble) -> Self {
        stop(UNAVAILABLE, "the provider", trouble.words())
    }
}

/// The daily look did not get to its end.
impl From<Unfinished> for Stop {
    fn from(unfinished: Unfinished) -> Self {
        match unfinished {
            Unfinished::Provider(trouble) => trouble.into(),
            Unfinished::Record(unreadable) => unreadable.into(),
            Unfinished::Clock => stop(DATA, "the clock", "it stands before 1970"),
        }
    }
}

/// What was to be shown could not be written out.
impl From<io::Error> for Stop {
    fn from(error: io::Error) -> Self {
        stop(IO_ERROR, "standard output", error.to_string())
    }
}

/// Reads which of the four things is wanted, does it, and ends with its number.
fn main() -> ExitCode {
    let arguments: Vec<OsString> = env::args_os().skip(1).collect();
    let words: Vec<&str> = arguments.iter().map(|word| word.to_str().unwrap_or_default()).collect();
    let ended = match words[..] {
        ["run"] => return run(),
        ["open-record"] => open_record(),
        ["compare"] => compare_all(),
        ["untold", record, mark] => tell(Path::new(record), mark),
        _ => Err(stop(USAGE, "usage", USAGE_IS)),
    };
    ended.unwrap_or_else(|Stop { code, what, why }| {
        // nothing is left to say when standard error is closed
        let _ = writeln!(io::stderr(), "{what}: {why}");
        ExitCode::from(code)
    })
}

/// Settings come from the program's surroundings, where its service unit puts them.
fn setting(name: &str) -> Option<OsString> {
    env::var_os(name)
}

/// Takes the gateway's port, on this machine alone. A second gateway cannot have it, so two never count at once.
fn listen(port: u16) -> Result<TcpListener, Stop> {
    let taken = |_| {
        stop(
            UNAVAILABLE,
            "the port",
            "it is taken, by a gateway that runs already or by another program",
        )
    };
    TcpListener::bind((Ipv4Addr::LOCALHOST, port)).map_err(taken)
}

/// The gateway itself. It runs until it is stopped, and says in the log why it ended.
fn run() -> ExitCode {
    let log = Arc::new(Log::new(io::stdout()));
    let Stop { code, what, why } = match take_commands(&log) {
        Ok(()) => stop(UNAVAILABLE, "the port", "listening ended"),
        Err(stop) => stop,
    };
    log.write(&Line::Refused { what, why: &why });
    ExitCode::from(code)
}

/// Everything that has to be right before the first command is taken: settings, port, record and database, in that
/// order.
fn take_commands(log: &Arc<Log>) -> Result<(), Stop> {
    let mut config = Config::load(&setting, ROOT)?;
    let listener = listen(config.common.port)?;
    let ledger = Ledger::open(&config.common.record, config.told.as_ref())?;
    let password = config.journal.password.take();
    let settings = &config.journal.settings;
    match &config.journal.root {
        Some(root) => {
            let journal = PostgresJournal::connect_verified(settings, password, root)?;
            answer(listener, journal, ledger, config, log)
        }
        None => {
            let journal = PostgresJournal::connect_local(settings, password)?;
            answer(listener, journal, ledger, config, log)
        }
    }
}

/// Opens the door and answers Rust Ops. Beside it a watcher ends the program once a line of the record could not be
/// kept, so that it starts again from what the disk really holds.
fn answer(
    listener: TcpListener,
    journal: impl Journal + 'static,
    ledger: Ledger,
    config: Config,
    log: &Arc<Log>,
) -> Result<(), Stop> {
    log.write(&Line::Started {
        version: env!("CARGO_PKG_VERSION"),
        listening: &format!("127.0.0.1:{}", config.common.port),
        lines: Some(ledger.book().lines()),
    });
    let gate = Gate::new(Parts {
        limits: config.common.limits,
        journal,
        ledger,
        provider: Contabo::new(config.accounts, Some(config.common.exit)),
        log: Arc::clone(log),
        clock: Box::new(now_ms),
    });
    let door = Arc::new(Door::new(gate, config.ops, Arc::clone(log), Box::new(now_ms)));
    let watched = Arc::clone(&door);
    let watch = move || loop {
        thread::sleep(WATCHED_EVERY);
        if watched.is_stopped() {
            thread::sleep(LAST_WORD);
            process::exit(i32::from(IO_ERROR));
        }
    };
    let unserved = |error: io::Error| stop(IO_ERROR, "listening", error.to_string());
    thread::Builder::new().spawn(watch).map_err(unserved)?;
    serve(listener, MANNERS, move |request| door.answer(request)).map_err(unserved)
}

/// The first thing done on a new machine: writes down the servers of ours that stand already, so that the ceilings
/// count them.
fn open_record() -> Result<ExitCode, Stop> {
    let common = Common::load(&setting, ROOT)?;
    let provider = Contabo::new(Accounts::only_reading(load_reader(&setting)?), Some(common.exit));
    let _held = listen(common.port)?;
    let today = Day::at(SystemTime::now()).ok_or(stop(DATA, "the clock", "it stands before 1970"))?;
    let unpriced = |Unpriced(server)| {
        let why = format!("no product, region or price there is what server {server} is");
        stop(CONFIG, "the limits file", why)
    };
    let stands = opening(&common.limits, &provider.servers()?, &today).map_err(unpriced)?;
    let count = stands.len();
    Ledger::create(&common.record, now_ms(), stands)
        .map_err(|error| stop(IO_ERROR, "the record", error.to_string()))?;
    writeln!(
        io::stdout(),
        "The record was opened with {count} lines of what stands already."
    )?;
    Ok(ExitCode::SUCCESS)
}

/// The daily look. It prints each thing a person has to see, and ends with 1 when there was any. One that was stopped
/// prints what it had found until then, and ends with the number of what stopped it.
fn compare_all() -> Result<ExitCode, Stop> {
    let common = Common::load(&setting, ROOT)?;
    let provider = Contabo::new(Accounts::only_reading(load_reader(&setting)?), Some(common.exit));
    let look = compare(&common.limits, &provider, &common.record, SystemTime::now());
    write!(io::stdout(), "{look}")?;
    match look.stopped {
        Some(unfinished) => Err(unfinished.into()),
        None if look.found.is_empty() => Ok(ExitCode::SUCCESS),
        None => Ok(ExitCode::from(DIFFERS)),
    }
}

/// Turns the record's new lines into sentences for the mails, with the mark that says how far they go.
fn tell(record: &Path, mark: &str) -> Result<ExitCode, Stop> {
    let known = match mark {
        "-" => None,
        _ => Some(Mark::parse(mark).ok_or(stop(USAGE, "the mark", "it is none this program wrote"))?),
    };
    let (_, lines) = look(record)?;
    let (sentences, mark) = untold(&lines, known.as_ref());
    let mut out = io::stdout().lock();
    writeln!(out, "{}", mark.written())?;
    for sentence in sentences {
        writeln!(out, "{sentence}")?;
    }
    Ok(ExitCode::SUCCESS)
}
