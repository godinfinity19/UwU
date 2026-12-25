//! What this host does about a release: finishes the one a reboot left half applied, else takes the one the product
//! offers, and says how it ended.
//!
//! One is taken in two steps. Its images are brought first, which may take minutes and changes nothing that runs; it is
//! begun only when it is offered again after that, since the product, which knows of the customer's work, does not offer
//! a release while any is under way.
//!
//! Every release goes the whole way here, the one from the agent's own disk too: its signature is checked with the key
//! the host was brought at its first boot, then that it is for this server under the generation the product just said,
//! and only then does anything run. One left half applied under a generation that is over is the exception: nobody will
//! ever say more of it, so it is taken back, and the releases of the generation the host is under now find it settled.
//!
//! How a release ended is the journal's word, and no try's (`Updates::came_to`): the last way back that fails ends it,
//! while the try that failed only stopped. So the product hears at once what it would hear at the agent's next start.

use std::io;

use crate::ask::{Ended, Envelope, Reason};
use crate::crypto::{Ed25519Verifier, Sha256Hasher};
use crate::home::{Halt, Home, Host};
use crate::install::Verdict;
use crate::release::{Generation, Manifest, Sequence, ServerId, Signature, Version};
use crate::standing::Progress;
use crate::verify::{open, verify, HostFacts, Refusal, Verified};

/// How long the images of a release may be in coming, from the first of a row of tries: hours in which none was asked for
/// are no fault of a registry's. One that is away for a while ends no release, and an image nobody has does not hold a
/// server for as long as its release is good.
const IMAGES_WITHIN_MS: u64 = 60 * 60 * 1000;

/// What became of the release at hand. The words are its log's.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Settled {
    /// There was none.
    Nothing,
    /// Its images are on the host: it is begun when it is offered again.
    Brought(Sequence),
    Ended {
        release: Sequence,
        ended: Ended,
        /// What stopped its last way back, as in `Halted`.
        answer: Option<String>,
    },
    /// It was left half applied and its generation is over: what the host was taken back to. It ended here as any
    /// other, and the product keeps how.
    TakenBack(Sequence, &'static str),
    /// It stopped before it ended, and goes on when it is tried again. `answer` is what the disk or the service manager
    /// said, where one of them stopped it.
    Halted { why: &'static str, answer: Option<String> },
}

impl Settled {
    fn answer(self) -> Option<String> {
        match self {
            Settled::Ended { answer, .. } | Settled::Halted { answer, .. } => answer,
            Settled::Nothing | Settled::Brought(_) | Settled::TakenBack(..) => None,
        }
    }
}

/// The release whose images were asked for last.
#[derive(Clone, Copy, Debug)]
struct Images {
    release: Sequence,
    /// When the first try of this row of them was, by the host's clock.
    since_ms: u64,
    are_here: bool,
}

/// The agent's home and the machine it works on.
#[derive(Debug)]
pub(crate) struct Updates<H> {
    pub home: Home,
    host: H,
    /// Known to this start of the agent alone: the next one asks for them again, and those that are here are not
    /// brought twice.
    images: Option<Images>,
}

impl<H: Host> Updates<H> {
    pub fn new(home: Home, host: H) -> Self {
        Updates {
            home,
            host,
            images: None,
        }
    }

    /// How the last release begun here ended, by the journal alone: what the product may not have heard when the agent
    /// starts again. None while it is half applied, and where there was none.
    pub fn last_ending(&self) -> Option<(Sequence, Ended)> {
        let last = self.home.last()?;
        let ended = match last.progress {
            Progress::Healthy => Ended::Healthy,
            Progress::RolledBack => Ended::RolledBack,
            Progress::GoingBack { .. } if last.is_stuck() => Ended::Stuck,
            Progress::GoingBack { .. } | Progress::Running { .. } => return None,
        };
        Some((last.begun.sequence, ended))
    }

    /// This ask brought no release, so no image is asked for before the next: the row of tries of those that did not
    /// come ends here.
    pub fn none_was_offered(&mut self) {
        self.images = self.images.filter(|images| images.are_here);
    }

    /// One release at a time: a newer one waits for the next ask while an older one is finished.
    pub fn settle(
        &mut self,
        signer: &Ed25519Verifier,
        server: &ServerId,
        generation: Generation,
        offered: Option<Envelope>,
    ) -> Settled {
        let Ok(agent) = Version::of_this_agent() else {
            return waiting(Reason::Incompatible.word());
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
                .unwrap_or_else(|why| waiting(why.word())),
            Ok(None) => offered.map_or(Settled::Nothing, |offered| {
                self.take(signer, &facts, &offered)
                    .unwrap_or_else(|why| Settled::Ended {
                        release: offered.release,
                        ended: Ended::Refused(why),
                        answer: None,
                    })
            }),
            Err(error) => stopped("disk", &error),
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
                Ok(match self.came_to(manifest.sequence, back)? {
                    Settled::Ended { release, ended, .. } => Settled::TakenBack(release, left_at(&manifest, ended)),
                    waiting => waiting,
                })
            }
            // its artifact was on the disk whole before it was begun
            verified => self.apply(&verified?, &[]),
        }
    }

    fn take(&mut self, signer: &Ed25519Verifier, facts: &HostFacts, offered: &Envelope) -> Result<Settled, Reason> {
        let manifest = open(&offered.manifest, &offered.signature, signer)?;
        let verified = verify(&manifest, &offered.signature, facts, signer)?;
        match self.images {
            Some(images) if images.are_here && images.release == manifest.sequence => {
                self.apply(&verified, &offered.artifact)
            }
            _ => self.bring(&verified, &offered.artifact),
        }
    }

    fn bring(&mut self, release: &Verified<'_>, mut artifact: &[u8]) -> Result<Settled, Reason> {
        let sequence = release.manifest().sequence;
        let since_ms = match self.images {
            Some(images) if images.release == sequence => images.since_ms,
            _ => self.host.now_ms(),
        };
        let brought = self.home.bring(release, &mut artifact, &Sha256Hasher, &mut self.host);
        self.images = Some(Images {
            release: sequence,
            since_ms,
            are_here: matches!(brought, Ok(None)),
        });
        match brought {
            Ok(None) => Ok(Settled::Brought(sequence)),
            Ok(Some(verdict)) => self.came_to(sequence, Ok(verdict)),
            Err(Halt::Images(_)) if self.host.now_ms().saturating_sub(since_ms) >= IMAGES_WITHIN_MS => {
                Err(Reason::NoImages)
            }
            Err(halt) => halted(halt),
        }
    }

    fn apply(&mut self, release: &Verified<'_>, mut artifact: &[u8]) -> Result<Settled, Reason> {
        let applied = self.home.apply(release, &mut artifact, &Sha256Hasher, &mut self.host);
        self.came_to(release.manifest().sequence, applied)
    }

    /// What `tried`, one try of `release` or of its way back, came to. Whether that ended the release, and how, is read
    /// off the journal and nowhere else.
    fn came_to(&self, release: Sequence, tried: Result<Verdict, Halt>) -> Result<Settled, Reason> {
        let stopped = match tried {
            Ok(Verdict::Applied | Verdict::RolledBack(_) | Verdict::Stuck) => None,
            Ok(Verdict::Busy(_)) => return Ok(waiting("busy")),
            Ok(Verdict::Superseded(_)) => return Err(Reason::Superseded),
            Ok(Verdict::Expired) => return Err(Reason::Expired),
            Ok(Verdict::ValidTooLong) => return Err(Reason::ValidTooLong),
            Ok(Verdict::NoWayBack(_)) => return Err(Reason::NoWayBack),
            Ok(Verdict::Outgrown) => return Err(Reason::Incompatible),
            Ok(Verdict::Unexplained) => return Err(Reason::UnexplainedJournal),
            Err(halt) => Some(halted(halt)?),
        };
        match (self.last_ending(), stopped) {
            (Some((last, ended)), stopped) if last == release => {
                let answer = stopped.and_then(Settled::answer);
                Ok(Settled::Ended { release, ended, answer })
            }
            (_, stopped) => stopped.ok_or(Reason::UnexplainedJournal),
        }
    }
}

fn halted(halt: Halt) -> Result<Settled, Reason> {
    match halt {
        Halt::NotTheArtifact => Err(Reason::OtherArtifact),
        Halt::Step(error) => Ok(stopped("step", &error)),
        Halt::Images(error) => Ok(stopped("images", &error)),
        Halt::Journal(error) | Halt::Artifact(error) => Ok(stopped("disk", &error)),
    }
}

/// What the disk or the service manager did not do, in its own words too.
fn stopped(why: &'static str, by: &io::Error) -> Settled {
    let answer = Some(by.to_string());
    Settled::Halted { why, answer }
}

fn waiting(why: &'static str) -> Settled {
    Settled::Halted { why, answer: None }
}

/// Where the host of a release that was taken back stands.
fn left_at(manifest: &Manifest, ended: Ended) -> &'static str {
    match ended {
        // what it had changed stays, until the next release replaces it
        Ended::Stuck if manifest.rollback.is_none() => "nothing",
        Ended::Stuck => "stuck",
        _ => "healthy_release",
    }
}
