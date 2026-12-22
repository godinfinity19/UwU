//! A release is for this host only when it is signed, and issued for this server, this generation and this agent
//! (`NewVisionRust/MASTER-PLAN.md` §4, `applyRelease`). The signature is checked before anything the manifest says is
//! believed.

mod common;

use common::{host, manifest, release, Keyed, SIGNER};
use uwu_agent::{verify, Digest, Generation, Manifest, Refusal, ReleaseId, ServerId, Signature, Version};

fn check(manifest: &Manifest) -> Result<(), Refusal> {
    check_signed(manifest, &SIGNER.sign(&manifest.canonical_bytes()))
}

fn check_signed(manifest: &Manifest, signature: &Signature) -> Result<(), Refusal> {
    verify(manifest, signature, &host(), &SIGNER).map(|_| ())
}

#[test]
fn accepts_a_signed_release_for_this_server() {
    assert_eq!(check(&manifest()), Ok(()));
}

#[test]
fn believes_nothing_a_forged_manifest_says() {
    let good = manifest();
    let forged = Keyed(0xbad).sign(&good.canonical_bytes());
    assert_eq!(check_signed(&good, &forged), Err(Refusal::Unsigned));
}

#[test]
fn refuses_a_manifest_changed_after_it_was_signed() {
    let signed = manifest();
    let signature = SIGNER.sign(&signed.canonical_bytes());
    let changed = Manifest {
        expires_at_ms: signed.expires_at_ms + 86_400_000,
        ..signed
    };
    assert_eq!(check_signed(&changed, &signature), Err(Refusal::Unsigned));
}

#[test]
fn refuses_a_release_for_another_server() {
    let other = ServerId::parse("00000000-0000-4000-8000-000000000001");
    let Ok(other) = other else {
        panic!("a server id: {other:?}");
    };
    let elsewhere = Manifest {
        target: other,
        ..manifest()
    };
    assert_eq!(check(&elsewhere), Err(Refusal::OtherServer));
}

#[test]
fn refuses_a_release_of_another_generation_either_way() {
    for generation in [Generation(2), Generation(4)] {
        let other = Manifest {
            generation,
            ..manifest()
        };
        assert_eq!(
            check(&other),
            Err(Refusal::OtherGeneration {
                release: generation,
                host: Generation(3)
            })
        );
    }
}

#[test]
fn refuses_a_release_this_agent_cannot_run() {
    let newer_only = Manifest {
        agent: uwu_agent::Compat {
            from: Version(0, 5, 0),
            below: None,
        },
        ..manifest()
    };
    assert_eq!(check(&newer_only), Err(Refusal::Incompatible));
    let older_only = Manifest {
        agent: uwu_agent::Compat {
            from: Version(0, 1, 0),
            below: Some(Version(0, 4, 2)),
        },
        ..manifest()
    };
    assert_eq!(check(&older_only), Err(Refusal::Incompatible));
}

#[test]
fn takes_a_release_id_only_in_its_own_alphabet() {
    assert!(ReleaseId::parse("2026.12.20-1").is_ok());
    for bad in ["", "Release 1", "a\nb", "../etc", "2026/12", &"9".repeat(65)] {
        assert!(ReleaseId::parse(bad).is_err(), "{bad:?}");
    }
    assert!(ServerId::parse("not a server").is_err());
    assert_eq!(release("2026.12.20-1").as_str(), "2026.12.20-1");
}

#[test]
fn signs_the_same_bytes_for_the_same_manifest_and_new_ones_for_any_change() {
    let one = manifest();
    assert_eq!(one.canonical_bytes(), manifest().canonical_bytes());
    let fewer = Manifest {
        actions: one.actions[..2].to_vec(),
        ..manifest()
    };
    let no_rollback = Manifest {
        rollback: None,
        ..manifest()
    };
    assert_ne!(one.canonical_bytes(), fewer.canonical_bytes());
    assert_ne!(one.canonical_bytes(), no_rollback.canonical_bytes());
}

#[test]
fn takes_a_digest_only_as_sha_256_lowercase_hex() {
    assert!(Digest::from_hex(&"a".repeat(64)).is_ok());
    let short = "0123456789abcdef";
    for bad in [
        "",
        "00ff",
        short,
        &"A".repeat(64),
        &format!("{short}\nrelease x"),
        &"a".repeat(65),
    ] {
        assert!(Digest::from_hex(bad).is_err(), "{bad:?}");
    }
}
