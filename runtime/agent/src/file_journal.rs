//! The agent's journal on the host's disk: one line an entry, written and synced before the agent goes on, so what the
//! journal says was done was done. A last line a crash cut short is cut off when the journal opens; any other line that
//! does not read stops the agent rather than being skipped.

use std::fs::{File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::Path;

use crate::install::Entry;
use crate::release::{ReleaseId, Sequence};

#[derive(Debug)]
pub enum JournalError {
    Io(io::Error),
    /// A whole line, counted from 1, that is no entry.
    Unreadable {
        line: usize,
    },
}

impl From<io::Error> for JournalError {
    fn from(error: io::Error) -> Self {
        JournalError::Io(error)
    }
}

#[derive(Debug)]
pub struct FileJournal {
    file: File,
    entries: Vec<Entry>,
}

impl FileJournal {
    pub fn open(path: &Path) -> Result<Self, JournalError> {
        let is_new = !path.exists();
        let mut file = OpenOptions::new().read(true).append(true).create(true).open(path)?;
        if is_new {
            sync_parent(path)?;
        }
        let mut text = String::new();
        file.read_to_string(&mut text)?;
        let whole = text.rfind('\n').map_or(0, |end| end + 1);
        if whole < text.len() {
            file.set_len(whole as u64)?;
            file.sync_data()?;
        }
        let entries = text
            .get(..whole)
            .unwrap_or_default()
            .lines()
            .enumerate()
            .map(|(at, line)| read_entry(line).ok_or(JournalError::Unreadable { line: at + 1 }))
            .collect::<Result<Vec<_>, _>>()?;
        Ok(FileJournal { file, entries })
    }

    pub fn append(&mut self, entry: &Entry) -> Result<(), JournalError> {
        writeln!(self.file, "{}", line_of(entry))?;
        self.file.sync_data()?;
        self.entries.push(entry.clone());
        Ok(())
    }

    pub fn entries(&self) -> &[Entry] {
        &self.entries
    }
}

/// A new file is only durable once its directory's entry is.
fn sync_parent(path: &Path) -> io::Result<()> {
    match path.parent() {
        Some(dir) if !dir.as_os_str().is_empty() => File::open(dir)?.sync_all(),
        _ => Ok(()),
    }
}

fn line_of(entry: &Entry) -> String {
    match entry {
        Entry::Begun { release, sequence } => format!("begun {} {}", release.as_str(), sequence.0),
        Entry::StepDone { release, step } => format!("done {} {step}", release.as_str()),
        Entry::Healthy(r) => format!("healthy {}", r.as_str()),
        Entry::Unhealthy(r) => format!("unhealthy {}", r.as_str()),
        Entry::RolledBack { from, to } => format!("rolled-back {} {}", from.as_str(), to.as_str()),
    }
}

fn read_entry(line: &str) -> Option<Entry> {
    let id = |text: &str| ReleaseId::parse(text).ok();
    let words: Vec<&str> = line.split(' ').collect();
    match words.as_slice() {
        ["begun", r, sequence] => Some(Entry::Begun {
            release: id(r)?,
            sequence: Sequence(sequence.parse().ok()?),
        }),
        ["done", r, step] => Some(Entry::StepDone {
            release: id(r)?,
            step: step.parse().ok()?,
        }),
        ["healthy", r] => id(r).map(Entry::Healthy),
        ["unhealthy", r] => id(r).map(Entry::Unhealthy),
        ["rolled-back", from, to] => Some(Entry::RolledBack {
            from: id(from)?,
            to: id(to)?,
        }),
        _ => None,
    }
}
