//! The port to the durable record of intents.

use crate::state::IntentKey;

/// The durable record of intents: a key is reserved once, by one controller, before its command is sent.
pub trait Journal {
    /// Reserve `key` for this controller. False when another controller reserved it first: that one sends it.
    fn reserve(&mut self, key: &IntentKey) -> bool;
}
