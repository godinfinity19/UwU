//! The clock the waits run on, so a test can pass an hour in no time.

use std::thread;
use std::time::{Duration, Instant};

pub trait Clock: Send + Sync {
    /// Milliseconds since a moment of the clock's own: for measuring, never for a date.
    fn now_ms(&self) -> u64;
    fn sleep(&self, time: Duration);
}

pub struct SystemClock(Instant);

impl Default for SystemClock {
    fn default() -> Self {
        SystemClock(Instant::now())
    }
}

impl Clock for SystemClock {
    fn now_ms(&self) -> u64 {
        u64::try_from(self.0.elapsed().as_millis()).unwrap_or(u64::MAX)
    }

    fn sleep(&self, time: Duration) {
        thread::sleep(time);
    }
}
