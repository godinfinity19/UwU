//! One release issued for one managed server (W-221): its number is given by the journal, then the manifest that names
//! it is signed, then both are kept with the artifact. In that order, so whatever stops between two steps leaves a
//! number nobody uses, and the next release is signed under another.
//!
//! A release is the whole of what the server is to run, as one stack document, so it installs and restarts every
//! component there is: one the document does not name leaves the host by that. Its way back is the last release the
//! server's host said is healthy, whatever images the two name: only the host knows what its engine was moved on from,
//! and leaves that engine where it is (`uwu_agent`, `Ran`). The manifest is spelled by the agent's own code, so what is
//! signed is what a host reads.
//!
//! Whoever holds the release key can run any image on every managed server, so the key is not the one that signs
//! commands, no managed host and no build ever holds it, and signing is a port (`Signer`): the program that issues
//! reaches it here today (`ReleaseKey`), and may reach it on a host of its own without this file changing.

use uwu_agent::{
    Action, Compat, Component, Hasher, Manifest, ReleaseId, Sequence, ServerId, Sha256Hasher, Stack, Version,
};

use crate::clock::{At, OnController};
use crate::journal::JournalFault;
use crate::releases::{Offered, ReleaseKept, ReleaseReserved, Releases, SignedRelease};
use crate::state::{AllocationId, Generation};

/// How long a release may be begun: a host takes none that is good for over a day by its own clock (`next_step`), and
/// that clock may be an hour behind this one.
const VALID_FOR_MS: u64 = 23 * 3_600_000;
/// The first agent that reads a stack document.
const READS_A_STACK: Version = Version(0, 1, 0);

/// Whoever holds the key every managed host was prepared to believe.
pub trait Signer {
    /// The Ed25519 signature over exactly these bytes.
    fn sign(&mut self, manifest: &[u8]) -> Result<[u8; 64], Unsigned>;
}

/// The signer did not sign.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Unsigned;

/// What a server is to run from now on.
#[derive(Clone, Copy, Debug)]
pub struct Order<'a> {
    pub allocation: &'a AllocationId,
    /// The generation the caller saw: a release decided before the authority moved is not issued.
    pub generation: Generation,
    /// The stack document (`Stack`).
    pub stack: &'a [u8],
    pub offered: Offered,
}

/// Why no release was issued. From `Unsigned` on, a number was given and is burned.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NotIssued {
    /// The document is not one a host would read.
    NotAStack,
    /// It names an image no component runs, or leaves out one that a component does (`Stack::runs`).
    NotRunnable,
    /// The allocation is not named by a server's id.
    NotAServer,
    /// The journal takes no release for the server, in its own word, never `Reserved`.
    NotTaken(ReleaseReserved),
    /// The journal did not answer: nothing was kept, or its answer was lost and the release may stand.
    Journal(JournalFault),
    Unsigned,
    /// The journal did not keep what was signed, in its own word, never `Kept`.
    NotKept(ReleaseKept),
}

/// Issues the release `order` asks for. The number it is kept under.
pub fn issue(
    order: &Order<'_>,
    now: At<OnController>,
    journal: &mut impl Releases,
    signer: &mut impl Signer,
) -> Result<u64, NotIssued> {
    let content = Content::read(order)?;
    let (sequence, healthy) = match journal.reserve_release(order.allocation, order.generation) {
        Ok(ReleaseReserved::Reserved { sequence, healthy }) => (sequence, healthy),
        Ok(refused) => return Err(NotIssued::NotTaken(refused)),
        Err(fault) => return Err(NotIssued::Journal(fault)),
    };
    let manifest = content.manifest(order.generation, sequence, healthy, now)?;
    let signature = signer
        .sign(manifest.as_bytes())
        .map_err(|Unsigned| NotIssued::Unsigned)?;
    let release = SignedRelease {
        manifest,
        signature,
        artifact: content.artifact.to_owned(),
    };
    match journal.keep_release(order.allocation, order.generation, sequence, &release, order.offered) {
        Ok(ReleaseKept::Kept) => Ok(sequence),
        Ok(refused) => Err(NotIssued::NotKept(refused)),
        Err(fault) => Err(NotIssued::Journal(fault)),
    }
}

/// An order read before any number is given for it.
struct Content<'a> {
    server: ServerId,
    artifact: &'a str,
}

impl<'a> Content<'a> {
    fn read(order: &Order<'a>) -> Result<Content<'a>, NotIssued> {
        let server = ServerId::parse(&order.allocation.0).map_err(|_| NotIssued::NotAServer)?;
        let stack = Stack::read(order.stack).map_err(|_| NotIssued::NotAStack)?;
        stack.runs().map_err(|_| NotIssued::NotRunnable)?;
        let artifact = std::str::from_utf8(order.stack).map_err(|_| NotIssued::NotAStack)?;
        Ok(Content { server, artifact })
    }

    /// The bytes to sign.
    fn manifest(
        &self,
        generation: Generation,
        sequence: u64,
        healthy: Option<u64>,
        now: At<OnController>,
    ) -> Result<String, NotIssued> {
        let every = |action: fn(Component) -> Action| Component::ALL.into_iter().map(action);
        let mut artifact = self.artifact.as_bytes();
        let manifest = Manifest {
            release: name_of(sequence)?,
            target: self.server.clone(),
            generation: uwu_agent::Generation(generation.0),
            sequence: Sequence(sequence),
            expires_at_ms: now.after(VALID_FOR_MS).ms(),
            digest: Sha256Hasher.digest(&mut artifact).map_err(|_| NotIssued::NotAStack)?,
            size: self.artifact.len() as u64,
            agent: Compat {
                from: READS_A_STACK,
                below: None,
            },
            rollback: healthy.map(name_of).transpose()?,
            actions: every(Action::Install).chain(every(Action::Restart)).collect(),
        };
        String::from_utf8(manifest.canonical_bytes()).map_err(|_| NotIssued::NotAStack)
    }
}

/// A release's name on its host, from its number, so the one to go back to is named without being read.
fn name_of(sequence: u64) -> Result<ReleaseId, NotIssued> {
    ReleaseId::parse(&format!("r{sequence}")).map_err(|_| NotIssued::NotAStack)
}
