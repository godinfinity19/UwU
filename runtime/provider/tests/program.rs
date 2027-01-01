//! The two programs as their service manager and their teller start them. What needs a limits file that is Root's to
//! write is tried by hand at an install (`deploy/README.md`).

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Output, Stdio};

use uwu_provider::ledger::{look, Entry, Ledger};
use uwu_provider::told::untold;
use uwu_provider::wire::Allocation;

/// The two programs, as cargo built them for this run.
const GATEWAY: &str = env!("CARGO_BIN_EXE_uwu-provider");
const EXIT: &str = env!("CARGO_BIN_EXE_uwu-provider-exit");
/// The allocation the record of these tests speaks of.
const OF: &str = "6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13";
/// 2025-12-21 06:53:20 UTC.
const NOW: u64 = 1_766_300_000_000;

/// A program about to start with these words and these settings, and nothing of this machine's own.
fn started(program: &str, words: &[&str], settings: &[(&str, &str)]) -> Command {
    let mut command = Command::new(program);
    command.args(words).env_clear().envs(settings.iter().copied());
    command
}

/// How a program ended, what it said and what it complained of.
fn ended(program: &str, words: &[&str], settings: &[(&str, &str)]) -> (Option<i32>, String, String) {
    let Output { status, stdout, stderr } = started(program, words, settings).output().unwrap();
    let text = |bytes| String::from_utf8(bytes).unwrap();
    (status.code(), text(stdout), text(stderr))
}

/// A record with one line after its opening, gone when its test ends.
struct Record(PathBuf);

impl Record {
    /// Its line lets go of a lost order.
    fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(format!("uwu-program-{}-{name}", std::process::id()));
        let lost = Entry::Lost {
            allocation: Allocation::parse(OF).unwrap(),
        };
        drop(Ledger::create(&path, NOW, vec![lost]).unwrap());
        Record(path)
    }

    /// Its path, as a command line takes it.
    fn at(&self) -> &str {
        self.0.to_str().unwrap()
    }

    /// The mark of its first `lines` lines.
    fn mark(&self, lines: usize) -> String {
        untold(&look(&self.0).unwrap().1[..lines], None).1.written()
    }
}

/// Takes the file away, a failed test's too.
impl Drop for Record {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

#[test]
fn refuses_a_command_line_it_does_not_know() {
    for words in [
        &[] as &[&str],
        &["serve"],
        &["run", "now"],
        &["untold"],
        &["untold", "record"],
    ] {
        let (code, out, trouble) = ended(GATEWAY, words, &[]);
        assert_eq!((code, out.as_str()), (Some(64), ""), "{words:?}");
        assert!(trouble.starts_with("usage: "), "{trouble}");
    }
}

#[test]
fn starts_nothing_without_its_settings_and_names_the_one_that_is_missing() {
    let (code, out, _) = ended(GATEWAY, &["run"], &[]);
    let line: serde_json::Value = serde_json::from_str(&out).unwrap();
    assert_eq!(
        (code, &line["event"], &line["what"]),
        (Some(78), &"refused".into(), &"UWU_PROVIDER_LIMITS".into())
    );
    for words in ["open-record", "compare"] {
        let (code, _, trouble) = ended(GATEWAY, &[words], &[]);
        assert_eq!(code, Some(78));
        assert!(trouble.starts_with("UWU_PROVIDER_LIMITS: "), "{trouble}");
    }
    let (code, out, _) = ended(EXIT, &[], &[]);
    assert_eq!(code, Some(78));
    assert!(out.contains("UWU_PROVIDER_EXIT_PORT"), "{out}");
}

#[test]
fn tells_a_record_from_a_mark_on() {
    let record = Record::new("told");
    let lost = format!("2025-12-21 06:53 UTC  Nothing came of the order for {OF}.\n");
    let opened = "2025-12-21 06:53 UTC  The record was opened.\n";
    let (first, whole) = (record.mark(1), record.mark(2));
    let elsewhere = format!("{NOW}-9-{}", "0f".repeat(32));
    let back =
        "THE RECORD WENT BACK: line 9 was told and is not in it. The gateway starts on it no more. All it holds now:";
    let cases = [
        ("-", format!("{whole}\n{opened}{lost}")),
        (&first, format!("{whole}\n{lost}")),
        (&whole, format!("{whole}\n")),
        (&elsewhere, format!("{whole}-back\n{back}\n{opened}{lost}")),
    ];
    for (mark, told) in cases {
        let (code, out, _) = ended(GATEWAY, &["untold", record.at(), mark], &[]);
        assert_eq!((code, out), (Some(0), told), "{mark}");
    }
}

#[test]
fn tells_nothing_of_a_record_or_a_mark_it_cannot_read() {
    let record = Record::new("unreadable");
    let (code, out, trouble) = ended(GATEWAY, &["untold", record.at(), "yesterday"], &[]);
    assert_eq!((code, out.as_str()), (Some(64), ""), "{trouble}");
    let nowhere = record.0.with_extension("none");
    let (code, _, trouble) = ended(GATEWAY, &["untold", nowhere.to_str().unwrap(), "-"], &[]);
    assert_eq!(code, Some(65), "{trouble}");
    // each line carries the mark of the one before it, so the line after the changed one says so
    let changed = std::fs::read_to_string(&record.0).unwrap();
    let changed = changed.replacen(&NOW.to_string(), &(NOW + 1).to_string(), 1);
    std::fs::write(&record.0, changed).unwrap();
    let (code, out, trouble) = ended(GATEWAY, &["untold", record.at(), "-"], &[]);
    assert_eq!((code, out.as_str()), (Some(65), ""));
    assert!(trouble.contains("line 2 "), "{trouble}");
}

/// Stopped when its test ends, however it ends.
struct Running(Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill().and_then(|()| self.0.wait());
    }
}

#[test]
fn the_way_out_listens_on_this_machine_and_opens_to_nobody_else() {
    let taken = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = taken.local_addr().unwrap().port().to_string();
    let settings = [("UWU_PROVIDER_EXIT_PORT", port.as_str())];
    let (code, out, _) = ended(EXIT, &[], &settings);
    assert_eq!(code, Some(69), "{out}");
    drop(taken);

    let mut exit = Running(started(EXIT, &[], &settings).stdout(Stdio::piped()).spawn().unwrap());
    let mut log = BufReader::new(exit.0.stdout.take().unwrap());
    let mut line = String::new();
    log.read_line(&mut line).unwrap();
    assert!(line.contains(&format!("\"listening\":\"127.0.0.1:{port}\"")), "{line}");
    let mut caller = TcpStream::connect(format!("127.0.0.1:{port}")).unwrap();
    caller.write_all(b"CONNECT example.com:443 HTTP/1.1\r\n\r\n").unwrap();
    let mut answer = String::new();
    caller.read_to_string(&mut answer).unwrap();
    assert!(answer.starts_with("HTTP/1.1 403 "), "{answer}");
    // what it wrote is read once it has ended, so a line it owes is missing here and nothing waits for it
    drop(exit);
    let mut written = String::new();
    log.read_to_string(&mut written).unwrap();
    assert!(written.contains("example.com:443"), "{written}");
}
