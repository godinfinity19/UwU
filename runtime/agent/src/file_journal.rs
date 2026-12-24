//! The agent's journal on the host's disk: one line an entry, written and synced before the agent goes on, so what the
//! journal says was done was done. A last line cut short is no entry, and is cut off before the next is written; any
//! other line that does not read stops the agent rather than being skipped.

use std::fs::{File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::Path;
use std::rc::Rc;

use crate::disk::Durable;
use crate::release::{Digest, ReleaseId, Sequence, NONE};
use crate::standing::{Begun, Entry};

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

/// Opened in the agent's home only (`Home`), where nobody else can put a file or a link in its place.
#[derive(Debug)]
pub(crate) struct FileJournal {
    file: File,
    disk: Rc<dyn Durable>,
    /// How long the file is with nothing but the entries in it.
    whole: u64,
    entries: Vec<Entry>,
}

impl FileJournal {
    /// The journal there, or a new one, whose name whoever opened it has yet to sync.
    pub fn open(path: &Path, disk: Rc<dyn Durable>) -> Result<Self, JournalError> {
        let mut file = OpenOptions::new().read(true).append(true).create(true).open(path)?;
        // a line written by an agent stopped before it synced it is gone by from here on, so it must stay
        disk.sync_file(&file)?;
        let mut text = String::new();
        file.read_to_string(&mut text)?;
        let whole = text.rfind('\n').map_or(0, |end| end + 1);
        let entries = text
            .get(..whole)
            .unwrap_or_default()
            .lines()
            .enumerate()
            .map(|(at, line)| read_entry(line).ok_or(JournalError::Unreadable { line: at + 1 }))
            .collect::<Result<Vec<_>, _>>()?;
        Ok(FileJournal {
            file,
            disk,
            whole: whole as u64,
            entries,
        })
    }

    pub fn append(&mut self, entry: Entry) -> Result<(), JournalError> {
        // A crash, or an append the disk refused, may have left half a line, and this one would be glued to it.
        if self.file.metadata()?.len() != self.whole {
            self.file.set_len(self.whole)?;
        }
        let line = format!("{}\n", line_of(&entry));
        self.file.write_all(line.as_bytes())?;
        self.disk.sync_file(&self.file)?;
        self.whole += line.len() as u64;
        self.entries.push(entry);
        Ok(())
    }

    pub fn entries(&self) -> &[Entry] {
        &self.entries
    }
}

fn line_of(entry: &Entry) -> String {
    match entry {
        Entry::Begun(begun) => format!(
            "begun {} {} {} {}",
            begun.release.as_str(),
            begun.sequence.0,
            begun.digest.as_str(),
            begun.rollback.as_ref().map_or(NONE, ReleaseId::as_str)
        ),
        Entry::Tried { release, step } => format!("tried {} {step}", release.as_str()),
        Entry::StepDone { release, step } => format!("done {} {step}", release.as_str()),
        Entry::Healthy(r) => format!("healthy {}", r.as_str()),
        Entry::Unhealthy(r) => format!("unhealthy {}", r.as_str()),
        Entry::Withdrawn(r) => format!("withdrawn {}", r.as_str()),
        Entry::GoingBack(r) => format!("going-back {}", r.as_str()),
        Entry::RolledBack { from, to } => format!("rolled-back {} {}", from.as_str(), to.as_str()),
    }
}

fn read_entry(line: &str) -> Option<Entry> {
    let id = |text: &str| ReleaseId::parse(text).ok();
    let words: Vec<&str> = line.split(' ').collect();
    match words.as_slice() {
        ["begun", r, sequence, digest, rollback] => Some(Entry::Begun(Begun {
            release: id(r)?,
            sequence: Sequence(sequence.parse().ok()?),
            digest: Digest::from_hex(digest).ok()?,
            rollback: if *rollback == NONE { None } else { Some(id(rollback)?) },
        })),
        ["tried", r, step] => Some(Entry::Tried {
            release: id(r)?,
            step: step.parse().ok()?,
        }),
        ["done", r, step] => Some(Entry::StepDone {
            release: id(r)?,
            step: step.parse().ok()?,
        }),
        ["healthy", r] => id(r).map(Entry::Healthy),
        ["unhealthy", r] => id(r).map(Entry::Unhealthy),
        ["withdrawn", r] => id(r).map(Entry::Withdrawn),
        ["going-back", r] => id(r).map(Entry::GoingBack),
        ["rolled-back", from, to] => Some(Entry::RolledBack {
            from: id(from)?,
            to: id(to)?,
        }),
        _ => None,
    }
}
