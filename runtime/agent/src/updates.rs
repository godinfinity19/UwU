//! What this host does about a release: finishes the one a reboot left half applied, else takes the one the product
//! offers, and says how it ended.
//!
//! Every release goes the whole way here, the one from the agent's own disk too: its signature is checked with the key
//! the host was brought at its first boot, then that it is for this server under the generation the product just said,
//! and only then does anything run.

use crate::ask::{Ended, Envelope};
use crate::crypto::{Ed25519Verifier, Sha256Hasher};
use crate::home::{Halt, Home, Host};
use crate::install::Verdict;
use crate::release::{Generation, Sequence, ServerId, Version};
use crate::verify::{open, verify, HostFacts, Refusal};

/// What became of the release at hand. The words are its log's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Settled {
    /// There was none.
    Nothing,
    Ended(Sequence, Ended),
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
        let release = match self.home.half_applied() {
            Ok(Some((manifest, signature))) => Envelope {
                // on the disk whole before the release was begun
                artifact: Vec::new(),
                manifest,
                signature,
            },
            Ok(None) => match offered {
                Some(offered) => offered,
                None => return Settled::Nothing,
            },
            Err(_) => return Settled::Halted("disk"),
        };
        let Ok(agent) = Version::of_this_agent() else {
            return Settled::Refused("incompatible");
        };
        let facts = HostFacts {
            server: server.clone(),
            generation,
            agent,
        };
        self.apply(signer, &facts, &release).unwrap_or_else(refused)
    }

    fn apply(&mut self, signer: &Ed25519Verifier, facts: &HostFacts, release: &Envelope) -> Result<Settled, Refusal> {
        let manifest = open(&release.manifest, &release.signature, signer)?;
        let verified = verify(&manifest, &release.signature, facts, signer)?;
        let mut artifact = release.artifact.as_slice();
        let applied = self.home.apply(&verified, &mut artifact, &Sha256Hasher, &mut self.host);
        Ok(match applied {
            Ok(verdict) => ended(manifest.sequence, &verdict),
            Err(Halt::NotTheArtifact) => Settled::Refused("other_artifact"),
            Err(Halt::Step(_)) => Settled::Halted("step"),
            Err(Halt::Journal(_) | Halt::Artifact(_)) => Settled::Halted("disk"),
        })
    }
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
