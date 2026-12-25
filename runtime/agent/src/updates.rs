//! What this host does about a release: finishes the one a reboot left half applied, else takes the one the product
//! offers, and says how it ended.
//!
//! Every release goes the whole way here, the one from the agent's own disk too: its signature is checked with the key
//! the host was brought at its first boot, then that it is for this server under the generation the product just said,
//! and only then does anything run. One left half applied under a generation that is over is the exception: nobody will
//! ever say more of it, so it is taken back, and the releases of the generation the host is under now find it settled.

use crate::ask::{Ended, Envelope, Reason};
use crate::crypto::{Ed25519Verifier, Sha256Hasher};
use crate::home::{Halt, Home, Host};
use crate::install::Verdict;
use crate::release::{Generation, Manifest, Sequence, ServerId, Signature, Version};
use crate::verify::{open, verify, HostFacts, Refusal, Verified};

/// What became of the release at hand. The words are its log's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Settled {
    /// There was none.
    Nothing,
    Ended(Sequence, Ended),
    /// It was left half applied and its generation is over: what the host was taken back to. The product is not told,
    /// since it is no release of the generation it would be told under.
    TakenBack(Sequence, &'static str),
    /// It stopped before it ended, and goes on when it is tried again.
    Halted(&'static str),
}

/// The agent's home and the machine it works on.
#[derive(Debug)]
pub(crate) struct Updates<H> {
    pub home: Home,
    pub host: H,
}

impl<H: Host> Updates<H> {
    /// One release at a time: a newer one waits for the next ask while an older one is finished.
    pub fn settle(
        &mut self,
        signer: &Ed25519Verifier,
        server: &ServerId,
        generation: Generation,
        offered: Option<Envelope>,
    ) -> Settled {
        let Ok(agent) = Version::of_this_agent() else {
            return Settled::Halted(Reason::Incompatible.word());
        };
        let facts = HostFacts {
            server: server.clone(),
            generation,
            agent,
        };
        match self.home.half_applied() {
            // it was begun, so it is not said to be refused: it may still end
            Ok(Some((manifest, signature))) => self
                .finish(signer, &facts, &manifest, &signature)
                .unwrap_or_else(|why| Settled::Halted(why.word())),
            Ok(None) => offered.map_or(Settled::Nothing, |offered| {
                self.take(signer, &facts, &offered)
                    .unwrap_or_else(|why| Settled::Ended(offered.release, Ended::Refused(why)))
            }),
            Err(_) => Settled::Halted("disk"),
        }
    }

    /// Go on with the release a reboot left half applied, or take it back when its generation is over.
    fn finish(
        &mut self,
        signer: &Ed25519Verifier,
        facts: &HostFacts,
        manifest: &[u8],
        signature: &Signature,
    ) -> Result<Settled, Reason> {
        let manifest = open(manifest, signature, signer)?;
        match verify(&manifest, signature, facts, signer) {
            Err(Refusal::OtherGeneration { release, host }) if release < host => {
                let back = self.home.take_back(&manifest, &Sha256Hasher, &mut self.host);
                back.map_or_else(halted, |verdict| taken_back(&manifest, &verdict))
            }
            // its artifact was on the disk whole before it was begun
            verified => self.apply(&verified?, &[]),
        }
    }

    fn take(&mut self, signer: &Ed25519Verifier, facts: &HostFacts, offered: &Envelope) -> Result<Settled, Reason> {
        let manifest = open(&offered.manifest, &offered.signature, signer)?;
        let verified = verify(&manifest, &offered.signature, facts, signer)?;
        self.apply(&verified, &offered.artifact)
    }

    fn apply(&mut self, release: &Verified<'_>, mut artifact: &[u8]) -> Result<Settled, Reason> {
        let applied = self.home.apply(release, &mut artifact, &Sha256Hasher, &mut self.host);
        applied.map_or_else(halted, |verdict| ended(release.manifest().sequence, &verdict))
    }
}

fn halted(halt: Halt) -> Result<Settled, Reason> {
    match halt {
        Halt::NotTheArtifact => Err(Reason::OtherArtifact),
        Halt::Step(_) => Ok(Settled::Halted("step")),
        Halt::Journal(_) | Halt::Artifact(_) => Ok(Settled::Halted("disk")),
    }
}

fn taken_back(manifest: &Manifest, verdict: &Verdict) -> Result<Settled, Reason> {
    let to = match verdict {
        Verdict::RolledBack(_) => "healthy_release",
        // what it had changed stays, until the next release replaces it
        Verdict::Stuck if manifest.rollback.is_none() => "nothing",
        Verdict::Stuck => "stuck",
        other => return ended(manifest.sequence, other),
    };
    Ok(Settled::TakenBack(manifest.sequence, to))
}

fn ended(release: Sequence, verdict: &Verdict) -> Result<Settled, Reason> {
    let ended = match verdict {
        Verdict::Applied => Ended::Healthy,
        Verdict::RolledBack(_) => Ended::RolledBack,
        Verdict::Stuck => Ended::Stuck,
        Verdict::Busy(_) => return Ok(Settled::Halted("busy")),
        Verdict::Superseded(_) => return Err(Reason::Superseded),
        Verdict::Expired => return Err(Reason::Expired),
        Verdict::ValidTooLong => return Err(Reason::ValidTooLong),
        Verdict::NoWayBack(_) => return Err(Reason::NoWayBack),
        Verdict::Unexplained => return Err(Reason::UnexplainedJournal),
    };
    Ok(Settled::Ended(release, ended))
}
