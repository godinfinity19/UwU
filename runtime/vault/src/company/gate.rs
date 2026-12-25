//! When not to knock: after the company refused the token, until the file changes or ten minutes pass; after a few
//! calls in a row that could not reach it, for half a minute, after which one call is let through to look.

use crate::answer::Why;

const REFUSED_FOR_MS: u64 = 10 * 60 * 1000;
const UNREACHABLE_CALLS: u32 = 3;
const BROKEN_FOR_MS: u64 = 30 * 1000;

#[derive(Default)]
pub(super) struct Gate {
    refusal: Option<([u8; 32], u64)>,
    unreachable: u32,
    open_until: u64,
}

impl Gate {
    pub(super) fn closed(&self, token: [u8; 32], now: u64) -> Option<Why> {
        if let Some((refused, since)) = self.refusal {
            if refused == token && now.saturating_sub(since) < REFUSED_FOR_MS {
                return Some(Why::NotConnected);
            }
        }
        (now < self.open_until).then_some(Why::Unavailable)
    }

    /// As `closed`, and takes the one look that a broken door gets when its half minute is over.
    pub(super) fn enter(&mut self, token: [u8; 32], now: u64) -> Option<Why> {
        let closed = self.closed(token, now);
        if closed.is_none() && self.unreachable >= UNREACHABLE_CALLS {
            self.open_until = now + BROKEN_FOR_MS;
        }
        closed
    }

    pub(super) fn refused(&mut self, token: [u8; 32], now: u64) {
        self.refusal = Some((token, now));
        self.reached();
    }

    pub(super) fn unreachable(&mut self, now: u64) {
        self.unreachable = self.unreachable.saturating_add(1);
        if self.unreachable >= UNREACHABLE_CALLS {
            self.open_until = now + BROKEN_FOR_MS;
        }
    }

    pub(super) fn reached(&mut self) {
        self.unreachable = 0;
        self.open_until = 0;
    }
}
