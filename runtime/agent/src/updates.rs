//! What this host does about a release: finishes the one a reboot left half applied, else takes the one the product
//! offers, and says how it ended.
//!
//! Every release goes the whole way here, the one from the agent's own disk too: its signature is checked with the key
//! the host was brought at its first boot, then that it is for this server under the generation the product just said,
//! and only then does anything run. One left half applied under a generation that is over is the exception: nobody will
//! ever say more of it, so it is taken back, and the releases of the generation the host is under now find it settled.

use crate::ask::{Ended, Envelope};
use crate::crypto::{Ed25519Verifier, Sha256Hasher};
use crate::home::{Halt, Home, Host};
use crate::install::Verdict;
use crate::release::{Generation, Manifest, Sequence, ServerId, Signature, Version};
use crate::verify::{open, verify, HostFacts, Refusal};

/// What became of the release at hand. The words are its log's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Settled {
    /// There was none.
    Nothing,
    Ended(Sequence, Ended),
    /// It was left half applied and its generation is over: what the host was taken back to. The product is not told,
    /// since it is no release of the generation it would be told under.
    TakenBack(Sequence, &'static str),
    /// Not this host's to apply, or not now: nothing ran for it.
    Refused(&'static str),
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
            return Settled::Refused("incompatible");
        };
        let facts = HostFacts {
            server: server.clone(),
            generation,
            agent,
        };
        match self.home.half_applied() {
            Ok(Some((manifest, signature))) => self.finish(signer, &facts, &manifest, &signature),
            Ok(None) => offered.map_or(Ok(Settled::Nothing), |offered| {
                self.apply(signer, &facts, &offered.manifest, &offered.signature, &offered.artifact)
            }),
            Err(_) => return Settled::Halted("disk"),
        }
        .unwrap_or_else(refused)
    }

    /// Go on with the release a reboot left half applied, or take it back when its generation is over.
    fn finish(
        &mut self,
        signer: &Ed25519Verifier,
        facts: &HostFacts,
        manifest: &[u8],
        signature: &Signature,
    ) -> Result<Settled, Refusal> {
        // its artifact was on the disk whole before it was begun
        match self.apply(signer, facts, manifest, signature, &[]) {
            Err(Refusal::OtherGeneration { release, host }) if release < host => {
                let manifest = open(manifest, signature, signer)?;
                let back = self.home.take_back(&manifest, &Sha256Hasher, &mut self.host);
                Ok(back.map_or_else(halted, |verdict| taken_back(&manifest, &verdict)))
            }
            other => other,
        }
    }

    fn apply(
        &mut self,
        signer: &Ed25519Verifier,
        facts: &HostFacts,
        manifest: &[u8],
        signature: &Signature,
        mut artifact: &[u8],
    ) -> Result<Settled, Refusal> {
        let manifest = open(manifest, signature, signer)?;
        let verified = verify(&manifest, signature, facts, signer)?;
        let applied = self.home.apply(&verified, &mut artifact, &Sha256Hasher, &mut self.host);
        Ok(applied.map_or_else(halted, |verdict| ended(manifest.sequence, &verdict)))
    }
}

fn halted(halt: Halt) -> Settled {
    match halt {
        Halt::NotTheArtifact => Settled::Refused("other_artifact"),
        Halt::Step(_) => Settled::Halted("step"),
        Halt::Journal(_) | Halt::Artifact(_) => Settled::Halted("disk"),
    }
}

fn taken_back(manifest: &Manifest, verdict: &Verdict) -> Settled {
    let to = match verdict {
        Verdict::RolledBack(_) => "healthy_release",
        // what it had changed stays, until the next release replaces it
        Verdict::Stuck if manifest.rollback.is_none() => "nothing",
        Verdict::Stuck => "stuck",
        other => return ended(manifest.sequence, other),
    };
    Settled::TakenBack(manifest.sequence, to)
}

fn ended(release: Sequence, verdict: &Verdict) -> Settled {
    Settled::Refused(match verdict {
        Verdict::Applied => return Settled::Ended(release, Ended::Healthy),
        Verdict::RolledBack(_) => return Settled::Ended(release, Ended::RolledBack),
        Verdict::Stuck => return Settled::Ended(release, Ended::Stuck),
        Verdict::Busy(_) => "busy",
        Verdict::Superseded(_) => "superseded",
        Verdict::Expired => "expired",
        Verdict::ValidTooLong => "valid_too_long",
        Verdict::NoWayBack(_) => "no_way_back",
        Verdict::Unexplained => "unexplained_journal",
    })
}

fn refused(refusal: Refusal) -> Settled {
    Settled::Refused(match refusal {
        Refusal::Unsigned => "unsigned",
        Refusal::OtherServer => "other_server",
        Refusal::OtherGeneration { .. } => "other_generation",
        Refusal::Incompatible => "incompatible",
        Refusal::Malformed => "malformed",
    })
}
