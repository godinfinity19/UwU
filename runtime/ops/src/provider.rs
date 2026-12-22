//! The port to a hosting provider (today `lib/hosting/port.ts` in TypeScript; OVH and Contabo adapters).

use crate::state::{AllocationId, Intent, ServerStatus};

/// The provider's own id for a server or an order, as it returned it. Never a secret.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct ProviderRef(pub String);

/// What the provider holds for an allocation, found by a correlated lookup: every order carries the allocation's id,
/// so a server can be found again after its answer was lost.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Lookup {
    Nothing,
    Server {
        reference: ProviderRef,
        status: ServerStatus,
        /// The provider names a day it ends the server's contract on: it was cancelled, and runs on until then.
        ending: bool,
    },
    /// More than one server answers to the allocation: an order went twice, or a person made one by hand. Which to
    /// keep is a person's call.
    Several,
}

/// How the provider answered a command.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Answer {
    /// It took the command; the reference names the server it ordered or ends.
    Accepted(ProviderRef),
    /// It refused outright: nothing happened.
    Refused,
    /// The request left and no answer came back: it may or may not have happened.
    Lost,
}

/// The provider could not be asked at all; nothing was sent.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Unreachable;

pub trait Provider {
    fn lookup(&mut self, allocation: &AllocationId) -> Result<Lookup, Unreachable>;
    /// Send one command. Called only for an intent the journal reserved for this controller.
    fn send(&mut self, intent: &Intent) -> Answer;
    /// What became of a reinstall whose answer was lost: it asks and sends nothing. `Accepted` is that the provider took
    /// it, `Refused` that it never reached the provider and never will, `Lost` that nobody can say yet. No server shows
    /// in a lookup that it was reinstalled, as one shows that it was ordered, so a reinstall has a question of its own
    /// (ADR-209).
    fn outcome(&mut self, reinstall: &Intent) -> Result<Answer, Unreachable>;
}
