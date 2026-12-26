//! Rust Agent: applies a release to one managed server, and nothing else (V6 slice 4, ADR-183;
//! `NewVisionRust/MASTER-PLAN.md` §4 `applyRelease` and §8). Managed mode only: a self-managed server has no agent.
//!
//! A manifest arrives as the bytes its signer signed: `open` checks the signature over them before reading any of
//! them, and reads only the one spelling `canonical_bytes` writes.
//!
//! It is for this host only when it names this server, this generation and an agent this one is (`verify`).
//!
//! `Home::apply` takes it from there: the artifact is digested as it is written to the agent's own disk, the allowlisted
//! actions run on named components, never a command, a path or an address (`Action`), and the release is applied once
//! the host answers. An unhealthy one, or one whose step was tried three times without ending, goes back to the healthy
//! release before it, all but an engine that was moved on from it (`Ran`): that one runs on in what it has. Each step is
//! decided from the journal on the host's disk (`next_step`), so a reboot at any moment resumes where it stopped, a
//! release that takes the host down is counted by the boots it cost, and one older than a release already begun is never
//! begun (`Sequence`).
//!
//! Which server and generation the host is under it hears from the product (ADR-206): it is let in once, by the token
//! its server was prepared with (`Prepared`), and known afterwards by a key it made itself (`Home::identity`), which
//! signs every `Ask`. A customer's own server has no agent, so a host the product refuses asks nothing more.
//!
//! `uwu-agent run` is that asking as a service (ADR-207): `Start` reads what the service manager hands it, `Program`
//! asks the `Product` turn by turn, and `ProductDoor` is the product's door. The product offers the newest release of the
//! host's generation until it was told how it ended. Whose signature makes one good the product does not say: the
//! signer's key came with the token, at the server's first boot, and a host brought none applies nothing.
//!
//! The machine itself is a port (`Host`), and `Systemd` is a real server: the agent has a user of its own there and no
//! power but twelve requests of the service manager, by the names of units that were on the host before any release. A
//! release's artifact is a `Stack`, the images each component runs by their digests; Root's one-shots (`Installer`)
//! check it again before an image is brought and before a component is told of it. What it was told of a component takes
//! in its own unit, as it is started (`Taker`): until then the host runs, and would boot, what ran well. A release is
//! begun only once its images are there and it is offered again, since the product offers none while work of the
//! customer's is under way (`Updates`). The files a host needs for that are in the program (`lay_host_files`), and so is
//! how each component's containers are run (`Run`), which is written beside the images.
//!
//! The signature and the digest are ports (`Verifier`, `Hasher`); their adapters are Ed25519 and SHA-256 from reviewed
//! crates (`Ed25519Verifier`, `Sha256Hasher`, ADR-186).

mod ask;
mod compose;
mod crypto;
mod disk;
mod file_journal;
mod home;
mod host_files;
mod identity;
mod install;
mod installer;
mod log;
mod newest;
mod prepared;
mod product;
mod program;
mod ran;
mod random;
mod release;
mod releases;
mod shape;
mod stack;
mod standing;
mod start;
mod systemd;
mod take;
mod updates;
mod verify;

pub use ask::{read_answer, Answer, Ask, Ended, EnrollmentToken, Envelope, Reason};
pub use crypto::{Ed25519Verifier, KeyRejected, Sha256Hasher};
pub use disk::{Durable, Fsync};
pub use file_journal::JournalError;
pub use home::{Halt, Home, HomeError, Host};
pub use host_files::lay_host_files;
pub use identity::IdentityError;
pub use install::{next_step, Next, Verdict, Work};
pub use installer::{Installer, NotInstalled};
pub use log::Log;
pub use prepared::Prepared;
pub use product::{now_ms, Product, ProductDoor, Unheard};
pub use program::{Program, Turn};
pub use release::{
    Action, Compat, Component, Digest, Generation, Malformed, Manifest, ReleaseId, Sequence, ServerId, Signature,
    Version,
};
pub use shape::Run;
pub use stack::Stack;
pub use standing::{Begun, Entry};
pub use start::{Start, Unready};
pub use systemd::Systemd;
pub use take::{NotTaken, Taker};
pub use uwu_protocol::{Endpoint, RequestKey};
pub use verify::{open, verify, Hasher, HostFacts, Refusal, Verified, Verifier};
