//! Test-only stand-ins for the two crypto ports. Neither is cryptography: they only let a test tell a signed release
//! from a forged one and a whole artifact from a changed one.

#![allow(dead_code)]

pub mod issued;
pub mod machine;
pub mod platter;
pub mod program;
pub mod root;
pub mod server;

use std::io::Read;

use serde_json::Value;
use uwu_agent::{
    verify, Action, Compat, Component, Digest, Generation, Hasher, HostFacts, Manifest, ReleaseId, Sequence, ServerId,
    Signature, Verified, Verifier, Version,
};

pub const NOW: u64 = 1_797_750_000_000;
/// `RestartSec=` in `deploy/uwu-agent.service`, held to it by `program.rs`.
pub const RESTART_AFTER: u64 = 30_000;
pub const ARTIFACT: &[u8] = b"release 2026.12.20 of the engine, the media service and the vault runtime";

/// What the door takes from one address in a minute, the number its own suite reads too.
pub fn door_limit() -> usize {
    let limits: Value = serde_json::from_str(include_str!("../contract/enrollment/limits.json"))
        .unwrap_or_else(|error| panic!("limits.json: {error}"));
    limits["requestsPerMinute"]
        .as_u64()
        .and_then(|limit| usize::try_from(limit).ok())
        .unwrap_or_else(|| panic!("limits.json names no requestsPerMinute: {limits}"))
}

/// "Signs" by folding a key into the bytes; holds only for the key it was made with.
pub struct Keyed(pub u64);

impl Keyed {
    pub fn sign(&self, message: &[u8]) -> Signature {
        Signature(fold(self.0, message).to_be_bytes().to_vec())
    }
}

impl Verifier for Keyed {
    fn holds(&self, message: &[u8], signature: &Signature) -> bool {
        signature.0 == fold(self.0, message).to_be_bytes()
    }
}

/// FNV-1a over the stream, as a digest stand-in.
pub struct Fnv;

impl Hasher for Fnv {
    fn digest(&self, artifact: &mut dyn Read) -> std::io::Result<Digest> {
        let mut bytes = Vec::new();
        artifact.read_to_end(&mut bytes)?;
        let hex: String = (0..4).map(|key| format!("{:016x}", fold(key, &bytes))).collect();
        Digest::from_hex(&hex).map_err(|_| std::io::Error::other("not a digest"))
    }
}

fn fold(key: u64, bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325 ^ key, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(0x0000_0100_0000_01b3)
    })
}

pub fn release(id: &str) -> ReleaseId {
    ReleaseId::parse(id).unwrap_or_else(|_| panic!("{id} is not a release id"))
}

pub fn server() -> ServerId {
    ServerId::parse("4f1c2a9e-7b3d-4c6a-9e21-0d5f8a7b6c43").unwrap_or_else(|_| panic!("not a server id"))
}

pub fn host() -> HostFacts {
    HostFacts {
        server: server(),
        generation: Generation(3),
        agent: Version(0, 4, 2),
    }
}

pub fn manifest() -> Manifest {
    Manifest {
        release: release("2026.12.20-1"),
        target: server(),
        generation: Generation(3),
        sequence: Sequence(7),
        expires_at_ms: NOW + 3_600_000,
        digest: digest_of(ARTIFACT),
        size: ARTIFACT.len() as u64,
        agent: Compat {
            from: Version(0, 4, 0),
            below: Some(Version(0, 5, 0)),
        },
        rollback: Some(release("2026.12.01-2")),
        actions: vec![
            Action::Install(Component::Engine),
            Action::Install(Component::Media),
            Action::Restart(Component::Engine),
            Action::Restart(Component::Media),
        ],
    }
}

pub fn digest_of(bytes: &[u8]) -> Digest {
    let mut reader = bytes;
    Fnv.digest(&mut reader)
        .unwrap_or_else(|_| panic!("a slice always reads"))
}

pub const SIGNER: Keyed = Keyed(0x5eed);

/// A manifest with the signature it travels with.
pub struct Signed {
    pub manifest: Manifest,
    pub signature: Signature,
}

pub fn signed(manifest: Manifest) -> Signed {
    let signature = SIGNER.sign(&manifest.canonical_bytes());
    Signed { manifest, signature }
}

impl Signed {
    /// As the agent holds it once `verify` passed.
    pub fn verified(&self) -> Verified<'_> {
        verify(&self.manifest, &self.signature, &host(), &SIGNER).unwrap_or_else(|r| panic!("not verified: {r:?}"))
    }
}
