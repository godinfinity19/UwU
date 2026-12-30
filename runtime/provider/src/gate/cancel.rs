//! A server's end.

use super::Turn;
use crate::journal::Journal;
use crate::ledger::Entry;
use crate::servers::{Provider, Server};
use crate::wire::{Answer, Refusal};

impl<J: Journal, P: Provider> Turn<'_, J, P> {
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
        if let Err(why) = self.write(self.leaves(server)) {
            return self.turned_down(why);
        }
        match self.gate.provider.cancel(server) {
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
            Ok(seen) => seen,
            Err(trouble) => return Err(self.unreachable(&trouble)),
        };
        let Some(seen) = seen else {
            self.write(Entry::Gone {
                allocation: self.order.allocation.clone(),
                server: Some(server.to_owned()),
            })?;
            return Err(Refusal::NoServer);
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
