//! The disk under a host, and what a power cut leaves of it: a file holds the bytes it was last synced with, and a
//! folder the names. Of the names changed since, the kernel may have written any, so a test says which. With a name it has
//! written how long the file had become and not its bytes, which are zeros until then (seen on ext4, in a copy of a disk
//! taken as a host ran).

use std::cell::{Cell, RefCell};
use std::collections::{BTreeMap, HashMap};
use std::ffi::{OsStr, OsString};
use std::fs::{self, File};
use std::io;
use std::os::fd::AsRawFd;
use std::os::unix::fs::{symlink, MetadataExt};
use std::panic::{catch_unwind, resume_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};

use uwu_agent::Durable;

/// The host went down: the process ended there, and only its disk is left.
struct PowerCut;

pub fn go_down() -> ! {
    resume_unwind(Box::new(PowerCut))
}

/// What `run` came to, or none when the host went down under it.
pub fn unless_it_goes_down<T>(run: impl FnOnce() -> T) -> Option<T> {
    match catch_unwind(AssertUnwindSafe(run)) {
        Ok(came_to) => Some(came_to),
        Err(end) if end.is::<PowerCut>() => None,
        Err(end) => resume_unwind(end),
    }
}

/// Which of the names nothing synced the kernel had written by itself when the power went.
pub type Reached = fn(&OsStr) -> bool;

type Names = BTreeMap<OsString, Named>;

/// What a name in a folder stands for.
#[derive(Clone, Debug, PartialEq)]
enum Named {
    File(u64),
    Folder(u64),
    Link(PathBuf),
}

/// What is left under a name.
enum Left {
    File(Vec<u8>),
    Folder(BTreeMap<OsString, Left>),
    Link(PathBuf),
}

#[derive(Debug, Default)]
pub struct Platter {
    /// As last synced, by the file's own number.
    bytes: RefCell<HashMap<u64, Vec<u8>>>,
    names: RefCell<HashMap<u64, Names>>,
    /// Open, so that no number here is ever another file's.
    held: RefCell<HashMap<u64, File>>,
    /// The power goes when a sync is asked for after this many more, and at none when nothing is said.
    pub lasts: Cell<Option<u32>>,
    /// None of them, when nothing is said.
    pub reached: Cell<Option<Reached>>,
}

impl Durable for Platter {
    fn sync_file(&self, file: &File) -> io::Result<()> {
        self.stand();
        self.keep_file(file.try_clone()?)
    }

    fn sync_folder(&self, folder: &Path) -> io::Result<()> {
        self.stand();
        self.keep_folder(folder)
    }
}

impl Platter {
    fn stand(&self) {
        match self.lasts.get() {
            Some(0) => go_down(),
            more => self.lasts.set(more.map(|more| more - 1)),
        }
    }

    /// The power went and the host is up again: `folder` holds what its disk kept.
    pub fn cut(&self, folder: &Path) {
        self.lasts.set(None);
        let left = self.left(number(folder), Some(folder));
        for name in names_in(folder).unwrap_or_else(|e| panic!("{e}")).into_keys() {
            let path = folder.join(name);
            let is_folder = path.symlink_metadata().is_ok_and(|found| found.is_dir());
            let gone = if is_folder {
                fs::remove_dir_all(path)
            } else {
                fs::remove_file(path)
            };
            gone.unwrap_or_else(|e| panic!("{e}"));
        }
        self.write(folder, left)
            .unwrap_or_else(|e| panic!("what a power cut left: {e}"));
    }

    /// What is left in a folder, which is still at this path when there is one.
    fn left(&self, folder: u64, at: Option<&Path>) -> BTreeMap<OsString, Left> {
        let reached = |name: &OsString| self.reached.get().is_some_and(|reached| reached(name));
        let mut names = self.names.borrow().get(&folder).cloned().unwrap_or_default();
        if let Some(now) = at.and_then(|at| names_in(at).ok()) {
            names.retain(|name, _| now.contains_key(name) || !reached(name));
            names.extend(now.into_iter().filter(|(name, _)| reached(name)));
        }
        let left = |(name, named): (OsString, Named)| {
            let left = match named {
                Named::File(file) => {
                    let now = at.filter(|_| reached(&name)).map(|at| at.join(&name));
                    Left::File(self.bytes_left(file, now.as_deref()))
                }
                Named::Folder(of) => {
                    let at = at.map(|at| at.join(&name)).filter(|at| at.exists() && number(at) == of);
                    Left::Folder(self.left(of, at.as_deref()))
                }
                Named::Link(to) => Left::Link(to),
            };
            (name, left)
        };
        names.into_iter().map(left).collect()
    }

    /// What a file holds, which is still at this path when its length was written.
    fn bytes_left(&self, file: u64, at: Option<&Path>) -> Vec<u8> {
        let mut bytes = self.bytes.borrow().get(&file).cloned().unwrap_or_default();
        let grown = at.and_then(|at| at.metadata().ok()).map_or(0, |now| now.len() as usize);
        bytes.resize(grown.max(bytes.len()), 0);
        bytes
    }

    fn write(&self, folder: &Path, left: BTreeMap<OsString, Left>) -> io::Result<()> {
        for (name, left) in left {
            let path = folder.join(name);
            match left {
                Left::File(bytes) => {
                    fs::write(&path, bytes)?;
                    self.keep_file(File::open(&path)?)?;
                }
                Left::Folder(left) => {
                    fs::create_dir(&path)?;
                    self.write(&path, left)?;
                }
                Left::Link(to) => symlink(to, &path)?,
            }
        }
        self.keep_folder(folder)
    }

    fn keep_file(&self, file: File) -> io::Result<()> {
        let bytes = fs::read(format!("/proc/self/fd/{}", file.as_raw_fd()))?;
        self.bytes.borrow_mut().insert(file.metadata()?.ino(), bytes);
        self.hold(file)
    }

    fn keep_folder(&self, folder: &Path) -> io::Result<()> {
        let names = names_in(folder)?;
        for (name, named) in &names {
            if !matches!(named, Named::Link(_)) {
                self.hold(File::open(folder.join(name))?)?;
            }
        }
        self.names.borrow_mut().insert(number(folder), names);
        self.hold(File::open(folder)?)
    }

    fn hold(&self, file: File) -> io::Result<()> {
        let number = file.metadata()?.ino();
        self.held.borrow_mut().entry(number).or_insert(file);
        Ok(())
    }
}

fn number(path: &Path) -> u64 {
    path.metadata()
        .unwrap_or_else(|e| panic!("{}: {e}", path.display()))
        .ino()
}

fn names_in(folder: &Path) -> io::Result<Names> {
    let mut names = Names::new();
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let found = entry.metadata()?;
        let named = match found.file_type() {
            kind if kind.is_symlink() => Named::Link(fs::read_link(entry.path())?),
            kind if kind.is_dir() => Named::Folder(found.ino()),
            _ => Named::File(found.ino()),
        };
        names.insert(entry.file_name(), named);
    }
    Ok(names)
}
