//! Whether a release may be applied to this host. The signature is checked first, so nothing a forged manifest says is
//! believed; then the server, the generation and the agent. Its time is judged where it is begun (`next_step`), and its
//! artifact's bytes as they are kept (`Home::apply`).

use std::io::Read;

use crate::release::{Digest, Generation, Manifest, ServerId, Signature, Version, MANIFEST_MAX};

/// Checks the release signer's signature: `Ed25519Verifier` (ADR-186). The signing key never reaches a host or an
/// untrusted build.
pub trait Verifier {
    fn holds(&self, message: &[u8], signature: &Signature) -> bool;
}

/// Digests an artifact as it streams, never held whole.
pub trait Hasher {
    fn digest(&self, artifact: &mut dyn Read) -> std::io::Result<Digest>;
}

/// A manifest that passed `verify`, with its signature: the only thing `next_step` and `Home::apply` take, so nothing
/// unverified is ever applied.
#[derive(Clone, Copy, Debug)]
pub struct Verified<'m> {
    manifest: &'m Manifest,
    signature: &'m Signature,
}

impl<'m> Verified<'m> {
    pub fn manifest(&self) -> &'m Manifest {
        self.manifest
    }

    pub(crate) fn signature(&self) -> &'m Signature {
        self.signature
    }
}

/// What the agent knows of its own host.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HostFacts {
    pub server: ServerId,
    /// The server's generation, as the product last said it to this host (`Answer::Held`).
    pub generation: Generation,
    pub agent: Version,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The signature does not hold for these bytes.
    Unsigned,
    OtherServer,
    /// Older is a release of a lost authority; newer is one the product has not told this host of yet.
    OtherGeneration {
        release: Generation,
        host: Generation,
    },
    Incompatible,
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

/// Is this release for this host: signed, and issued for this server, this generation and this agent. Asked again after
/// a reboot, so a release whose authority moved meanwhile stops half way.
pub fn verify<'m, V: Verifier>(
    manifest: &'m Manifest,
    signature: &'m Signature,
    host: &HostFacts,
    verifier: &V,
) -> Result<Verified<'m>, Refusal> {
    if !verifier.holds(&manifest.canonical_bytes(), signature) {
        return Err(Refusal::Unsigned);
    }
    if manifest.target != host.server {
        return Err(Refusal::OtherServer);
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
    Ok(Verified { manifest, signature })
}
