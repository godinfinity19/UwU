//! The port to a hosting provider (today `lib/hosting/port.ts` in TypeScript; OVH and Contabo adapters).

use crate::state::{AllocationId, Intent, ServerStatus};

/// The provider's own id for a server or an order, as it returned it. Never a secret.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct ProviderRef(pub String);

/// What the provider holds for an allocation. An order the provider took is looked up by the id it gave it, and one it
/// may have taken by the allocation's name, which every order carries, so a server is found again after its answer was
/// lost.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Lookup {
    /// No order is known to have been taken, and nothing carries the allocation's name.
    Nothing,
    /// The provider answers that the server it gave its id for is not there: its contract is over.
    Gone,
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
    /// What became of a command whose answer was lost: it asks and sends nothing. `Accepted` is that the provider took
    /// it, `Refused` that it turned it down, or that it never left and never will, `Lost` that nobody can say yet.
    /// Whoever sends the commands keeps a receipt of each and looks at the provider for one with no answer, so what
    /// became of it is theirs to say and never read here from what a lookup shows (ADR-249).
    fn outcome(&mut self, command: &Intent) -> Result<Answer, Unreachable>;
}
