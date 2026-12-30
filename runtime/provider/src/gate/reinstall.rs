//! A server wiped and prepared again.

use sha2::{Digest, Sha256};

use super::Turn;
use crate::journal::Journal;
use crate::servers::{Provider, Wipe};
use crate::wire::{Answer, Order, Refusal};

impl<J: Journal, P: Provider> Turn<'_, J, P> {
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
            Err(trouble) => {
                let why = self.unreachable(&trouble);
                return self.turned_down(why);
            }
        }
        if !self.has_room_today(self.gate.limits.wipes_a_day) {
            return self.turned_down(Refusal::Ceiling);
        }
        let first_boot = match self.prepared_host() {
            Ok(document) => document,
            Err(answer) => return answer,
        };
        if let Err(why) = self.write(self.leaves(server)) {
            return self.turned_down(why);
        }
        let wiped = self.gate.provider.wipe(&Wipe {
            server,
            request: &request,
            first_boot: &first_boot,
        });
        match wiped {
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
    let mut name = [0_u8; 16];
    name.iter_mut()
        .zip(Sha256::digest(command.as_bytes()))
        .for_each(|(byte, of)| *byte = of);
    name[6] = (name[6] & 0x0f) | 0x40;
    name[8] = (name[8] & 0x3f) | 0x80;
    let hex: String = name.iter().map(|byte| format!("{byte:02x}")).collect();
    let part = |from: usize, to: usize| &hex[from..to];
    [part(0, 8), part(8, 12), part(12, 16), part(16, 20), part(20, 32)].join("-")
}
