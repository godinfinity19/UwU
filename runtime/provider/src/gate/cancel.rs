//! A server's end.

use super::Turn;
use crate::journal::Journal;
use crate::ledger::Entry;
use crate::servers::{Provider, Server};
use crate::wire::{Answer, Refusal};

impl<J: Journal, P: Provider> Turn<'_, J, P> {
    /// Ends a server of ours at the close of the time that is paid, and answers the day it ends. Once that day is
    /// known, asking again gives the same day and sends nothing new.
    pub(super) fn cancel(&mut self, server: &str) -> Answer {
        let seen = match self.its_own(server) {
            Ok(seen) => seen,
            Err(why) => return self.turned_down(why),
        };
        if let Some(on) = seen.ends_on {
            let ends = Entry::Ends {
                server: server.to_owned(),
                on: on.clone(),
            };
            return match self.write(ends) {
                Ok(()) => self.accepted(server, Some(on)),
                Err(why) => self.turned_down(why),
            };
        }
        if !self.has_room_today(self.gate.limits.ends_a_day) {
            return self.turned_down(Refusal::Ceiling);
        }
        let ender = match self.gate.provider.ender() {
            Ok(ender) => ender,
            Err(trouble) => return self.turned_down(self.unreachable(&trouble)),
        };
        if self.write(self.leaves(server)).is_err() {
            return self.unkept();
        }
        match self.gate.provider.cancel(ender, server) {
            Ok(on) => self.done(server.to_owned(), true, Some(on)),
            Err(trouble) => self.failed(&trouble),
        }
    }

    /// The server of this id as the provider has it, once it is certain to be the one that was ordered for the
    /// allocation: the provider's own name for it says so, which the database cannot.
    pub(super) fn its_own(&mut self, server: &str) -> Result<Server, Refusal> {
        if self.gate.limits.protects(server) {
            return Err(Refusal::Protected);
        }
        let seen = match self.gate.provider.server(server) {
            Ok(Some(seen)) => seen,
            Ok(None) => return Err(Refusal::NoServer),
            Err(trouble) => return Err(self.unreachable(&trouble)),
        };
        let is_its_own =
            seen.id == server && self.gate.limits.named(&seen.name).as_ref() == Some(&self.order.allocation);
        if is_its_own {
            Ok(seen)
        } else {
            Err(Refusal::Mismatch)
        }
    }

    /// The line written before a command to `server` leaves.
    pub(super) fn leaves(&self, server: &str) -> Entry {
        Entry::Sent {
            order: self.order.clone(),
            server: Some(server.to_owned()),
            terms: None,
        }
    }
}
