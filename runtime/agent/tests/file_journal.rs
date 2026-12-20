//! The agent's journal on the host's disk: what was written before a reboot is read after it, a line the crash cut
//! short is dropped, and a line that does not read is refused out loud rather than skipped.

mod common;

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use common::release;
use uwu_agent::{next_step, Entry, FileJournal, JournalError, Next};

struct Scratch(PathBuf);

impl Scratch {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("uwu-agent-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap_or_else(|e| panic!("scratch dir: {e}"));
        Scratch(dir.join("journal"))
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        if let Some(dir) = self.0.parent() {
            let _ = fs::remove_dir_all(dir);
        }
    }
}

fn open(path: &Path) -> FileJournal {
    FileJournal::open(path).unwrap_or_else(|e| panic!("open: {e:?}"))
}

fn write(journal: &mut FileJournal, entry: Entry) {
    journal.append(&entry).unwrap_or_else(|e| panic!("append: {e:?}"));
}

#[test]
fn resumes_after_a_reboot_at_the_step_it_interrupted() {
    let scratch = Scratch::new("reboot");
    {
        let mut journal = open(&scratch.0);
        write(&mut journal, Entry::Begun(release("2026.12.20-1")));
        for step in 0..2 {
            write(
                &mut journal,
                Entry::StepDone {
                    release: release("2026.12.20-1"),
                    step,
                },
            );
        }
    } // the host goes down here
    let journal = open(&scratch.0);
    assert_eq!(journal.entries().len(), 3);
    assert!(matches!(
        next_step(&common::verified(&common::manifest()), journal.entries()),
        Next::Run { step: 2, .. }
    ));
}

#[test]
fn drops_a_line_the_crash_cut_short_and_writes_on_after_it() {
    let scratch = Scratch::new("torn");
    {
        let mut journal = open(&scratch.0);
        write(&mut journal, Entry::Begun(release("2026.12.20-1")));
    }
    let mut file = fs::OpenOptions::new()
        .append(true)
        .open(&scratch.0)
        .unwrap_or_else(|e| panic!("reopen: {e}"));
    file.write_all(b"done 2026.12.20-1 0")
        .unwrap_or_else(|e| panic!("torn write: {e}"));
    drop(file);
    let mut journal = open(&scratch.0);
    assert_eq!(journal.entries(), &[Entry::Begun(release("2026.12.20-1"))]);
    write(&mut journal, Entry::Healthy(release("2026.12.20-1")));
    let reread = open(&scratch.0);
    assert_eq!(
        reread.entries(),
        &[
            Entry::Begun(release("2026.12.20-1")),
            Entry::Healthy(release("2026.12.20-1"))
        ]
    );
}

#[test]
fn refuses_a_whole_line_it_cannot_read() {
    let scratch = Scratch::new("corrupt");
    fs::write(&scratch.0, "begun 2026.12.20-1\nrm -rf /\n").unwrap_or_else(|e| panic!("seed: {e}"));
    assert!(matches!(
        FileJournal::open(&scratch.0),
        Err(JournalError::Unreadable { line: 2 })
    ));
}

#[test]
fn reads_back_every_kind_of_entry_it_writes() {
    let scratch = Scratch::new("kinds");
    let entries = [
        Entry::Begun(release("2026.12.20-1")),
        Entry::StepDone {
            release: release("2026.12.20-1"),
            step: 3,
        },
        Entry::Unhealthy(release("2026.12.20-1")),
        Entry::RolledBack {
            from: release("2026.12.20-1"),
            to: release("2026.12.01-2"),
        },
        Entry::Healthy(release("2026.12.01-2")),
    ];
    {
        let mut journal = open(&scratch.0);
        for entry in entries.iter().cloned() {
            write(&mut journal, entry);
        }
    }
    assert_eq!(open(&scratch.0).entries(), &entries);
}
