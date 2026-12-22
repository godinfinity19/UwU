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
//! release before it. Each step is decided from the journal on the host's disk (`next_step`), so a reboot at any moment
//! resumes where it stopped, a release that takes the host down is counted by the boots it cost, and one older than a
//! release already begun is never begun (`Sequence`).
//!
//! The machine itself is a port (`Host`), and its adapter is not written yet (ISSUES `W-221`).
//!
//! The signature and the digest are ports (`Verifier`, `Hasher`); their adapters are Ed25519 and SHA-256 from reviewed
//! crates (`Ed25519Verifier`, `Sha256Hasher`, ADR-186).

mod crypto;
mod file_journal;
mod home;
mod install;
mod release;
mod releases;
mod standing;
mod verify;

pub use crypto::{Ed25519Verifier, KeyRejected, Sha256Hasher};
pub use file_journal::JournalError;
pub use home::{Halt, Home, HomeError, Host};
pub use install::{next_step, Next, Verdict, Work};
pub use release::{
    Action, Compat, Component, Digest, Generation, Malformed, Manifest, ReleaseId, Sequence, ServerId, Signature,
    Version,
};
pub use standing::{Begun, Entry};
pub use verify::{open, verify, Hasher, HostFacts, Refusal, Verified, Verifier};
