//! What became of a command whose answer was lost.

use super::{Gate, Turn};
use crate::journal::{Closed, Journal, Receipt, Sending};
use crate::ledger::{Fate, Sent};
use crate::servers::{Named, Provider, Trouble};
use crate::wire::{Answer, Kind, Order, Refusal};

/// How much later than the record's first line a receipt has to be for the record to have known its command.
const CLOCKS_APART_MS: u64 = 60_000;

/// How long an end the provider took may go without its last day on the server. Past it the end never arrived.
const SHOWS_ITS_END_WITHIN_MS: u64 = 3_600_000;

impl<J: Journal, P: Provider> Gate<J, P> {
    /// Asks and never sends. Waits for the command itself if that is still being taken.
    pub(super) fn outcome(&self, order: &Order) -> Answer {
        let Ok(ledger) = self.ledger.lock() else {
            return Answer::Unknown;
        };
        let sendings = match self.asked(|journal| journal.sendings(&order.allocation)) {
            Ok(sendings) => sendings,
            Err(fault) => return self.unread(&order.allocation, &fault),
        };
        let Some(sending) = sendings.iter().find(|sending| sending.is(order)) else {
            return Answer::Unknown;
        };
        if sending.is_reserved {
            // whoever holds it may be about to send it
            return Answer::Unknown;
        }
        let sent = ledger.book().sent(order).cloned();
        let Some(receipt) = &sending.receipt else {
            return match sent {
                // without a receipt it never passed the database, and an intent that is no longer reserved gets none
                None => Answer::TurnedDown(Refusal::NeverSent),
                // it left, and the database was brought back from before that: a person's to sort out
                Some(_) => Answer::Unknown,
            };
        };
        match &receipt.answer {
            Some(Closed::Accepted(server)) => return Answer::Accepted(server.clone()),
            Some(Closed::Refused) => return Answer::Refused,
            None => {}
        }
        let mut turn = Turn {
            gate: self,
            ledger,
            order,
            receipt: receipt.id,
        };
        turn.found_out(sent.as_ref(), receipt, &sendings)
    }
}

impl<J: Journal, P: Provider> Turn<'_, J, P> {
    /// Finds out what became of a command nobody heard the end of, first from our own record and then from the
    /// provider.
    fn found_out(&mut self, sent: Option<&Sent>, receipt: &Receipt, sendings: &[Sending]) -> Answer {
        let Some(sent) = sent else {
            let opened_at = self.ledger.book().opened_at();
            return if receipt.given_at > opened_at.saturating_add(CLOCKS_APART_MS) {
                // the record has every command that left since it was opened, and this is not one
                self.turned_down(Refusal::NeverSent)
            } else {
                Answer::Unknown
            };
        };
        if sent.fate == Fate::Refused {
            return self.refused();
        }
        match self.order.kind {
            Kind::Create => self.ordered(sent),
            Kind::Cancel => self.ended(sent),
            Kind::Reinstall => self.wiped(sent, sendings),
        }
    }

    /// Was the server bought? If one stands under the name it was ordered by, it was, and its id is kept now.
    fn ordered(&mut self, sent: &Sent) -> Answer {
        if let Fate::Accepted(server) = &sent.fate {
            return self.accepted(server, None);
        }
        let name = self.gate.limits.server_name(&self.order.allocation);
        match self.gate.provider.named(&name) {
            Ok(Named::One(server)) => {
                let as_asked = sent.terms.as_ref().is_some_and(|terms| server.is_on(terms));
                self.done(server.id, as_asked, None)
            }
            Ok(Named::Nothing | Named::Several) => Answer::Unknown,
            Err(trouble) => self.still_unknown(&trouble),
        }
    }

    /// An end is read off the server itself. One that stands on past its time with no last day was not ended, so this
    /// try is closed as refused and Rust Ops sends the next; `cancel` looks for a last day before it sends, so an end
    /// that only came late is not sent twice. A server that is not shown says nothing of its end: a person looks.
    fn ended(&mut self, sent: &Sent) -> Answer {
        let Some(server) = sent.server.clone() else {
            return Answer::Unknown;
        };
        let seen = match self.gate.provider.server(&server) {
            Ok(Some(seen)) => seen,
            Ok(None) => return Answer::Unknown,
            Err(trouble) => return self.still_unknown(&trouble),
        };
        match seen.ends_on {
            Some(on) => self.done(server, true, Some(on)),
            None if (self.gate.clock)().saturating_sub(sent.at) > SHOWS_ITS_END_WITHIN_MS => {
                self.failed(&Trouble::Refused("the provider shows no end of it".to_owned()))
            }
            None => Answer::Unknown,
        }
    }

    /// Was the server wiped? Either the system that the wipe installed has called in, or the provider's history holds
    /// the wipe.
    fn wiped(&mut self, sent: &Sent, sendings: &[Sending]) -> Answer {
        let Some(server) = sent.server.clone() else {
            return Answer::Unknown;
        };
        if let Fate::Accepted(_) = sent.fate {
            return self.accepted(&server, None);
        }
        // the host this wipe installs carries a token nothing else was given, so its word goes before the provider's;
        // the database answers for the allocation's present generation, and a later one's host says nothing of this wipe
        let is_present = sendings
            .iter()
            .all(|sending| sending.generation <= self.order.generation);
        if is_present {
            match self.gate.asked(|journal| journal.is_host_heard(&self.order.allocation)) {
                Ok(true) => return self.done(server, true, None),
                Ok(false) => {}
                Err(fault) => return self.gate.unread(&self.order.allocation, &fault),
            }
        }
        match self.gate.provider.was_wiped(&server, &super::request_name(self.order)) {
            Ok(true) => self.done(server, true, None),
            Ok(false) => Answer::Unknown,
            Err(trouble) => self.still_unknown(&trouble),
        }
    }

    /// The provider could not be asked just now. That says nothing about the command, so the question stays open.
    fn still_unknown(&self, trouble: &Trouble) -> Answer {
        self.gate.trouble("provider", &self.order.allocation, &trouble.words());
        Answer::Unknown
    }
}
