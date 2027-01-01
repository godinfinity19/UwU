//! What the company pays for, told by the provider and kept in the record.

use super::Turn;
use crate::journal::Journal;
use crate::ledger::{Entry, Standing};
use crate::limits::Terms;
use crate::servers::{Provider, Server};
use crate::wire::Refusal;
use crate::Day;

/// An order without an answer, whose server the provider does not show, is taken for one that never came to be after a
/// day: a provider's list may be behind its orders, by how long is not known.
const LOST_AFTER_MS: u64 = 86_400_000;

impl<J: Journal, P: Provider> Turn<'_, J, P> {
    /// Brings the record up to what the provider has: the days servers end on, the orders that were never answered, and
    /// any server that wears one of our names and was not ordered here. That one, and a server nobody ended that the
    /// provider does not show, are held against every later order until a person opened the record anew.
    pub(super) fn recount(&mut self, today: &Day) -> Result<(), Refusal> {
        let servers = match self.gate.provider.servers() {
            Ok(servers) => servers,
            Err(trouble) => return Err(self.unreachable(&trouble)),
        };
        let standing: Vec<Standing> = self.ledger.book().standing(today).cloned().collect();
        for stood in &standing {
            match &stood.server {
                Some(id) => self.recount_server(stood, id, &servers)?,
                None => self.recount_order(stood, &servers)?,
            }
        }
        self.count_strangers(today, &servers)
    }

    /// A server that is not on the list is asked for by its id. One the provider shows no more is counted all the same,
    /// since a reader that may not see a server is answered as if there were none: until the day it ends, or, when
    /// nobody ended it, with nothing ordered beside it.
    fn recount_server(&mut self, stood: &Standing, id: &str, servers: &[Server]) -> Result<(), Refusal> {
        let asked;
        let server = match servers.iter().find(|server| server.id == id) {
            Some(server) => Some(server),
            None => {
                asked = match self.gate.provider.server(id) {
                    Ok(server) => server,
                    Err(trouble) => return Err(self.unreachable(&trouble)),
                };
                asked.as_ref()
            }
        };
        match server {
            Some(server) => self.keep_end(stood.ends_on.as_ref(), server),
            None if stood.ends_on.is_some() => Ok(()),
            None => {
                let words = "a server nobody ended is not at the provider";
                self.gate.trouble("count", &stood.allocation, words);
                Err(Refusal::Held)
            }
        }
    }

    /// Writes the day a server ends, when it is not the day the record holds.
    pub(super) fn keep_end(&mut self, known: Option<&Day>, server: &Server) -> Result<(), Refusal> {
        match &server.ends_on {
            Some(on) if known != Some(on) => self.write(Entry::Ends {
                server: server.id.clone(),
                on: on.clone(),
            }),
            _ => Ok(()),
        }
    }

    /// An order whose answer was lost. Its server is looked for by the name it was ordered under: found, it is
    /// counted as bought; not found for a day, it is taken off the count.
    fn recount_order(&mut self, stood: &Standing, servers: &[Server]) -> Result<(), Refusal> {
        let name = self.gate.limits.server_name(&stood.allocation);
        let mut named = servers.iter().filter(|server| server.name == name);
        match (named.next(), named.next(), &stood.order) {
            (Some(server), None, Some(order)) => {
                self.write(Entry::Accepted {
                    order: order.clone(),
                    server: server.id.clone(),
                    as_asked: server.is_on(&stood.terms),
                })?;
                self.keep_end(None, server)
            }
            (None, _, _) if (self.gate.clock)().saturating_sub(stood.since) > LOST_AFTER_MS => {
                self.write(Entry::Lost {
                    allocation: stood.allocation.clone(),
                })
            }
            _ => Ok(()),
        }
    }

    /// A server that wears one of our names and was not ordered here still costs the company money, so it is counted,
    /// and a person is called to look at it.
    fn count_strangers(&mut self, today: &Day, servers: &[Server]) -> Result<(), Refusal> {
        for server in servers {
            let ended = server.ends_on.as_ref().is_some_and(|on| on < today);
            let is_known = |stood: &Standing| stood.server.as_ref() == Some(&server.id);
            let Some(allocation) = self.gate.limits.named(&server.name) else {
                continue;
            };
            if ended || self.ledger.book().standing(today).any(is_known) {
                continue;
            }
            self.gate
                .trouble("count", &allocation, "a server of this name was not ordered here");
            let terms = self.taken_for(server);
            let found = Entry::Found {
                allocation,
                server: server.id.clone(),
                terms,
                as_asked: false,
            };
            self.write(found)?;
            self.keep_end(None, server)?;
        }
        Ok(())
    }

    /// What a server nobody ordered here is counted at: its product's price, or the whole ceiling for a product the
    /// limits do not name.
    fn taken_for(&self, server: &Server) -> Terms {
        let limits = &self.gate.limits;
        let product = server.product.clone().unwrap_or_default();
        Terms {
            monthly_cents: limits.price(&product).unwrap_or(limits.monthly_cents),
            product,
            region: server.region.clone().unwrap_or_default(),
        }
    }

    /// Whether one more server at this price is within what the gateway may keep.
    pub(super) fn has_room_for(&self, today: &Day, monthly_cents: u32) -> bool {
        let limits = &self.gate.limits;
        let mut servers = 1_u32;
        let mut cents = u64::from(monthly_cents);
        for stood in self.ledger.book().standing(today) {
            servers = servers.saturating_add(1);
            cents = cents.saturating_add(u64::from(stood.terms.monthly_cents));
        }
        servers <= limits.servers && cents <= u64::from(limits.monthly_cents)
    }
}
