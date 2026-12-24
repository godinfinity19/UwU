//! Moments on a named clock (W-225). The journal stamps its rows on its own clock, the database's in Postgres, and the
//! controller plans and waits on its own; two machines' clocks differ, so a moment carries its clock in its type, and
//! `Snapshot::on_clock` is the one way from the journal's to the controller's.
//!
//! Moments of one clock compare:
//!
//! ```
//! use uwu_ops::{At, OnController};
//!
//! let lease_ends = At::<OnController>::from_ms(2_000);
//! let now = At::<OnController>::from_ms(1_000);
//! assert!(lease_ends > now);
//! assert_eq!(lease_ends.since(now), 1_000);
//! ```
//!
//! Moments of two clocks do not, which is the mistake ADR-188's amendment of 2026-12-20 fixed by hand:
//!
//! ```compile_fail
//! use uwu_ops::{At, OnController, OnJournal};
//!
//! let lease_ends = At::<OnJournal>::from_ms(2_000);
//! let now = At::<OnController>::from_ms(1_000);
//! assert!(lease_ends > now);
//! ```

use std::marker::PhantomData;
use std::time::{SystemTime, UNIX_EPOCH};

/// The journal's clock: the database's `now()` in Postgres, the manual clock in memory.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum OnJournal {}

/// The controller's own clock, the one it plans and waits on.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum OnController {}

/// Milliseconds since the Unix epoch on clock `C`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct At<C> {
    ms: u64,
    clock: PhantomData<C>,
}

impl<C> At<C> {
    /// The moment `ms` milliseconds after the epoch on this clock: where a clock is read, and only there.
    pub const fn from_ms(ms: u64) -> Self {
        At { ms, clock: PhantomData }
    }

    pub const fn ms(self) -> u64 {
        self.ms
    }

    /// `ms` milliseconds later, on the same clock.
    pub const fn after(self, ms: u64) -> Self {
        At::from_ms(self.ms.saturating_add(ms))
    }

    /// How many milliseconds after `earlier` this is; zero when it is not after it.
    pub const fn since(self, earlier: Self) -> u64 {
        self.ms.saturating_sub(earlier.ms)
    }
}

impl At<OnController> {
    /// This machine's clock now. Only the controller's clock is read here: the journal's is the database's.
    pub fn now() -> Self {
        let since = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
        At::from_ms(u64::try_from(since.as_millis()).unwrap_or(u64::MAX))
    }
}
