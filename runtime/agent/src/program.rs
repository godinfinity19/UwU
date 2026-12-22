//! The program that keeps this host in (ADR-206): it brings its token until the product lets it in, then asks every few
//! minutes where it stands, and ends when the product says no.
//!
//! It keeps nothing of its own between two starts. The product answers `held` to the key it let in whatever became of
//! the token since, so a program that starts again brings the token again and hears the same.

use std::io::{self, Write};

use crate::ask::{Answer, Ask};
use crate::log::Log;
use crate::prepared::Prepared;
use crate::product::Product;
use crate::release::Generation;

/// The longest wait between two asks, in or not. A thousand servers ask about eleven million times a month.
const STEADY_MS: u64 = 300_000;
/// After the first ask that settled nothing, doubling with each one after it.
const FIRST_WAIT_MS: u64 = 5_000;

/// What a turn came to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Turn {
    /// Ask again after this.
    Again { wait_ms: u64 },
    /// The host is not its server's agent, or no longer is: it asks nothing more.
    TurnedAway,
}

/// The agent with its product and its log: `turn` until turned away, waiting as long as each turn says.
pub struct Program<P, W> {
    prepared: Prepared,
    product: P,
    log: Log<W>,
    /// The generation the host was last heard to be in under.
    held: Option<Generation>,
    /// Asks in a row that settled nothing.
    unsettled: u32,
}

impl<P: Product, W: Write> Program<P, W> {
    pub fn new(prepared: Prepared, product: P, out: W) -> Self {
        Program {
            prepared,
            product,
            log: Log::new(out),
            held: None,
            unsettled: 0,
        }
    }

    /// One ask, and what is said of it. An error is a line that could not be written.
    pub fn turn(&mut self, clock: impl Fn() -> u64) -> io::Result<Turn> {
        let ask = match self.held {
            None => Ask::Enroll {
                server: &self.prepared.server,
                token: &self.prepared.token,
            },
            Some(_) => Ask::Standing,
        };
        let heard = self.product.ask(ask);
        let now = clock();
        let longest = match heard {
            Ok(Answer::Held(generation)) => {
                if self.held != Some(generation) || self.unsettled > 0 {
                    self.log.held(now, generation)?;
                }
                self.held = Some(generation);
                self.unsettled = 0;
                STEADY_MS
            }
            Ok(Answer::Refused) => {
                self.log.turned_away(now)?;
                return Ok(Turn::TurnedAway);
            }
            Ok(Answer::Later) => {
                self.log.later(now)?;
                self.settled_nothing()
            }
            Err(why) => {
                self.log.unheard(now, why)?;
                self.settled_nothing()
            }
        };
        Ok(Turn::Again {
            wait_ms: drawn_from_upper_half(longest, now),
        })
    }

    /// The longest wait after one more ask that settled nothing.
    fn settled_nothing(&mut self) -> u64 {
        let doubled = 2u64.saturating_pow(self.unsettled);
        self.unsettled = self.unsettled.saturating_add(1);
        FIRST_WAIT_MS.saturating_mul(doubled).min(STEADY_MS)
    }
}

/// Between half of `longest` and all of it, by the millisecond the answer came in: hosts the product turned back
/// together, as after it was down, do not come back together.
fn drawn_from_upper_half(longest: u64, now: u64) -> u64 {
    longest - now % (longest / 2 + 1)
}
