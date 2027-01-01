//! A new server.

use super::Turn;
use crate::first_boot;
use crate::journal::{HostOpened, HostToken, Journal};
use crate::ledger::Entry;
use crate::limits::Terms;
use crate::servers::{NewServer, Provider};
use crate::wire::{Answer, Refusal};
use crate::Day;

/// What the allocation has already, as the provider and the record tell it.
enum Has {
    /// Nothing, and there is room for one.
    Room,
    /// This very server, on the terms it was asked on: it was ordered before, and its order's answer was lost.
    Server(String),
}

impl<J: Journal, P: Provider> Turn<'_, J, P> {
    /// Orders a server for a customer. The order is written in our own record before it is sent to the provider, so
    /// an answer that gets lost can still be traced and the same server is not bought twice.
    pub(super) fn create(&mut self, terms: &Terms) -> Answer {
        match self.what_it_has(terms) {
            Ok(Has::Room) => {}
            Ok(Has::Server(server)) => return self.accepted(&server, None),
            Err(why) => return self.turned_down(why),
        }
        let orderer = match self.gate.provider.orderer() {
            Ok(orderer) => orderer,
            Err(trouble) => return self.turned_down(self.unreachable(&trouble)),
        };
        // opened only now that the order is certain to be sent: a new token ends the one an earlier order sent
        let first_boot = match self.prepared_host() {
            Ok(document) => document,
            Err(answer) => return answer,
        };
        let sent = Entry::Sent {
            order: self.order.clone(),
            server: None,
            terms: Some(terms.clone()),
        };
        if self.write(sent).is_err() {
            return self.unkept();
        }
        let name = self.gate.limits.server_name(&self.order.allocation);
        let new = NewServer {
            name: &name,
            terms,
            first_boot: &first_boot,
        };
        match self.gate.provider.order(orderer, &new) {
            Ok(ordered) => self.done(ordered.server, ordered.as_asked, None),
            Err(trouble) => self.failed(&trouble),
        }
    }

    /// Every check before money is spent: the terms are ones we order on, nothing waits for a person, this customer has no
    /// server yet, and the ceilings of the day and the month have room.
    fn what_it_has(&mut self, terms: &Terms) -> Result<Has, Refusal> {
        let limits = &self.gate.limits;
        if !limits.sells(&limits.provider, terms) {
            return Err(Refusal::Terms);
        }
        let today = self.gate.today().ok_or(Refusal::Unrecorded)?;
        self.recount(&today)?;
        let book = self.ledger.book();
        if book.standing(&today).any(|stood| !stood.as_asked) {
            return Err(Refusal::Held);
        }
        let allocation = &self.order.allocation;
        if let Some(stood) = book.standing(&today).find(|stood| &stood.allocation == allocation) {
            return match &stood.server {
                Some(server) if stood.ends_on.is_none() && &stood.terms == terms => Ok(Has::Server(server.clone())),
                // on its way out, on other terms, or ordered with no answer yet: not one more beside it
                _ => Err(Refusal::Held),
            };
        }
        if self.has_room_today(self.gate.limits.orders_a_day) && self.has_room_for(&today, terms.monthly_cents) {
            Ok(Has::Room)
        } else {
            Err(Refusal::Ceiling)
        }
    }

    /// What the provider is to give the host at its first boot, with a token that lets it in once.
    pub(super) fn prepared_host(&self) -> Result<String, Answer> {
        let opened = self
            .gate
            .asked(|journal| journal.open_host(&self.order.allocation, self.order.generation));
        match opened {
            Ok(HostOpened::Opened(token)) => self.document(&token),
            Ok(HostOpened::No(why)) => Err(self.turned_down(why)),
            Err(fault) => Err(self.gate.unread(&self.order.allocation, &fault)),
        }
    }

    /// Puts the token into what the server reads at its first boot.
    fn document(&self, token: &HostToken) -> Result<String, Answer> {
        let agent = &self.gate.limits.agent;
        first_boot::document(&self.order.allocation, token, agent).map_err(|_| self.turned_down(Refusal::Unrecorded))
    }

    /// The provider did it. The record says so before the database does.
    pub(super) fn done(&mut self, server: String, as_asked: bool, ends_on: Option<Day>) -> Answer {
        if !as_asked {
            let words = "the provider's server is not the one that was asked for";
            self.gate.trouble("provider", &self.order.allocation, words);
        }
        let accepted = Entry::Accepted {
            order: self.order.clone(),
            server: server.clone(),
            as_asked,
        };
        // it happened whether or not the line is kept: the order's own line is there, and the next start asks again
        let _ = self.write(accepted);
        if let Some(on) = &ends_on {
            let _ = self.write(Entry::Ends {
                server: server.clone(),
                on: on.clone(),
            });
        }
        self.accepted(&server, ends_on)
    }
}
