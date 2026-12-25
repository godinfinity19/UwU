//! The program that keeps this host in and its releases applied (ADR-206): it brings its token until the product lets it
//! in, then asks every few minutes for its newest release, applies it and says how it ended, and ends when the product
//! says no. One ask a turn, whatever it is about: a release is asked for twice, before its images are brought and after,
//! and begun only when it is offered both times (`Updates`).
//!
//! It keeps nothing of its own between two starts: what it applied is in the journal on the disk. The product answers
//! `held` to the key it let in whatever became of the token since, so a program that starts again brings the token
//! again and hears the same. Then it says once more how the last release ended here, before it asks for another: it may
//! have stopped with nobody told, and the product may offer that release no more, for a newer one or for its customer's
//! work.

use std::io::{self, Write};

use crate::ask::{Answer, Ask, Ended, Envelope};
use crate::home::{Home, Host};
use crate::log::Log;
use crate::prepared::Prepared;
use crate::product::Product;
use crate::release::{Generation, Sequence};
use crate::updates::{Settled, Updates};

/// The longest wait between two asks, in or not. A thousand servers ask about eleven million times a month.
const STEADY_MS: u64 = 300_000;
/// After the first ask that settled nothing, doubling with each one after it.
const FIRST_WAIT_MS: u64 = 5_000;
/// Between an ask and the one its answer calls for.
const AT_ONCE_MS: u64 = 0;

/// What a turn came to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Turn {
    /// Ask again after this.
    Again { wait_ms: u64 },
    /// The host is not its server's agent, or no longer is: it asks nothing more.
    TurnedAway,
}

/// The agent with its product, its machine and its log: `turn` until turned away, waiting as long as each turn says.
pub struct Program<P, H, W> {
    prepared: Prepared,
    product: P,
    updates: Updates<H>,
    log: Log<W>,
    /// The generation the host was last heard to be in under.
    held: Option<Generation>,
    /// How a release ended, until the product heard it.
    untold: Option<(Sequence, Ended)>,
    /// Whether this start has asked for a release yet.
    has_asked_newest: bool,
    /// What was last said of a release: one that halts at every ask is said once, until it halts on something else.
    said: Settled,
    /// Asks in a row that settled nothing.
    unsettled: u32,
}

impl<P: Product, H: Host, W: Write> Program<P, H, W> {
    pub fn new(prepared: Prepared, product: P, home: Home, host: H, out: W) -> Self {
        let updates = Updates::new(home, host);
        Program {
            prepared,
            product,
            log: Log::new(out),
            held: None,
            untold: updates.last_ending(),
            updates,
            has_asked_newest: false,
            said: Settled::Nothing,
            unsettled: 0,
        }
    }

    /// One ask, what it leads this host to do, and what is said of it. An error is a line that could not be written.
    pub fn turn(&mut self, clock: impl Fn() -> u64) -> io::Result<Turn> {
        let is_busy = self.updates.home.is_half_applied();
        let ask = next_ask(&self.prepared, self.held, self.untold, is_busy);
        self.has_asked_newest |= matches!(ask, Ask::Newest);
        let heard = self.product.ask(ask);
        let now = clock();
        let longest = match heard {
            Ok(Answer::Held(generation)) => self.is_in(&clock, generation, None)?,
            Ok(Answer::Release(generation, offered)) => self.is_in(&clock, generation, Some(offered))?,
            Ok(Answer::Refused) => {
                self.log.turned_away(now)?;
                return Ok(Turn::TurnedAway);
            }
            Ok(Answer::Later) => {
                self.log.later(now)?;
                self.was_offered_nothing()
            }
            Err(why) => {
                self.log.unheard(now, why)?;
                self.was_offered_nothing()
            }
        };
        Ok(Turn::Again {
            wait_ms: drawn_from_upper_half(longest, now),
        })
    }

    /// The host is in under `generation`: what that asks of its releases, and the longest wait after it.
    fn is_in(
        &mut self,
        clock: &impl Fn() -> u64,
        generation: Generation,
        offered: Option<Envelope>,
    ) -> io::Result<u64> {
        let was_let_in_now = self.held.is_none();
        if self.held != Some(generation) || self.unsettled > 0 {
            self.log.held(clock(), generation)?;
        }
        self.held = Some(generation);
        // a host that is in tells an ending before it asks anything else, so this is the answer to it
        if !was_let_in_now {
            self.untold = None;
        }
        let Some(signer) = &self.prepared.signer else {
            if was_let_in_now {
                self.log.no_signer(clock())?;
            }
            return Ok(self.settled());
        };
        let settled = self.updates.settle(signer, &self.prepared.server, generation, offered);
        if settled != self.said {
            self.log.settled(clock(), &settled)?;
            self.said = settled.clone();
        }
        Ok(match settled {
            Settled::Ended { release, ended, .. } => {
                self.untold = Some((release, ended));
                AT_ONCE_MS
            }
            Settled::Halted { .. } => self.settled_nothing(),
            // offered now, it was offered at a moment when no work of the customer's was under way
            Settled::Brought(_) => AT_ONCE_MS,
            Settled::TakenBack { .. } => {
                self.untold = self.updates.last_ending();
                AT_ONCE_MS
            }
            Settled::Nothing if !self.has_asked_newest => AT_ONCE_MS,
            Settled::Nothing => self.settled(),
        })
    }

    /// The product holds its release back, or could not be heard.
    fn was_offered_nothing(&mut self) -> u64 {
        self.updates.none_was_offered();
        self.settled_nothing()
    }

    fn settled(&mut self) -> u64 {
        self.unsettled = 0;
        STEADY_MS
    }

    /// The longest wait after one more ask that settled nothing.
    fn settled_nothing(&mut self) -> u64 {
        let doubled = 2u64.saturating_pow(self.unsettled);
        self.unsettled = self.unsettled.saturating_add(1);
        FIRST_WAIT_MS.saturating_mul(doubled).min(STEADY_MS)
    }
}

/// `is_busy` is a release this host has begun and not ended. It asks for no other then: the product may answer that ask
/// with "later" for hours, and what was begun is gone on with whatever work is under way.
fn next_ask(
    prepared: &Prepared,
    held: Option<Generation>,
    untold: Option<(Sequence, Ended)>,
    is_busy: bool,
) -> Ask<'_> {
    match (held, untold) {
        (None, _) => Ask::Enroll {
            server: &prepared.server,
            token: &prepared.token,
        },
        (Some(_), Some((release, ended))) => Ask::Report { release, ended },
        (Some(_), None) if prepared.signer.is_some() && !is_busy => Ask::Newest,
        (Some(_), None) => Ask::Standing,
    }
}

/// Between half of `longest` and all of it, by the millisecond the answer came in: hosts the product turned back
/// together, as after it was down, do not come back together.
fn drawn_from_upper_half(longest: u64, now: u64) -> u64 {
    longest - now % (longest / 2 + 1)
}
