//! Whether a release may be applied to this host. The signature is checked first, so nothing a forged manifest says is
//! believed; then the server, the time, the generation, the agent, and the artifact's bytes as they stream past.

use std::io::Read;

use crate::release::{Digest, Generation, Manifest, ServerId, Signature, Version, MANIFEST_MAX};

/// A release is issued for the deploy at hand: one signed to stay valid longer is refused, so an old signature cannot be
/// replayed much later.
const VALIDITY_MAX_MS: u64 = 24 * 60 * 60 * 1000;

/// Checks the release signer's signature: `Ed25519Verifier` (ADR-186). The signing key never reaches a host or an
/// untrusted build.
pub trait Verifier {
    fn holds(&self, message: &[u8], signature: &Signature) -> bool;
}

/// Digests an artifact as it streams, never held whole.
pub trait Hasher {
    fn digest(&self, artifact: &mut dyn Read) -> std::io::Result<Digest>;
}

/// A manifest that passed `verify` or `verify_to_resume`: the only thing `next_step` takes, so nothing unverified is
/// ever applied.
#[derive(Clone, Copy, Debug)]
pub struct Verified<'m> {
    manifest: &'m Manifest,
}

impl<'m> Verified<'m> {
    pub fn manifest(&self) -> &'m Manifest {
        self.manifest
    }
}

/// What the agent knows of its own host.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HostFacts {
    pub server: ServerId,
    /// The generation the agent was enrolled under for this server.
    pub generation: Generation,
    pub agent: Version,
    pub now_ms: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The signature does not hold for these bytes.
    Unsigned,
    OtherServer,
    Expired,
    ValidTooLong,
    /// Older is a release of a lost authority; newer is one this host was not enrolled for.
    OtherGeneration {
        release: Generation,
        host: Generation,
    },
    Incompatible,
    DigestMismatch,
    /// The artifact could not be read to its end.
    ArtifactUnreadable,
    /// Not a manifest in the one spelling this agent reads, or longer than any manifest.
    Malformed,
}

/// The manifest in the bytes a release arrived with. The signature is checked over those very bytes before any of them
/// is read (authenticate, then parse), so the reader only ever sees what the signer wrote; and bytes longer than any
/// manifest are refused before a signature is checked over them.
pub fn open<V: Verifier>(bytes: &[u8], signature: &Signature, verifier: &V) -> Result<Manifest, Refusal> {
    if bytes.len() > MANIFEST_MAX {
        return Err(Refusal::Malformed);
    }
    if !verifier.holds(bytes, signature) {
        return Err(Refusal::Unsigned);
    }
    Manifest::from_canonical(bytes).map_err(|_| Refusal::Malformed)
}

/// May this release be begun now.
pub fn verify<'m, V: Verifier, H: Hasher>(
    manifest: &'m Manifest,
    signature: &Signature,
    artifact: &mut dyn Read,
    host: &HostFacts,
    verifier: &V,
    hasher: &H,
) -> Result<Verified<'m>, Refusal> {
    check(manifest, signature, artifact, host, verifier, hasher, true)
}

/// May a release begun before a reboot be finished. Its expiry was for beginning it; the rest holds as before, so a
/// release whose authority moved meanwhile stops.
pub fn verify_to_resume<'m, V: Verifier, H: Hasher>(
    manifest: &'m Manifest,
    signature: &Signature,
    artifact: &mut dyn Read,
    host: &HostFacts,
    verifier: &V,
    hasher: &H,
) -> Result<Verified<'m>, Refusal> {
    check(manifest, signature, artifact, host, verifier, hasher, false)
}

fn check<'m, V: Verifier, H: Hasher>(
    manifest: &'m Manifest,
    signature: &Signature,
    artifact: &mut dyn Read,
    host: &HostFacts,
    verifier: &V,
    hasher: &H,
    expiry_applies: bool,
) -> Result<Verified<'m>, Refusal> {
    if !verifier.holds(&manifest.canonical_bytes(), signature) {
        return Err(Refusal::Unsigned);
    }
    if manifest.target != host.server {
        return Err(Refusal::OtherServer);
    }
    if expiry_applies && host.now_ms >= manifest.expires_at_ms {
        return Err(Refusal::Expired);
    }
    if expiry_applies && manifest.expires_at_ms.saturating_sub(host.now_ms) > VALIDITY_MAX_MS {
        return Err(Refusal::ValidTooLong);
    }
    if manifest.generation != host.generation {
        return Err(Refusal::OtherGeneration {
            release: manifest.generation,
            host: host.generation,
        });
    }
    if !manifest.agent.admits(host.agent) {
        return Err(Refusal::Incompatible);
    }
    let digest = hasher.digest(artifact).map_err(|_| Refusal::ArtifactUnreadable)?;
    if digest != manifest.digest {
        return Err(Refusal::DigestMismatch);
    }
    Ok(Verified { manifest })
}
