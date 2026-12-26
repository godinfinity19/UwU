//! Rust Ops: the company's infrastructure controller (V5, ADR-178; V6 slices 2 and 3, ADR-181 and ADR-182).
//!
//! It compares what an allocation should be with what the provider says it is, and takes the one next step. A step
//! that costs money or cannot be taken back is sent once per intent: the intent is reserved in the journal before the
//! provider is asked, a lost answer is settled by a correlated lookup or goes to a person and is never resent, and a
//! command from an older generation of the server is refused, so a controller that lost authority cannot act.
//!
//! `plan` decides and calls nothing; `reconcile` is one step through two ports, the `Journal` (migration `0033`,
//! ADR-180) and the `Provider` (the product's hosting port, `lib/hosting/port.ts`). `PostgresJournal`, behind the
//! `postgres` feature, is the journal itself (ADR-188), and `CommandProvider`, behind the `command` feature, is the
//! provider: one signed command to the product's hosting door (ADR-190). `MemoryJournal` and `FakeProvider` are the dry
//! run's adapters, and the ones the deterministic simulation drives. Every moment carries its clock in its type, the
//! journal's or the controller's (`At`), and a snapshot's are moved from one to the other at the read.
//!
//! `apply` is who holds a server, the company or its customer, as one state machine (`authority`), and the journal
//! keeps where each server stands on it (`Authorities`, ADR-197), moved only once the machine allows the move.
//! `restore` is one step of a server's way back from its customer: the reinstall that wipes it, sent once and settled
//! by the provider's own record of it (ADR-209), then the check of the host it installed (ADR-220).

mod authority;
mod check;
mod clock;
#[cfg(feature = "command")]
mod command;
mod fake;
mod handover;
#[cfg(feature = "command")]
mod http_date;
#[cfg(feature = "command")]
mod issue;
mod journal;
mod memory;
mod password;
mod plan;
#[cfg(feature = "postgres")]
mod postgres;
#[cfg(feature = "command")]
mod program;
mod provider;
mod reconcile;
#[cfg(feature = "command")]
mod release_key;
mod releases;
mod restore;
mod rounds;
mod runner;
mod state;

pub use authority::{apply, Authority, Cursor, Event, Export, Fact, HostSignal, Refusal, Stage};
pub use clock::{At, OnController, OnJournal};
#[cfg(feature = "command")]
pub use command::{CommandProvider, Skew};
pub use fake::{FakeProvider, Faults, SplitMix64};
pub use handover::{conduct, next, Awaited, Conducted, Conductor, HandoverStep, HandoverTick, Next, Waiting};
#[cfg(feature = "command")]
pub use issue::{issue, NotIssued, Order, Signer, Unsigned};
pub use journal::{
    Authorities, AuthorityMoved, DatabaseCode, DesireWritten, Desires, Handover, Handovers, Holder, HostSeen, Journal,
    JournalFault, OpenIntent, Rebuild, Rebuilds, ReportWritten, Reports, Reservation, Settle, Snapshot, Ticket,
    Unanswered, ATTEMPTS, LEASE_MS,
};
pub use memory::{ManualClock, MemoryJournal};
pub use password::JournalPassword;
pub use plan::{plan, Decision, Policy, ReviewReason};
#[cfg(feature = "postgres")]
pub use postgres::PostgresJournal;
#[cfg(feature = "command")]
pub use program::{read_command_key, Config, ConfigRefused, DoorClock, Log, Program, ReleaseConfig};
pub use provider::{Answer, Lookup, Provider, ProviderRef, Unreachable};
pub use reconcile::{reconcile, Controller, Step, Written};
#[cfg(feature = "command")]
pub use release_key::ReleaseKey;
pub use releases::{Offered, ReleaseEnded, ReleaseKept, ReleaseReserved, Releases, SignedRelease};
pub use restore::{restore, RestoreStep, RestoreTick, Restorer, Returning};
pub use rounds::Round;
pub use runner::{BadPace, Pace, Runner, Stepped, Stop, Tick};
pub use state::{
    AllocationId, CommandKind, Desired, DesiredState, Generation, Intent, Observed, Outcome, Pending, ServerStatus,
};
#[cfg(feature = "command")]
pub use uwu_protocol::{BadEndpoint, Endpoint, RequestKey};
