//! A manifest reaches the agent as the bytes the signer signed. The signature is checked over those bytes before any of
//! them is read, and they are read in the one spelling `canonical_bytes` writes, so a signed manifest means one thing.

mod common;

use common::{manifest, SIGNER};
use uwu_agent::{
    open, Action, Compat, Component, Digest, Generation, Manifest, Refusal, ReleaseId, Sequence, ServerId, Signature,
    Verifier, Version,
};

#[test]
fn opens_the_bytes_the_signer_signed_into_the_manifest_they_spell() {
    let bytes = manifest().canonical_bytes();
    assert_eq!(open(&bytes, &SIGNER.sign(&bytes), &SIGNER), Ok(manifest()));
}

/// The manifest's canonical bytes with one spelling changed: what a signer that wrote it some other way would send.
fn respelled(from: &str, to: &str) -> Vec<u8> {
    let text = String::from_utf8(manifest().canonical_bytes()).unwrap_or_else(|_| panic!("canonical bytes are text"));
    assert!(text.contains(from), "{from:?} is not in the manifest");
    text.replacen(from, to, 1).into_bytes()
}

/// The canonical lines, `at` and the one after it in each other's place.
fn swapped(at: usize) -> Vec<u8> {
    let canonical = manifest().canonical_bytes();
    let mut lines: Vec<&[u8]> = canonical.split_inclusive(|b| *b == b'\n').collect();
    lines.swap(at, at + 1);
    lines.concat()
}

#[test]
fn reads_only_the_one_spelling_the_signer_writes_even_when_it_is_signed() {
    let canonical = manifest().canonical_bytes();
    let first_line_end = canonical
        .iter()
        .position(|b| *b == b'\n')
        .unwrap_or_else(|| panic!("a manifest has lines"));
    let mut cases = vec![
        respelled("generation 3\n", "generation 03\n"),
        respelled("generation 3\n", "generation +3\n"),
        respelled("sequence 7\n", "sequence 07\n"),
        respelled("sequence 7\n", ""),
        respelled("size 73\n", "size 073\n"),
        respelled("size 73\n", ""),
        respelled("agent 0.4.0 0.5.0\n", "agent 0.04.0 0.5.0\n"),
        respelled("agent 0.4.0 0.5.0\n", "agent +0.4.0 0.5.0\n"),
        respelled("uwu-release 1\n", "uwu-release 1\r\n"),
        respelled("release ", "release  "),
        respelled("install engine\n", "Install engine\n"),
        respelled("install engine\n", "install shell\n"),
        respelled("install engine\n", "remove engine\n"),
        respelled("uwu-release 1\n", "uwu-release 2\n"),
        canonical[..canonical.len() - 1].to_vec(),
        [canonical.as_slice(), b"\n"].concat(),
        [canonical.as_slice(), &canonical[..=first_line_end]].concat(),
        swapped(1),
        Vec::new(),
    ];
    let mut not_text = canonical.clone();
    not_text[first_line_end + 3] = 0xff;
    cases.push(not_text);
    for bytes in cases {
        let opened = open(&bytes, &SIGNER.sign(&bytes), &SIGNER);
        assert_eq!(opened, Err(Refusal::Malformed), "{:?}", String::from_utf8_lossy(&bytes));
    }
}

#[test]
fn refuses_bytes_the_signer_did_not_sign_before_reading_any_of_them() {
    let signed = manifest().canonical_bytes();
    let signature = SIGNER.sign(&signed);
    let forged = respelled("generation 3\n", "generation 4\n");
    // Unreadable as well as unsigned: refused as unsigned, so nothing of it reached the reader.
    let garbled = respelled("generation 3\n", "generation 03\n");
    for bytes in [forged, garbled] {
        assert_eq!(open(&bytes, &signature, &SIGNER), Err(Refusal::Unsigned));
    }
}

/// A verifier no test should reach.
struct Untouched;

impl Verifier for Untouched {
    fn holds(&self, _message: &[u8], _signature: &Signature) -> bool {
        panic!("a signature was checked over bytes no signer writes")
    }
}

#[test]
fn refuses_more_bytes_than_any_manifest_holds_before_checking_a_signature_over_them() {
    let long = Manifest {
        actions: vec![Action::Restart(Component::VaultRuntime); 200],
        ..manifest()
    };
    let bytes = long.canonical_bytes();
    assert_eq!(
        open(&bytes, &Signature(vec![0; 64]), &Untouched),
        Err(Refusal::Malformed)
    );
}

/// SplitMix64, as Rust Ops' simulation draws: the same manifests for the same seed on every machine, so a failing seed
/// replays. Copied, not shared: the agent and Rust Ops are separate programs and share no crate.
struct Draw(u64);

impl Draw {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    fn below(&mut self, n: usize) -> usize {
        usize::try_from(self.next() % n as u64).unwrap_or(0)
    }

    fn pick<T: Copy>(&mut self, from: &[T]) -> T {
        from[self.below(from.len())]
    }

    fn text(&mut self, alphabet: &[u8], len: usize) -> String {
        (0..len).map(|_| char::from(self.pick(alphabet))).collect()
    }

    /// Mostly ordinary numbers, and the edges a reader trips on.
    fn number(&mut self) -> u64 {
        let (any, small) = (self.next(), self.next() % 1_000_000);
        self.pick(&[0, 1, 9, 10, u64::MAX, any, small])
    }

    fn version(&mut self) -> Version {
        let mut part = || u32::try_from(self.number() % (u64::from(u32::MAX) + 1)).unwrap_or(0);
        Version(part(), part(), part())
    }

    fn release(&mut self) -> ReleaseId {
        let len = 1 + self.below(64);
        let id = format!("{}{}", self.text(PLAIN, 1), self.text(RELEASE_ALPHABET, len - 1));
        ReleaseId::parse(&id).unwrap_or_else(|_| panic!("{id:?} was drawn from the release alphabet"))
    }

    fn manifest(&mut self) -> Manifest {
        let groups = [8, 4, 4, 4, 12].map(|len| self.text(HEX, len));
        let release = self.release();
        let rollback = self.below(2) == 1;
        let below = self.below(2) == 1;
        let actions = (0..self.below(9)).map(|_| self.pick(&ACTIONS)).collect();
        Manifest {
            release,
            target: ServerId::parse(&groups.join("-")).unwrap_or_else(|_| panic!("a drawn UUID")),
            generation: Generation(self.number()),
            sequence: Sequence(self.number()),
            expires_at_ms: self.number(),
            digest: Digest::from_hex(&self.text(HEX, 64)).unwrap_or_else(|_| panic!("a drawn digest")),
            size: self.number(),
            agent: Compat {
                from: self.version(),
                below: below.then(|| self.version()),
            },
            rollback: rollback.then(|| self.release()),
            actions,
        }
    }

    /// One change a signer that spelled things its own way, or a damaged copy, would make.
    fn respell(&mut self, bytes: &[u8]) -> Vec<u8> {
        let mut changed = bytes.to_vec();
        let at = self.below(changed.len());
        let byte = self.pick(TRIPS);
        match self.below(3) {
            0 => changed[at] = byte,
            1 => changed.insert(at, byte),
            _ => {
                changed.remove(at);
            }
        }
        changed
    }
}

const PLAIN: &[u8] = b"abcdefghijklmnopqrstuvwxyz0123456789";
const RELEASE_ALPHABET: &[u8] = b"abcdefghijklmnopqrstuvwxyz0123456789.-";
const HEX: &[u8] = b"0123456789abcdef";
const ACTIONS: [Action; 6] = [
    Action::Install(Component::Engine),
    Action::Install(Component::Media),
    Action::Install(Component::VaultRuntime),
    Action::Restart(Component::Engine),
    Action::Restart(Component::Media),
    Action::Restart(Component::VaultRuntime),
];
/// The bytes a respelling is made of: the format's own, and a few it never holds.
const TRIPS: &[u8] = b"0123456789+-. \n\rabcdefxyzI\xff\x00";

#[test]
fn opens_any_manifest_it_writes_into_the_same_manifest() {
    let mut draw = Draw(0x0bed);
    for _ in 0..2_000 {
        let drawn = draw.manifest();
        let bytes = drawn.canonical_bytes();
        assert_eq!(open(&bytes, &SIGNER.sign(&bytes), &SIGNER), Ok(drawn));
    }
}

#[test]
fn opens_no_respelling_of_a_manifest_unless_it_is_another_manifest_in_its_one_spelling() {
    let mut draw = Draw(0x5ee1);
    for _ in 0..2_000 {
        let bytes = draw.manifest().canonical_bytes();
        for _ in 0..10 {
            let respelled = draw.respell(&bytes);
            if let Ok(read) = open(&respelled, &SIGNER.sign(&respelled), &SIGNER) {
                assert_eq!(
                    read.canonical_bytes(),
                    respelled,
                    "{:?}",
                    String::from_utf8_lossy(&respelled)
                );
            }
        }
    }
}
