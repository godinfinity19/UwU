//! Rust Agent: applies a release to one managed server, and nothing else (V6 slice 4, ADR-183;
//! `NewVisionRust/MASTER-PLAN.md` §4 `applyRelease` and §8). Managed mode only: a self-managed server has no agent.
//!
//! A manifest arrives as the bytes its signer signed: `open` checks the signature over them before reading any of
//! them, and reads only the one spelling `canonical_bytes` writes.
//!
//! A release is begun only when its signature holds, it names this server and this generation, it has not expired,
//! this agent can run it and its artifact's bytes match its digest (`verify`). It is applied by allowlisted actions on
//! named components, never a command, a path or an address (`Action`), a step at a time from what the journal on the
//! host's disk says was done (`next_step`, `FileJournal`), so a reboot in the middle resumes where it stopped, and a
//! release older than one already begun is never begun (`Sequence`).
//!
//! The signature and the digest are ports (`Verifier`, `Hasher`); their adapters are Ed25519 and SHA-256 from reviewed
//! crates (`Ed25519Verifier`, `Sha256Hasher`, ADR-186).

mod crypto;
mod file_journal;
mod install;
mod release;
mod verify;

pub use crypto::{Ed25519Verifier, KeyRejected, Sha256Hasher};
pub use file_journal::{FileJournal, JournalError};
pub use install::{next_step, Entry, Next};
pub use release::{
    Action, Compat, Component, Digest, Generation, Malformed, Manifest, ReleaseId, Sequence, ServerId, Signature,
    Version,
};
pub use verify::{open, verify, verify_to_resume, Hasher, HostFacts, Refusal, Verified, Verifier};
