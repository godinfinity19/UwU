//! Rust Ops: the company's infrastructure controller (V5, ADR-178).
//!
//! It compares what an allocation should be with what the provider says it is, and decides the one next step. A step
//! that costs money or cannot be taken back is issued once per intent: its key is reserved in the journal before the
//! provider is asked, and a lost answer is never retried blind (`NeedsReview`). A command from an older generation of
//! the server is refused, so a controller that lost authority cannot act.
//!
//! This crate decides; it calls nothing. The provider adapter (today `lib/contabo/adapter.ts`, ADR-081) and the
//! durable journal (a Postgres table) are ports the caller supplies.

mod plan;
mod state;

pub use plan::{plan, Decision, Policy, ReviewReason};
pub use state::{
    AllocationId, CommandKind, Desired, DesiredState, Generation, IntentKey, Observed, Outcome, Pending, ServerStatus,
};

/// The durable record of intents: a key is reserved once, by one controller, before its command is sent.
pub trait Journal {
    /// Reserve `key` for this controller. False when another controller reserved it first: that one sends it.
    fn reserve(&mut self, key: &IntentKey) -> bool;
}
