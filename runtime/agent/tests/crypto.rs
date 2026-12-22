//! The real crypto adapters (ADR-186), held to vectors from their standards, each checked against OpenSSL through
//! Python's `cryptography` 50.0.1 before it was written here: RFC 8032 §7.1 tests 1 to 3 for Ed25519, and the FIPS
//! 180-2 examples for SHA-256. A host holds only the signer's public key.

mod common;

use std::io::{self, Read};

use common::machine::{Disk, Machine};
use common::{host, manifest, ARTIFACT};
use ed25519_dalek::{Signer, SigningKey};
use uwu_agent::{
    verify, Component, Digest, Ed25519Verifier, Halt, Hasher, KeyRejected, Manifest, Refusal, Sha256Hasher, Signature,
    Verdict, Verifier,
};

/// RFC 8032 §7.1: (secret key, public key, message, signature), hex.
const RFC_8032: [(&str, &str, &str, &str); 3] = [
    (
        "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
        "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
        "",
        "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
    ),
    (
        "4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb",
        "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c",
        "72",
        "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00",
    ),
    (
        "c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7",
        "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025",
        "af82",
        "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a",
    ),
];

/// The group order L of Ed25519, little-endian (RFC 8032 §5.1).
const ORDER_L: [u8; 32] = [
    0xed, 0xd3, 0xf5, 0x5c, 0x1a, 0x63, 0x12, 0x58, 0xd6, 0x9c, 0xf7, 0xa2, 0xde, 0xf9, 0xde, 0x14, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0x10,
];

fn bytes(hex: &str) -> Vec<u8> {
    (0..hex.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(&hex[at..at + 2], 16).unwrap_or_else(|_| panic!("{hex} is not hex")))
        .collect()
}

fn key(hex: &str) -> [u8; 32] {
    bytes(hex).try_into().unwrap_or_else(|_| panic!("a key is 32 bytes"))
}

fn verifier(public_hex: &str) -> Ed25519Verifier {
    Ed25519Verifier::from_public_key(&key(public_hex)).unwrap_or_else(|_| panic!("the RFC's keys are valid"))
}

fn sha256(reader: &mut dyn Read) -> Option<Digest> {
    Sha256Hasher.digest(reader).ok()
}

fn hex(digest: &str) -> Option<Digest> {
    Digest::from_hex(digest).ok()
}

#[test]
fn holds_for_every_signature_in_rfc_8032() {
    for (_, public, message, signature) in RFC_8032 {
        assert!(
            verifier(public).holds(&bytes(message), &Signature(bytes(signature))),
            "{signature}"
        );
    }
}

#[test]
fn refuses_another_message_another_key_or_a_signature_of_another_length() {
    let (_, public, message, signature) = RFC_8032[1];
    let (_, other_public, ..) = RFC_8032[2];
    let signature = bytes(signature);
    assert!(!verifier(public).holds(b"s", &Signature(signature.clone())));
    assert!(!verifier(other_public).holds(&bytes(message), &Signature(signature.clone())));
    assert!(!verifier(public).holds(&bytes(message), &Signature(signature[..63].to_vec())));
    assert!(!verifier(public).holds(&bytes(message), &Signature([signature.clone(), vec![0]].concat())));
    assert!(!verifier(public).holds(&bytes(message), &Signature(Vec::new())));
}

#[test]
fn refuses_the_same_signature_with_its_scalar_raised_by_the_group_order() {
    let (_, public, message, signature) = RFC_8032[0];
    let mut malleable = bytes(signature);
    let mut carry = 0u16;
    for (at, order_byte) in ORDER_L.iter().enumerate() {
        let sum = u16::from(malleable[32 + at]) + u16::from(*order_byte) + carry;
        malleable[32 + at] = (sum & 0xff) as u8;
        carry = sum >> 8;
    }
    assert_eq!(carry, 0, "S + L still fits in 32 bytes");
    assert!(!verifier(public).holds(&bytes(message), &Signature(malleable)));
}

/// R is the identity point and S = k·a mod L, made in Python from test 1's secret key: a cofactorless check passes it
/// (OpenSSL 3.0.13 accepted it on 2026-12-20), strict verification refuses a small-order R.
const SMALL_ORDER_R: &str = "0100000000000000000000000000000000000000000000000000000000000000756cf9b1d6f0d7a979b9d2af3dc2bc1294ec7cb6daa20eaff534c024fc57920f";

#[test]
fn refuses_a_signature_whose_r_is_a_small_order_point() {
    let (_, public, message, _) = RFC_8032[0];
    assert!(!verifier(public).holds(&bytes(message), &Signature(bytes(SMALL_ORDER_R))));
}

#[test]
fn rejects_a_public_key_that_is_not_a_point_or_is_weak() {
    let mut identity = [0u8; 32];
    identity[0] = 1;
    assert_eq!(
        Ed25519Verifier::from_public_key(&identity).map(|_| ()),
        Err(KeyRejected)
    );
    let mut not_a_point = [0u8; 32];
    not_a_point[0] = 2;
    assert_eq!(
        Ed25519Verifier::from_public_key(&not_a_point).map(|_| ()),
        Err(KeyRejected)
    );
}

#[test]
fn digests_the_fips_180_2_examples() {
    let examples: [(&[u8], &str); 3] = [
        (
            b"abc",
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        ),
        (b"", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"),
        (
            b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
        ),
    ];
    for (message, digest) in examples {
        let mut reader = message;
        assert_eq!(sha256(&mut reader), hex(digest));
    }
}

#[test]
fn digests_a_million_bytes_as_they_stream() {
    let mut reader = io::repeat(b'a').take(1_000_000);
    let million = hex("cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
    assert_eq!(sha256(&mut reader), million);
}

/// Interrupted once, then the bytes of "abc", then the end.
struct Interrupted {
    interrupted: bool,
    rest: &'static [u8],
}

impl Read for Interrupted {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        if !self.interrupted {
            self.interrupted = true;
            return Err(io::Error::from(io::ErrorKind::Interrupted));
        }
        self.rest.read(buffer)
    }
}

/// A read that fails for good.
struct Broken;

impl Read for Broken {
    fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
        Err(io::Error::from(io::ErrorKind::ConnectionReset))
    }
}

#[test]
fn reads_again_after_an_interrupted_read_and_fails_on_a_broken_one() {
    let mut interrupted = Interrupted {
        interrupted: false,
        rest: b"abc",
    };
    let abc = hex("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    assert_eq!(sha256(&mut interrupted), abc);
    assert!(Sha256Hasher.digest(&mut Broken).is_err());
}

/// A release signed with the signer's key is applied from the bytes it names; one byte of it changed is not signed, and
/// one byte of its artifact changed never reaches the host.
#[test]
fn applies_a_release_signed_with_the_signers_key_and_nothing_changed_after() {
    let (secret, public, ..) = RFC_8032[0];
    let signer = SigningKey::from_bytes(&key(secret));
    let digest = sha256(&mut { ARTIFACT }).unwrap_or_else(|| panic!("a slice always reads"));
    let release = Manifest {
        digest,
        rollback: None,
        ..manifest()
    };
    let signature = Signature(signer.sign(&release.canonical_bytes()).to_bytes().to_vec());
    let signed = verify(&release, &signature, &host(), &verifier(public)).unwrap_or_else(|r| panic!("{r:?}"));

    let (disk, mut machine) = (Disk::new(), Machine::new());
    let mut apply = |artifact: &[u8]| {
        disk.open()
            .apply(&signed, &mut { artifact }, &Sha256Hasher, &mut machine)
    };
    let mut changed = ARTIFACT.to_vec();
    changed[9] ^= 1;
    assert!(matches!(apply(&changed), Err(Halt::NotTheArtifact)));
    assert!(matches!(apply(ARTIFACT), Ok(Verdict::Applied)));
    assert_eq!(machine.runs(Component::Engine), Some(ARTIFACT));

    let later = Manifest {
        expires_at_ms: release.expires_at_ms - 1,
        ..release.clone()
    };
    let refused = verify(&later, &signature, &host(), &verifier(public)).map(|_| ());
    assert_eq!(refused, Err(Refusal::Unsigned));
}
