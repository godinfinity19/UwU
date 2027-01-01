//! What stands at the provider for an allocation.

use std::net::IpAddr;

use super::{Gate, Said};
use crate::journal::{Journal, Sending};
use crate::servers::{Named, Provider, Server};
use crate::wire::{Allocation, Seen};

impl<J: Journal, P: Provider> Gate<J, P> {
    /// Asked by the id of the server that was ordered; by its name only while no order is known to have been taken,
    /// since a provider's list may be behind its orders and an id it once gave cannot be.
    pub(super) fn lookup(&self, allocation: &Allocation) -> Said {
        let sendings = match self.asked(|journal| journal.sendings(allocation)) {
            Ok(sendings) => sendings,
            Err(fault) => {
                self.unread(allocation, &fault);
                return Said::Unread;
            }
        };
        let read = match sendings.iter().rev().find_map(Sending::ordered) {
            Some(id) => self.provider.server(id).map(|server| self.ordered(allocation, server)),
            None => {
                let named = self.provider.named(&self.limits.server_name(allocation));
                named.map(|named| self.by_name(allocation, named))
            }
        };
        match read {
            Ok(seen) => Said::Seen(seen),
            Err(trouble) => {
                self.trouble("provider", allocation, &trouble.words());
                Said::Unread
            }
        }
    }

    /// What is said of the server that was paid for: here, gone, or under somebody else's name.
    fn ordered(&self, allocation: &Allocation, server: Option<Server>) -> Seen {
        match server {
            None => Seen::Gone,
            Some(server) if self.limits.named(&server.name).as_ref() == Some(allocation) => {
                self.seen(allocation, server)
            }
            // the server it paid for goes under another's name: a person has to look before anything is done to either
            Some(_) => Seen::Several,
        }
    }

    /// What is said when no order is known and only the name could be looked for.
    fn by_name(&self, allocation: &Allocation, named: Named) -> Seen {
        match named {
            Named::Nothing => Seen::Nothing,
            Named::One(server) => self.seen(allocation, server),
            Named::Several => Seen::Several,
        }
    }

    /// Answers how the server is doing, and on the way keeps its address for the customer's page.
    fn seen(&self, allocation: &Allocation, server: Server) -> Seen {
        if let Some(ipv4) = server.ipv4 {
            // kept for the customer's page and told again at each lookup, so one that fails is no answer's loss
            if let Err(fault) = self.asked(|journal| journal.address(allocation, IpAddr::V4(ipv4))) {
                self.unread(allocation, &fault);
            }
        }
        Seen::Server {
            reference: server.id,
            status: server.status,
            ends_on: server.ends_on,
        }
    }
}
