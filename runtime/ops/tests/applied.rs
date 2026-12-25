//! A release from both its sides. Rust Ops names the one it goes back to from what its journal heard, and the server's own
//! agent begins it only when that is the one its host can go back to. Neither sees what the other goes by, so a server
//! whose two sides come to different releases takes none: each road here is walked by the program that issues and by the
//! one that applies.

#![cfg(feature = "command")]

mod persons;
mod retire;

use std::collections::VecDeque;
use std::fs;
use std::io;
use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::atomic::{AtomicU32, Ordering};

use ed25519_dalek::SigningKey;
use uwu_agent::{
    open, verify, Action, Component, Ed25519Verifier, Fsync, Halt, Home, Host, HostFacts, ReleaseId, ServerId,
    Sha256Hasher, Signature, Verdict, Version,
};
use uwu_ops::{
    issue, AllocationId, At, Authorities, Generation, JournalFault, ManualClock, MemoryJournal, Offered, OnController,
    Order, ReleaseEnded, ReleaseKept, ReleaseKey, ReleaseReserved, Releases, SignedRelease,
};

const NOW: At<OnController> = At::from_ms(1_766_300_000_000);
const SERVER: &str = "6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13";
const SEED: [u8; 32] = [7; 32];
const STACK: &str = "uwu-stack 1\n\
    engine n8n docker.io/n8nio/n8n@sha256:4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a\n";

/// What a host's components answer to each look at them, from the release's own to the last way back.
type Looks = &'static [bool];
const WELL: Looks = &[true];
const SICK_AND_WELL_AGAIN_BEFORE_IT: Looks = &[false, true];
const SICK_WHATEVER_IS_DONE: Looks = &[false, false, false, false];

/// The journal, and the release it was handed last.
struct Keeping<'j> {
    journal: &'j mut MemoryJournal,
    release: Option<SignedRelease>,
}

impl Releases for Keeping<'_> {
    fn reserve_release(&mut self, server: &AllocationId, seen: Generation) -> Result<ReleaseReserved, JournalFault> {
        self.journal.reserve_release(server, seen)
    }

    fn keep_release(
        &mut self,
        server: &AllocationId,
        seen: Generation,
        sequence: u64,
        release: &SignedRelease,
        offered: Offered,
    ) -> Result<ReleaseKept, JournalFault> {
        self.release = Some(release.clone());
        self.journal.keep_release(server, seen, sequence, release, offered)
    }
}

/// A host that takes every step it is asked for.
struct Machine(VecDeque<bool>);

impl Host for Machine {
    fn now_ms(&self) -> u64 {
        NOW.ms()
    }

    fn can_take(&self, _: Component, _: &Path) -> io::Result<bool> {
        Ok(true)
    }

    fn bring(&mut self, _: Component, _: &Path) -> io::Result<()> {
        Ok(())
    }

    fn run(&mut self, _: Action, _: &Path) -> io::Result<()> {
        Ok(())
    }

    fn is_healthy(&mut self) -> bool {
        self.0.pop_front().unwrap_or_else(|| panic!("looked at more than told"))
    }
}

static HOMES: AtomicU32 = AtomicU32::new(0);

/// A managed server: what Rust Ops' journal holds of it, and the home its agent keeps on its disk.
struct Server {
    journal: MemoryJournal,
    allocation: AllocationId,
    home: PathBuf,
}

impl Server {
    fn new() -> Self {
        let allocation = AllocationId(SERVER.into());
        let mut journal = MemoryJournal::new(ManualClock::starting_at(1_000_000));
        journal.adopt(&allocation);
        let nth = HOMES.fetch_add(1, Ordering::Relaxed);
        let server = Server {
            journal,
            allocation,
            home: std::env::temp_dir().join(format!("uwu-applied-{}-{nth}", std::process::id())),
        };
        server.make_home();
        server
    }

    fn make_home(&self) {
        let made = fs::DirBuilder::new().mode(0o700).create(&self.home);
        made.unwrap_or_else(|e| panic!("a home: {e}"));
    }

    /// What its disk held is gone and nobody told Rust Ops, as after a snapshot of it was put back.
    fn forgets(&mut self) {
        fs::remove_dir_all(&self.home).unwrap_or_else(|e| panic!("the home: {e}"));
        self.make_home();
    }

    fn generation(&mut self) -> Generation {
        match self.journal.authority(&self.allocation) {
            Ok(Some(authority)) => authority.generation,
            other => panic!("{other:?}"),
        }
    }

    /// Issues the server's next release, has its host apply it, and tells the journal how it ended. What it came to.
    fn takes(&mut self, looks: Looks) -> Verdict {
        self.takes_while(looks, |_| ())
    }

    /// The same, with something that happens before the journal is told.
    fn takes_while(&mut self, looks: Looks, meanwhile: impl FnOnce(&mut Self)) -> Verdict {
        let generation = self.generation();
        let order = Order {
            allocation: &self.allocation,
            generation,
            stack: STACK.as_bytes(),
            offered: Offered::OnceQuiet,
        };
        let mut keeping = Keeping {
            journal: &mut self.journal,
            release: None,
        };
        let issued = issue(&order, NOW, &mut keeping, &mut ReleaseKey::from_seed(SEED));
        let (Ok(sequence), Some(release)) = (issued, keeping.release) else {
            panic!("not issued: {issued:?}");
        };
        let verdict = self.applied(&release, generation, looks);
        let ended = match &verdict {
            Verdict::Applied => ReleaseEnded::Healthy,
            Verdict::RolledBack(_) => ReleaseEnded::RolledBack,
            Verdict::Stuck => ReleaseEnded::Stuck,
            Verdict::NoWayBack(_) => ReleaseEnded::NoWayBack,
            other => panic!("{other:?}"),
        };
        meanwhile(self);
        assert!(self.journal.release_ends(&self.allocation, sequence, ended));
        verdict
    }

    /// The release opened, checked and applied by an agent that just started, however often a step of it fails.
    fn applied(&self, release: &SignedRelease, generation: Generation, looks: Looks) -> Verdict {
        let public = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
        let check = Ed25519Verifier::from_public_key(&public).unwrap_or_else(|e| panic!("{e:?}"));
        let signature = Signature(release.signature.to_vec());
        let manifest = open(release.manifest.as_bytes(), &signature, &check).unwrap_or_else(|why| panic!("{why:?}"));
        let host = HostFacts {
            server: ServerId::parse(SERVER).unwrap_or_else(|e| panic!("{e:?}")),
            generation: uwu_agent::Generation(generation.0),
            agent: Version(0, 1, 0),
        };
        let verified = verify(&manifest, &signature, &host, &check).unwrap_or_else(|why| panic!("{why:?}"));
        let mut machine = Machine(looks.iter().copied().collect());
        let mut home = Home::open(&self.home, Rc::new(Fsync)).unwrap_or_else(|e| panic!("{e:?}"));
        loop {
            let mut artifact = release.artifact.as_bytes();
            match home.apply(&verified, &mut artifact, &Sha256Hasher, &mut machine) {
                Ok(verdict) => return verdict,
                Err(Halt::Step(_)) => {}
                Err(halt) => panic!("{halt:?}"),
            }
        }
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.home);
    }
}

fn named(sequence: u64) -> ReleaseId {
    ReleaseId::parse(&format!("r{sequence}")).unwrap_or_else(|e| panic!("{e:?}"))
}

#[test]
fn takes_the_release_after_one_its_host_was_left_in() {
    let mut server = Server::new();
    assert_eq!(server.takes(WELL), Verdict::Applied);
    assert_eq!(server.takes(SICK_WHATEVER_IS_DONE), Verdict::Stuck);
    assert_eq!(server.takes(WELL), Verdict::Applied);
}

/// What kept the host from going back may have passed since.
#[test]
fn takes_its_host_back_from_the_release_after_one_it_was_left_in() {
    let mut server = Server::new();
    assert_eq!(server.takes(WELL), Verdict::Applied);
    assert_eq!(server.takes(SICK_WHATEVER_IS_DONE), Verdict::Stuck);
    assert_eq!(
        server.takes(SICK_AND_WELL_AGAIN_BEFORE_IT),
        Verdict::RolledBack(named(1))
    );
}

/// The server never left the company, and its disk holds what it held.
#[test]
fn takes_its_host_back_from_the_first_release_after_a_handover_that_was_called_off() {
    let mut server = Server::new();
    assert_eq!(server.takes(WELL), Verdict::Applied);
    retire::retire(&mut server.journal, &server.allocation);
    assert_eq!(
        server.takes(SICK_AND_WELL_AGAIN_BEFORE_IT),
        Verdict::RolledBack(named(1))
    );
}

/// Its customer asked for the server and thought better of it before the host had said how that one ended.
#[test]
fn takes_its_host_back_from_the_release_after_one_that_ended_as_its_server_was_asked_for() {
    let mut server = Server::new();
    assert_eq!(server.takes(WELL), Verdict::Applied);
    let asked_for = |server: &mut Server| {
        retire::retire(&mut server.journal, &server.allocation);
    };
    assert_eq!(server.takes_while(WELL, asked_for), Verdict::Applied);
    assert_eq!(
        server.takes(SICK_AND_WELL_AGAIN_BEFORE_IT),
        Verdict::RolledBack(named(2))
    );
}

#[test]
fn refuses_one_release_and_not_every_later_one_once_its_disk_holds_less_than_its_journal_says() {
    let mut server = Server::new();
    assert_eq!(server.takes(WELL), Verdict::Applied);
    server.forgets();
    assert_eq!(server.takes(WELL), Verdict::NoWayBack(named(1)));
    assert_eq!(server.takes(WELL), Verdict::Applied);
    assert_eq!(
        server.takes(SICK_AND_WELL_AGAIN_BEFORE_IT),
        Verdict::RolledBack(named(3))
    );
}
