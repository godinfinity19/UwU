//! A release as its signer issues it, with the real crypto: a stack document, the manifest that names its digest, and
//! an Ed25519 signature over that manifest. The key is a test's own.

use ed25519_dalek::{Signer, SigningKey};
use uwu_agent::{
    Action, Compat, Component, Generation, Hasher, Manifest, ReleaseId, Sequence, Sha256Hasher, Signature, Version,
};

use super::{release, server, NOW};

/// What a release carries, and the bytes and the signature it travels as.
pub struct Issued {
    pub manifest: Vec<u8>,
    pub signature: Signature,
    pub artifact: Vec<u8>,
}

fn signer() -> SigningKey {
    SigningKey::from_bytes(&[9; 32])
}

/// The signer's public half, as a host's first boot brings it.
pub fn signer_hex() -> String {
    signer()
        .verifying_key()
        .to_bytes()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// What a server is prepared with, beside its signer's key when it is given one.
pub fn enrollment(signer: Option<&str>) -> String {
    let signer = signer.map_or_else(String::new, |key| format!(r#","signer":"{key}""#));
    let (server, token) = (server(), "a1".repeat(32));
    format!(
        r#"{{"v":1,"server":"{}","token":"{token}","door":"https://dashboard.example.test"{signer}}}"#,
        server.as_str()
    )
}

/// The one container each component runs. The vault's is made up: nothing runs it yet.
fn part(component: Component) -> &'static str {
    match component {
        Component::Engine => "n8n",
        Component::Media => "media",
        Component::VaultRuntime => "vault",
    }
}

/// The images of a stack whose every digest is `version` repeated.
pub fn stack(version: char, components: &[Component]) -> Vec<u8> {
    let images: Vec<(Component, char)> = components.iter().map(|component| (*component, version)).collect();
    stack_of(&images)
}

/// The same of a stack whose components are each of a version of their own.
pub fn stack_of(images: &[(Component, char)]) -> Vec<u8> {
    let mut text = "uwu-stack 1\n".to_owned();
    for (component, version) in images {
        let (name, part) = (component.name(), part(*component));
        let digest = version.to_string().repeat(64);
        text.push_str(&format!(
            "{name} {part} registry.example.test/uwu/{part}@sha256:{digest}\n"
        ));
    }
    text.into_bytes()
}

/// Release number `sequence` for this server under generation 3, installing and restarting the engine and the media
/// service from `artifact`.
pub fn manifest(sequence: u64, rollback: Option<ReleaseId>, artifact: &[u8]) -> Manifest {
    let mut reader = artifact;
    Manifest {
        release: release(&format!("2026.12.24-{sequence}")),
        target: server(),
        generation: Generation(3),
        sequence: Sequence(sequence),
        expires_at_ms: NOW + 3_600_000,
        digest: Sha256Hasher
            .digest(&mut reader)
            .unwrap_or_else(|e| panic!("a slice always reads: {e}")),
        size: artifact.len() as u64,
        agent: Compat {
            from: Version(0, 1, 0),
            below: None,
        },
        rollback,
        actions: vec![
            Action::Install(Component::Engine),
            Action::Install(Component::Media),
            Action::Restart(Component::Engine),
            Action::Restart(Component::Media),
        ],
    }
}

pub fn issue(manifest: &Manifest, artifact: &[u8]) -> Issued {
    sign(manifest.canonical_bytes(), artifact)
}

/// Signed whatever they say, as a signer that was fooled would.
pub fn sign(manifest: Vec<u8>, artifact: &[u8]) -> Issued {
    Issued {
        signature: Signature(signer().sign(&manifest).to_bytes().to_vec()),
        manifest,
        artifact: artifact.to_vec(),
    }
}
