//! The agent's home: the one directory it keeps its key, its journal and its releases in, which nobody else on the host
//! may open.
//! Applying a release goes through it (`Home::apply`), from whatever the journal says was done before.

use std::fs;
use std::io::{self, Read};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use uwu_protocol::RequestKey;

use crate::disk::Durable;
use crate::file_journal::{FileJournal, JournalError};
use crate::identity::{self, IdentityError};
use crate::install::{next_step, next_step_back, Next, Verdict, Work};
use crate::release::{Action, Component, Manifest, ReleaseId, Signature};
use crate::releases::{NotKept, Releases};
use crate::standing::{Begun, Entry, Last, Standing};
use crate::verify::{Hasher, Verified};

/// The bits of a directory's mode that let its group or anybody else in.
const OTHERS: u32 = 0o077;

/// The machine the agent works on: its clock, the allowlisted actions, and whether its components answer. What an error
/// says is written in the host's log as it is, so it holds nothing secret.
pub trait Host {
    fn now_ms(&self) -> u64;

    /// Whether the component may be run by what `artifact` names for it: its data may be past that by now (`Ran`).
    fn can_take(&self, component: Component, artifact: &Path) -> io::Result<bool>;

    /// Have on the machine the images an install of the component from `artifact` would run. It changes nothing of what
    /// runs there, so it may be asked for while work of the customer's is under way, and again until it is done.
    fn bring(&mut self, component: Component, artifact: &Path) -> io::Result<()>;

    /// Run one allowlisted action, installing from `artifact`. A step that was cut short is run again whole, so doing it
    /// twice must come to the same.
    fn run(&mut self, action: Action, artifact: &Path) -> io::Result<()>;

    /// Whether the components answer, once they had the time to start. A host that cannot tell says no.
    fn is_healthy(&mut self) -> bool;
}

/// Why a home cannot be used. Nothing is repaired here: whoever made it so may have read or changed what is in it.
#[derive(Debug)]
pub enum HomeError {
    /// Not a directory, or a link to one.
    NotADirectory,
    /// Its group or anybody on the host may open it.
    OpenToOthers,
    /// It is not the agent's own.
    OtherOwner,
    Io(io::Error),
    Journal(JournalError),
}

impl From<io::Error> for HomeError {
    fn from(error: io::Error) -> Self {
        HomeError::Io(error)
    }
}

/// Why `apply` stopped. Called again, it goes on from the journal, which alone says whether the release has ended
/// meanwhile: what stops the last way back ends it.
#[derive(Debug)]
pub enum Halt {
    /// The journal could not be written: nothing more is done that it would not know of.
    Journal(io::Error),
    /// The bytes that came are not the artifact the manifest names. Nothing was begun with them.
    NotTheArtifact,
    /// The artifact could not be read, or not be kept on the disk.
    Artifact(io::Error),
    /// The images a component would run could not be brought. Nothing was begun with them.
    Images(io::Error),
    /// A step failed. It is tried three times, then the release is taken back; so is each way back, then it is stuck.
    Step(io::Error),
}

impl From<NotKept> for Halt {
    fn from(error: NotKept) -> Self {
        match error {
            NotKept::OtherBytes => Halt::NotTheArtifact,
            NotKept::Io(error) => Halt::Artifact(error),
        }
    }
}

#[derive(Debug)]
pub struct Home {
    dir: PathBuf,
    disk: Rc<dyn Durable>,
    journal: FileJournal,
    releases: Releases,
}

impl Home {
    /// Open the agent's home on `disk`, made beforehand by whatever starts the agent. One agent at a time.
    pub fn open(dir: &Path, disk: Rc<dyn Durable>) -> Result<Self, HomeError> {
        let found = fs::symlink_metadata(dir)?;
        if !found.is_dir() {
            return Err(HomeError::NotADirectory);
        }
        if found.uid() != fs::metadata("/proc/self")?.uid() {
            return Err(HomeError::OtherOwner);
        }
        if found.mode() & OTHERS != 0 {
            return Err(HomeError::OpenToOthers);
        }
        let journal = FileJournal::open(&dir.join("journal"), disk.clone()).map_err(HomeError::Journal)?;
        let releases = Releases::open(dir, disk.clone())?;
        // at every start, whoever made them: an agent stopped before it came here left names no power cut spares
        disk.sync_folder(dir)?;
        Ok(Home {
            dir: dir.to_owned(),
            disk,
            journal,
            releases,
        })
    }

    /// The host's own key: the one kept here, or one made now, on the first boot of a clean host.
    pub fn identity(&self) -> Result<RequestKey, IdentityError> {
        identity::kept_or_made(&self.dir, &*self.disk)
    }

    pub fn journal(&self) -> &[Entry] {
        self.journal.entries()
    }

    /// The release a reboot left half applied, as it came: opened and verified again, it is finished before any other.
    pub fn half_applied(&self) -> io::Result<Option<(Vec<u8>, Signature)>> {
        self.begun_and_unsettled()
            .map(|begun| self.releases.signed(begun.sequence))
            .transpose()
    }

    /// Whether a release was begun here and has not ended.
    pub(crate) fn is_half_applied(&self) -> bool {
        self.begun_and_unsettled().is_some()
    }

    fn begun_and_unsettled(&self) -> Option<&Begun> {
        self.last().filter(|last| !last.is_settled()).map(|last| last.begun)
    }

    /// The last release begun here, and how far it went. None before the first, and in a journal nobody can explain.
    pub(crate) fn last(&self) -> Option<Last<'_>> {
        Standing::of(self.journal.entries()).ok()?.last
    }

    /// Have on the host whatever a verified release needs before anything there is changed: its artifact, kept, and the
    /// images its components would run, once each of them can take its own. What it came to when it is not one to begin;
    /// none once it may be.
    pub(crate) fn bring<H: Hasher, M: Host>(
        &mut self,
        release: &Verified<'_>,
        artifact: &mut dyn Read,
        hasher: &H,
        host: &mut M,
    ) -> Result<Option<Verdict>, Halt> {
        if let Next::Rest(verdict) = next_step(release, self.journal.entries(), host.now_ms()) {
            return Ok(Some(verdict));
        }
        self.keep(release, artifact, hasher)?;
        let kept = self.releases.artifact(release.manifest().sequence);
        for component in release.manifest().installs() {
            if !host.can_take(component, &kept).map_err(Halt::Images)? {
                return Ok(Some(Verdict::Outgrown));
            }
        }
        for component in release.manifest().installs() {
            host.bring(component, &kept).map_err(Halt::Images)?;
        }
        Ok(None)
    }

    /// Apply a verified release until nothing more is to be done for it, or it must wait (`Halt`). `artifact` is read
    /// only when the host does not hold it yet.
    pub fn apply<H: Hasher, M: Host>(
        &mut self,
        release: &Verified<'_>,
        artifact: &mut dyn Read,
        hasher: &H,
        host: &mut M,
    ) -> Result<Verdict, Halt> {
        let begun = Begun::of(release.manifest());
        let mut is_kept = false;
        loop {
            match next_step(release, self.journal.entries(), host.now_ms()) {
                Next::Rest(verdict) => return Ok(verdict),
                // Asked again once it is kept: a long download may have outlived the time to begin.
                Next::Do(Work::Begin | Work::Run { .. }) if !is_kept => {
                    self.keep(release, artifact, hasher)?;
                    is_kept = true;
                }
                Next::Do(work) => self.work(&begun, &release.manifest().actions, work, hasher, host)?,
            }
        }
    }

    /// Take back the release this host left half applied, until it is settled or must wait (`Halt`): to the healthy one
    /// before it, or, with none, only the journal closes it and what it changed stays until a newer one replaces it.
    /// `kept` is the manifest it came with, whose signature the caller checked, where the disk still has it: without one
    /// the journal says what was begun, and all there is on the host goes back.
    pub(crate) fn take_back<H: Hasher, M: Host>(
        &mut self,
        kept: Option<&Manifest>,
        hasher: &H,
        host: &mut M,
    ) -> Result<Verdict, Halt> {
        let begun = match self.last() {
            Some(last) if kept.is_none_or(|manifest| last.begun.is_of(manifest)) => last.begun.clone(),
            _ => return Ok(Verdict::Unexplained),
        };
        let all: Vec<Action> = Action::all().collect();
        let actions = kept.map_or(&all, |manifest| &manifest.actions);
        loop {
            match next_step_back(self.journal.entries()) {
                Next::Rest(verdict) => return Ok(verdict),
                Next::Do(work) => self.work(&begun, actions, work, hasher, host)?,
            }
        }
    }

    fn keep<H: Hasher>(&self, release: &Verified<'_>, artifact: &mut dyn Read, hasher: &H) -> Result<(), NotKept> {
        let needed = Standing::of(self.journal.entries())
            .ok()
            .and_then(|standing| standing.healthy)
            .map(|begun| begun.sequence);
        self.releases.keep(release, needed, artifact, hasher)
    }

    fn note(&mut self, entry: Entry) -> Result<(), Halt> {
        self.journal.append(entry).map_err(Halt::Journal)
    }

    /// `actions` are what this way of the release does to the host, on and back.
    fn work<H: Hasher, M: Host>(
        &mut self,
        begun: &Begun,
        actions: &[Action],
        work: Work,
        hasher: &H,
        host: &mut M,
    ) -> Result<(), Halt> {
        let id = || begun.release.clone();
        match work {
            Work::Begin => self.note(Entry::Begun(begun.clone()))?,
            Work::Run { step, action } => {
                self.note(Entry::Tried { release: id(), step })?;
                host.run(action, &self.releases.artifact(begun.sequence))
                    .map_err(Halt::Step)?;
                self.note(Entry::StepDone { release: id(), step })?;
            }
            Work::CheckHealth { step } => {
                self.note(Entry::Tried { release: id(), step })?;
                let found = if host.is_healthy() {
                    Entry::Healthy
                } else {
                    Entry::Unhealthy
                };
                self.note(found(id()))?;
            }
            Work::GiveUp => self.note(Entry::Unhealthy(id()))?,
            Work::Withdraw => self.note(Entry::Withdrawn(id()))?,
            Work::GoBack(healthy) => self.go_back(id(), actions, healthy, hasher, host)?,
        }
        Ok(())
    }

    /// A component whose data is past the healthy release runs on in this one, and is not stopped for it: it may be the
    /// one that works, or be at work on its data still. The others go back beside it.
    fn go_back<H: Hasher, M: Host>(
        &mut self,
        release: ReleaseId,
        actions: &[Action],
        healthy: Begun,
        hasher: &H,
        host: &mut M,
    ) -> Result<(), Halt> {
        self.note(Entry::GoingBack(release.clone()))?;
        if !self
            .releases
            .is_whole(healthy.sequence, &healthy.digest, hasher)
            .map_err(Halt::Step)?
        {
            return Err(Halt::Step(io::Error::other(
                "the artifact of the release before it is damaged",
            )));
        }
        let artifact = self.releases.artifact(healthy.sequence);
        let mut stays = None;
        for action in actions {
            if host.can_take(action.component(), &artifact).map_err(Halt::Step)? {
                host.run(*action, &artifact).map_err(Halt::Step)?;
            } else {
                stays = Some(action.component().name());
            }
        }
        if let Some(stays) = stays {
            return Err(Halt::Step(io::Error::other(format!(
                "{stays} runs on in this release: its data is past the one before it"
            ))));
        }
        if !host.is_healthy() {
            return Err(Halt::Step(io::Error::other(
                "the host does not answer in the release before it either",
            )));
        }
        self.note(Entry::RolledBack {
            from: release,
            to: healthy.release,
        })
    }
}
