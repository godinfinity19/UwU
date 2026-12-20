//! A release reaches the host only whole, signed, for this server, this generation, this agent, and in time
//! (`NewVisionRust/MASTER-PLAN.md` §4, `applyRelease`). The signature is checked before anything the manifest says is
//! believed.

mod common;

use common::{host, manifest, release, Keyed, ARTIFACT, NOW};
use uwu_agent::{
    verify, verify_to_resume, Digest, Generation, HostFacts, Manifest, Refusal, ReleaseId, ServerId, Version,
};

const SIGNER: Keyed = Keyed(0x5eed);

fn check(manifest: &Manifest, artifact: &[u8]) -> Result<(), Refusal> {
    let signature = SIGNER.sign(&manifest.canonical_bytes());
    let mut reader = artifact;
    verify(manifest, &signature, &mut reader, &host(), &SIGNER, &common::Fnv).map(|_| ())
}

#[test]
fn accepts_a_whole_signed_release_for_this_server() {
    assert_eq!(check(&manifest(), ARTIFACT), Ok(()));
}

#[test]
fn believes_nothing_a_forged_manifest_says() {
    let good = manifest();
    let forged = Keyed(0xbad).sign(&good.canonical_bytes());
    let mut reader = ARTIFACT;
    let refused = verify(&good, &forged, &mut reader, &host(), &SIGNER, &common::Fnv);
    assert_eq!(refused.map(|_| ()), Err(Refusal::Unsigned));
}

#[test]
fn refuses_a_manifest_changed_after_it_was_signed() {
    let signed = manifest();
    let signature = SIGNER.sign(&signed.canonical_bytes());
    let changed = Manifest {
        expires_at_ms: signed.expires_at_ms + 86_400_000,
        ..signed
    };
    let mut reader = ARTIFACT;
    let refused = verify(&changed, &signature, &mut reader, &host(), &SIGNER, &common::Fnv);
    assert_eq!(refused.map(|_| ()), Err(Refusal::Unsigned));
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
    assert_eq!(check(&elsewhere, ARTIFACT), Err(Refusal::OtherServer));
}

#[test]
fn refuses_a_release_past_its_expiry() {
    let late = Manifest {
        expires_at_ms: NOW,
        ..manifest()
    };
    assert_eq!(check(&late, ARTIFACT), Err(Refusal::Expired));
}

#[test]
fn refuses_a_release_of_another_generation_either_way() {
    for generation in [Generation(2), Generation(4)] {
        let other = Manifest {
            generation,
            ..manifest()
        };
        assert_eq!(
            check(&other, ARTIFACT),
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
    assert_eq!(check(&newer_only, ARTIFACT), Err(Refusal::Incompatible));
    let older_only = Manifest {
        agent: uwu_agent::Compat {
            from: Version(0, 1, 0),
            below: Some(Version(0, 4, 2)),
        },
        ..manifest()
    };
    assert_eq!(check(&older_only, ARTIFACT), Err(Refusal::Incompatible));
}

#[test]
fn refuses_an_artifact_whose_bytes_changed() {
    let mut changed = ARTIFACT.to_vec();
    changed[0] ^= 1;
    assert_eq!(check(&manifest(), &changed), Err(Refusal::DigestMismatch));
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
fn finishes_a_release_begun_before_its_expiry_and_stops_once_the_authority_moved() {
    let begun = manifest();
    let signature = SIGNER.sign(&begun.canonical_bytes());
    let after_expiry = HostFacts {
        now_ms: begun.expires_at_ms + 1,
        ..host()
    };
    let resume = |host: &HostFacts| {
        let mut reader = ARTIFACT;
        verify_to_resume(&begun, &signature, &mut reader, host, &SIGNER, &common::Fnv).map(|_| ())
    };
    assert_eq!(resume(&after_expiry), Ok(()));
    let moved = HostFacts {
        generation: Generation(4),
        ..after_expiry
    };
    assert_eq!(
        resume(&moved),
        Err(Refusal::OtherGeneration {
            release: Generation(3),
            host: Generation(4)
        })
    );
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

#[test]
fn refuses_a_release_signed_to_stay_valid_for_more_than_a_day() {
    let lasting = Manifest {
        expires_at_ms: NOW + 86_400_001,
        ..manifest()
    };
    assert_eq!(check(&lasting, ARTIFACT), Err(Refusal::ValidTooLong));
}
