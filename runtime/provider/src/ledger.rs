//! The gateway's own record of every order, end and wipe it sent (ADR-249), outside the database, so that a database
//! that is broken into, restored or wrong cannot make it forget one. A line is on the disk before what it says leaves;
//! each line holds the digest of the one before it, so a line changed or taken out from among them is seen at the next
//! start, and lines missing from the end by the mark of what was told of them (`Mark`), which others keep.

mod book;
mod mark;

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

pub use book::{Book, Entry, Fate, Line, Sent, Standing};
pub use mark::Mark;

/// A command takes two or three lines of some 250 bytes each, so there is room for about ninety thousand of them.
const FILE_MAX: u64 = 64 * 1024 * 1024;

/// Where lines are kept: each on the disk by the time `keep` answers.
pub trait Page {
    /// Writes the line and waits until the disk has it.
    fn keep(&mut self, line: &[u8]) -> io::Result<()>;
}

/// The record's file. Waiting for the disk takes a moment for each line; without it a power cut could make the gateway
/// forget a server it had just bought.
impl Page for File {
    fn keep(&mut self, line: &[u8]) -> io::Result<()> {
        self.write_all(line)?;
        self.sync_data()
    }
}

/// Why a record is not started from.
#[derive(Debug)]
pub enum Unreadable {
    /// There is none. A gateway without its record does not know what stands, so it makes none by itself.
    Missing,
    File(io::Error),
    /// The line of this number is not the one that was written.
    Changed(u64),
    /// Lines a person was told of are not in it.
    WentBack,
}

/// The line could not be kept. Nothing may be sent any more, since what the file holds now is not known.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Unwritten;

/// The record while the gateway runs: the file, and the count of what it says.
pub struct Ledger {
    page: Box<dyn Page + Send>,
    book: Book,
    stopped: bool,
}

impl Ledger {
    /// A new record at `path`, which must not exist, of what stands already.
    pub fn create(path: &Path, now_ms: u64, stands: Vec<Entry>) -> io::Result<Self> {
        let mut book = Book::default();
        let mut bytes = Vec::new();
        for entry in std::iter::once(Entry::Opened).chain(stands) {
            let line = book.next(now_ms, entry);
            bytes.extend(line.written()?);
            book.take(line);
        }
        // whole under another name first: a record is either there with every server in it or not there
        let draft = path.with_extension("new");
        let mut options = OpenOptions::new();
        options.write(true).create(true).truncate(true).mode(0o600);
        options.open(&draft)?.keep(&bytes)?;
        fs::hard_link(&draft, path)?;
        fs::remove_file(&draft)?;
        if let Some(folder) = path.parent() {
            File::open(folder)?.sync_all()?;
        }
        Ok(Ledger::on(appended(path)?, book))
    }

    /// The record at `path`, checked line by line and against how far it was `told`. A last line without its end was
    /// never whole, and what it says never left, so it is cut off.
    pub fn open(path: &Path, told: Option<&Mark>) -> Result<Self, Unreadable> {
        let mut file = appended(path).map_err(unopened)?;
        file.seek(SeekFrom::Start(0)).map_err(Unreadable::File)?;
        let bytes = everything(&mut file)?;
        let whole = whole(&bytes);
        let (book, lines) = read(whole)?;
        if told.is_some_and(|mark| !mark.is_kept_by(&lines)) {
            return Err(Unreadable::WentBack);
        }
        if whole.len() < bytes.len() {
            let length = u64::try_from(whole.len()).unwrap_or(FILE_MAX);
            file.set_len(length)
                .and_then(|()| file.sync_all())
                .map_err(Unreadable::File)?;
        }
        Ok(Ledger::on(file, book))
    }

    /// A record whose lines so far are `bytes`, kept on `page`.
    pub fn over(page: Box<dyn Page + Send>, bytes: &[u8]) -> Result<Self, Unreadable> {
        Ok(Ledger {
            page,
            book: read(whole(bytes))?.0,
            stopped: false,
        })
    }

    /// The record once its file is open and read.
    fn on(file: File, book: Book) -> Self {
        Ledger {
            page: Box::new(file),
            book,
            stopped: false,
        }
    }

    /// Keeps `entry`, and answers once it is on the disk.
    pub fn write(&mut self, now_ms: u64, entry: Entry) -> Result<(), Unwritten> {
        if self.stopped {
            return Err(Unwritten);
        }
        let line = self.book.next(now_ms, entry);
        let kept = line.written().and_then(|bytes| self.page.keep(&bytes));
        if kept.is_err() {
            self.stopped = true;
            return Err(Unwritten);
        }
        self.book.take(line);
        Ok(())
    }

    /// Whether a line could not be kept, after which nothing more is.
    pub fn is_stopped(&self) -> bool {
        self.stopped
    }

    /// What the record says by now.
    pub fn book(&self) -> &Book {
        &self.book
    }
}

/// The record at `path` and its lines, read and left as they are: the gateway may be writing the next one.
pub fn look(path: &Path) -> Result<(Book, Vec<Line>), Unreadable> {
    let mut file = File::open(path).map_err(unopened)?;
    read(whole(&everything(&mut file)?))
}

/// Opens the record so that lines can only be added at its end.
fn appended(path: &Path) -> io::Result<File> {
    OpenOptions::new().read(true).append(true).open(path)
}

/// Tells a record that is not there from one that could not be opened. The first needs a person, the second another try.
fn unopened(error: io::Error) -> Unreadable {
    match error.kind() {
        io::ErrorKind::NotFound => Unreadable::Missing,
        _ => Unreadable::File(error),
    }
}

/// The whole file, as long as it is no larger than a record may be.
fn everything(file: &mut File) -> Result<Vec<u8>, Unreadable> {
    let mut bytes = Vec::new();
    file.take(FILE_MAX + 1)
        .read_to_end(&mut bytes)
        .map_err(Unreadable::File)?;
    if u64::try_from(bytes.len()).map_or(true, |length| length > FILE_MAX) {
        return Err(Unreadable::File(io::Error::from(io::ErrorKind::FileTooLarge)));
    }
    Ok(bytes)
}

/// The bytes up to the end of the last whole line.
fn whole(bytes: &[u8]) -> &[u8] {
    let end = bytes.iter().rposition(|byte| *byte == b'\n').map_or(0, |at| at + 1);
    &bytes[..end]
}

/// Reads the record line by line and stops at the first one that is not as it was written.
fn read(bytes: &[u8]) -> Result<(Book, Vec<Line>), Unreadable> {
    let mut book = Book::default();
    let mut lines = Vec::new();
    for line in bytes.split_inclusive(|byte| *byte == b'\n') {
        let line = book.follows(line).ok_or(Unreadable::Changed(book.lines() + 1))?;
        lines.push(line.clone());
        book.take(line);
    }
    if lines.is_empty() {
        return Err(Unreadable::Changed(1));
    }
    Ok((book, lines))
}
