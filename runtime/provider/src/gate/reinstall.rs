//! A server wiped and prepared again.

use sha2::{Digest, Sha256};

use super::Turn;
use crate::journal::Journal;
use crate::request_id::uuid;
use crate::servers::{Provider, Wipe};
use crate::wire::{Answer, Order, Refusal};

impl<J: Journal, P: Provider> Turn<'_, J, P> {
    /// Wipes a server and installs it again, as when it comes back from a customer. Everything on it is lost, so the
    /// provider's history is read first: a wipe that came through once is never sent a second time.
    pub(super) fn reinstall(&mut self, server: &str) -> Answer {
        if self.gate.limits.wipes_a_day == 0 {
            return self.turned_down(Refusal::WipesOff);
        }
        if let Err(why) = self.its_own(server) {
            return self.turned_down(why);
        }
        let request = request_name(self.order);
        // a record that was lost with the database does not know it, and the provider does: a server is wiped once
        match self.gate.provider.was_wiped(server, &request) {
            Ok(false) => {}
            Ok(true) => return self.accepted(server, None),
            Err(trouble) => return self.turned_down(self.unreachable(&trouble)),
        }
        if !self.has_room_today(self.gate.limits.wipes_a_day) {
            return self.turned_down(Refusal::Ceiling);
        }
        let wiper = match self.gate.provider.wiper() {
            Ok(wiper) => wiper,
            Err(trouble) => return self.turned_down(self.unreachable(&trouble)),
        };
        let first_boot = match self.prepared_host() {
            Ok(document) => document,
            Err(answer) => return answer,
        };
        if self.write(self.leaves(server)).is_err() {
            return self.unkept();
        }
        let wipe = Wipe {
            server,
            request: &request,
            first_boot: &first_boot,
        };
        match self.gate.provider.wipe(wiper, &wipe) {
            Ok(()) => self.done(server.to_owned(), true, None),
            Err(trouble) => self.failed(&trouble),
        }
    }
}

/// The name a wipe's request bears at the provider, a UUID of version 4 made of the command alone: whoever asks later
/// whether it came asks by the same name.
pub fn request_name(order: &Order) -> String {
    let command = format!(
        "uwu-reinstall/v1:{}:{}:{}",
        order.allocation, order.generation, order.attempt
    );
    let mut name = [0; 16];
    name.iter_mut()
        .zip(Sha256::digest(command.as_bytes()))
        .for_each(|(byte, of)| *byte = of);
    uuid(name)
}
