//! The program that runs Rust Ops' runner (ADR-192), its conductor (ADR-198) and its restorer (ADR-209): the settings
//! it reads, the secrets its service manager hands it, the door's clock compared with its own before any command, and
//! one JSON line for each thing it does.
//!
//! Its settings come from the environment and say only where and who: its name, the journal's settings (libpq's,
//! never a password), the journal's root certificate and the door's origin. Its two secrets come as files in the folder
//! its service manager names (`CREDENTIALS_DIRECTORY`; systemd's `LoadCredentialEncrypted=` in
//! `deploy/uwu-ops.service`): `command-key`, the Ed25519 seed in hex, and `journal-password`. A setting missing or
//! malformed, or a secret file others may read or anyone but its owner may write, is refused by its name, and no value
//! of either reaches a log line.
//!
//! The door turns away a command signed more than a minute from its own clock (`MOMENT_WINDOW_MS`), which would be
//! asked for again and turned away again. So before the first command, and every hour after, the program compares the
//! two clocks; while they are more than thirty seconds apart, or cannot be compared, it sends nothing and compares them
//! again each minute. The handovers are conducted every minute whatever the clocks say, since a move is the journal's
//! alone and sends the door nothing; the servers on their way back are stepped after them only while the clocks agree,
//! since a reinstall is a command.

mod log;
mod settings;

use std::io::{self, Write};
use std::ops::ControlFlow;

use crate::clock::{At, OnController};
use crate::command::{CommandProvider, Skew};
use crate::handover::Conductor;
use crate::journal::{Authorities, Desires, Handovers, Holder, Journal, Rebuilds};
use crate::plan::Policy;
use crate::provider::Provider;
use crate::reconcile::Controller;
use crate::restore::Restorer;
use crate::runner::{BadPace, Pace, Runner};

pub use log::Log;
pub use settings::{read_command_key, Config, ConfigRefused, ReleaseConfig};

/// Five refusals at most, a minute doubling to an hour between them, an order sent twice at most, and an hour for the
/// provider to show what a command did.
const POLICY: Policy = Policy {
    max_attempts: 5,
    max_orders: 2,
    first_wait_ms: 60_000,
    longest_wait_ms: 3_600_000,
    shows_within_ms: 3_600_000,
};
/// Fifty steps a minute: at most 100 requests to the door in any minute, measured, and 102 with the step under way as
/// one begins, under the 120 it takes from one address (`contract/hosting/limits.json`, `W-232`). About 750 allocations
/// where they should be are looked at again each quarter hour; more stretch that, 20 minutes at 1,000 (`W-245`), never
/// the new work, which goes first. A tick reads at most 10,000 allocations, twenty pages; a longer list is read a part
/// at a time.
const PACE: Pace = Pace {
    steps_per_minute: 50,
    recheck_ms: 900_000,
    list_every_ms: 60_000,
    max_allocations: 10_000,
};
/// Twice a command's whole time limit (`WHOLE_REQUEST`), so a lease outlives the call it covers.
const COMMAND_LEASE_MS: u64 = 120_000;
/// While the clocks disagree, or cannot be compared, they are compared again after this.
const CLOCK_RETRY_MS: u64 = 60_000;
/// Once they agree, they are compared again after this.
const CLOCK_EVERY_MS: u64 = 3_600_000;
/// The shortest wait between two turns, so that a turn due now never spins.
const TURN_FLOOR_MS: u64 = 1_000;
/// The handovers are read once a minute: a report the product writes is acted on within a minute, and a seal the
/// journal holds while a command may still reach its provider is asked again a minute later, by which time the runner
/// may have settled the command.
const HANDOVERS_EVERY_MS: u64 = 60_000;
/// Servers in a handover one round reads, with their reports, in one statement; more are read a page a minute.
const HANDOVER_PAGE: usize = 100;
/// Servers on their way back one round reads. The ones it steps are fewer; a server that can only wait is passed over,
/// so a page of them still leaves the round to the ones that can move.
const RESTORE_PAGE: usize = 100;
/// Steps the return of servers takes a minute, one request to the door each. A round whose steps were slow and the one
/// after it put nine in one minute at most, which with the runner's 102 stays under the 120 the door takes.
const RESTORES_A_ROUND: usize = 5;

/// Compares the door's clock with the one commands are signed with.
pub trait DoorClock {
    fn skew(&mut self) -> Skew;
}

impl DoorClock for CommandProvider {
    fn skew(&mut self) -> Skew {
        self.clock_skew()
    }
}

/// The runner, the conductor and the restorer with their journal, their door and their log: `turn` until stopped,
/// waiting as long as each turn says.
pub struct Program<S, P, W> {
    store: S,
    door: P,
    log: Log<W>,
    runner: Runner,
    ticks: u64,
    /// Whether the clocks agreed when last compared, and when they are compared next (at once, at the start).
    clocks_agree: bool,
    next_comparison: At<OnController>,
    conductor: Conductor,
    restorer: Restorer,
    /// When the handovers, and the servers on their way back, are read next (at once, at the start).
    next_handovers: At<OnController>,
}

impl<S, P, W> Program<S, P, W>
where
    S: Journal + Desires + Authorities + Handovers + Rebuilds,
    P: Provider + DoorClock,
    W: Write,
{
    /// A runner that is `holder` in the journal, its jitter drawn from `seed`, writing its lines to `out`.
    pub fn new(holder: Holder, seed: u64, store: S, door: P, out: W) -> Result<Self, BadPace> {
        let me = Controller {
            holder,
            policy: POLICY,
            lease_ms: COMMAND_LEASE_MS,
        };
        Ok(Program {
            store,
            door,
            log: Log::new(out),
            restorer: Restorer::new(me.clone(), RESTORE_PAGE, RESTORES_A_ROUND)?,
            runner: Runner::new(me, PACE, seed)?,
            ticks: 0,
            clocks_agree: false,
            next_comparison: At::from_ms(0),
            conductor: Conductor::new(HANDOVER_PAGE)?,
            next_handovers: At::from_ms(0),
        })
    }

    /// Compares the clocks when that is due and ticks while they agree, then conducts the handovers when that is due:
    /// after the tick, so a command the tick settled lets a seal through in the same turn. The servers on their way
    /// back are stepped with the handovers, while the clocks agree. The milliseconds to wait before the next turn:
    /// until the next tick or round, never past the next comparison, a second at least. An error is a line that could
    /// not be written.
    pub fn turn(&mut self, mut clock: impl FnMut() -> At<OnController>) -> io::Result<u64> {
        let now = clock();
        if now >= self.next_comparison {
            let skew = self.door.skew();
            self.log.clock(clock(), skew)?;
            self.clocks_agree = matches!(skew, Skew::Within { .. });
            let again = if self.clocks_agree {
                CLOCK_EVERY_MS
            } else {
                CLOCK_RETRY_MS
            };
            self.next_comparison = now.after(again);
        }
        let mut next = self.next_comparison;
        if self.clocks_agree {
            next = next.min(self.tick(&mut clock)?);
        }
        if clock() >= self.next_handovers {
            self.next_handovers = clock().after(HANDOVERS_EVERY_MS);
            self.conduct(&mut clock)?;
            if self.clocks_agree {
                self.restore(&mut clock)?;
            }
        }
        Ok(wait(next.min(self.next_handovers), clock()))
    }

    /// One tick of the runner, each step's line written as soon as it is taken, so a runner stopped in the middle of
    /// a tick has said what it did. When it asks to tick again.
    fn tick(&mut self, clock: &mut impl FnMut() -> At<OnController>) -> io::Result<At<OnController>> {
        self.ticks += 1;
        let (log, ticks) = (&mut self.log, self.ticks);
        let mut written = Ok(());
        let tick = self
            .runner
            .tick(&mut self.store, &mut self.door, &mut *clock, |stepped| {
                keep(&mut written, log.step(ticks, stepped))
            });
        written?;
        self.log.tick(clock(), ticks, &tick)?;
        Ok(tick.next)
    }

    /// One round of the conductor, each move's line written as soon as it is asked.
    fn conduct(&mut self, clock: &mut impl FnMut() -> At<OnController>) -> io::Result<()> {
        let log = &mut self.log;
        let mut written = Ok(());
        let round = self.conductor.tick(&mut self.store, |stepped| {
            keep(&mut written, log.handover(clock(), stepped))
        });
        written?;
        self.log.handovers(clock(), &round)
    }

    /// One round of the servers on their way back, each step's line written as soon as it is taken.
    fn restore(&mut self, clock: &mut impl FnMut() -> At<OnController>) -> io::Result<()> {
        let log = &mut self.log;
        let mut written = Ok(());
        let round = self
            .restorer
            .tick(&mut self.store, &mut self.door, &mut *clock, |returning| {
                keep(&mut written, log.returning(returning))
            });
        written?;
        self.log.restores(clock(), &round)
    }
}

/// Keeps what became of a step's line for the round's caller: a line that could not be written ends the round there.
fn keep(written: &mut io::Result<()>, line: io::Result<()>) -> ControlFlow<()> {
    *written = line;
    if written.is_err() {
        ControlFlow::Break(())
    } else {
        ControlFlow::Continue(())
    }
}

fn wait(until: At<OnController>, now: At<OnController>) -> u64 {
    until.since(now).max(TURN_FLOOR_MS)
}
