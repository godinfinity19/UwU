//! How Rust Ops issues a release (W-221): its number is given before it is signed, what is signed is what the server's
//! own agent opens and takes, and a release that did not get through leaves a number nobody uses again. Each release
//! here is read back with the agent's own code, so a manifest its host would refuse is never issued.

#![cfg(feature = "command")]

mod persons;
mod retire;

use uwu_agent::{
    open, verify, Action, Component, Ed25519Verifier, HostFacts, Manifest, ReleaseId, Sequence, ServerId, Sha256Hasher,
    Signature, Version,
};
use uwu_ops::{
    issue, AllocationId, At, Event, Generation, JournalFault, ManualClock, MemoryJournal, NotIssued, Offered,
    OnController, Order, ReleaseEnded, ReleaseKept, ReleaseKey, ReleaseReserved, Releases, SignedRelease, Signer,
    Unanswered, Unsigned,
};

const NOW: At<OnController> = At::from_ms(1_766_300_000_000);
const SERVER: &str = "6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13";
const STACK: &str = "uwu-stack 1\n\
    engine n8n docker.io/n8nio/n8n@sha256:4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a\n\
    media media ghcr.io/uwu/media@sha256:5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b5b\n";

/// A journal that remembers each release it was handed, and may lose the answer to the next keep or see its server's
/// generation move right after a number was given; and the word its operator issues the next one with.
struct Books {
    journal: MemoryJournal,
    server: AllocationId,
    offered: Offered,
    handed: Vec<SignedRelease>,
    loses: bool,
    moves: bool,
}

impl Books {
    fn new() -> Books {
        let server = AllocationId(SERVER.into());
        let mut journal = MemoryJournal::new(ManualClock::starting_at(1_000_000));
        journal.adopt(&server);
        Books {
            journal,
            server,
            offered: Offered::OnceQuiet,
            handed: Vec::new(),
            loses: false,
            moves: false,
        }
    }

    fn issue(&mut self, signer: &mut impl Signer) -> Result<u64, NotIssued> {
        self.issue_for(SERVER, Generation(1), STACK, signer)
    }

    fn issue_for(
        &mut self,
        server: &str,
        generation: Generation,
        stack: &str,
        signer: &mut impl Signer,
    ) -> Result<u64, NotIssued> {
        let order = Order {
            allocation: &AllocationId(server.into()),
            generation,
            stack: stack.as_bytes(),
            offered: self.offered,
        };
        issue(&order, NOW, self, signer)
    }
}

impl Releases for Books {
    fn reserve_release(&mut self, server: &AllocationId, seen: Generation) -> Result<ReleaseReserved, JournalFault> {
        let answer = self.journal.reserve_release(server, seen);
        if self.moves {
            retire::retire(&mut self.journal, &self.server);
        }
        answer
    }

    fn keep_release(
        &mut self,
        server: &AllocationId,
        seen: Generation,
        sequence: u64,
        release: &SignedRelease,
        offered: Offered,
    ) -> Result<ReleaseKept, JournalFault> {
        if std::mem::take(&mut self.loses) {
            return Err(JournalFault::Unavailable(Unanswered::Lost));
        }
        self.handed.push(release.clone());
        self.journal.keep_release(server, seen, sequence, release, offered)
    }
}

/// A signer that does not answer.
struct Gone;

impl Signer for Gone {
    fn sign(&mut self, _: &[u8]) -> Result<[u8; 64], Unsigned> {
        Err(Unsigned)
    }
}

/// A signer that must not be asked.
struct Unasked;

impl Signer for Unasked {
    fn sign(&mut self, _: &[u8]) -> Result<[u8; 64], Unsigned> {
        panic!("nothing was to be signed")
    }
}

const SEED: [u8; 32] = [7; 32];

fn key() -> ReleaseKey {
    ReleaseKey::from_seed(SEED)
}

/// The check a host was prepared with: the key's public half, as `uwu-ops public-key` prints it.
fn check(public: &str) -> Ed25519Verifier {
    let digits = |letter: u8| {
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
            .iter()
            .position(|known| *known == letter)
            .unwrap_or_else(|| panic!("{public}"))
    };
    let mut bytes = Vec::new();
    for chunk in public.as_bytes().chunks(4) {
        let group = chunk.iter().fold(0, |group, letter| group << 6 | digits(*letter));
        let bits = chunk.len() * 6;
        for byte in 1..=bits / 8 {
            bytes.push(u8::try_from(group >> (bits - 8 * byte) & 0xff).unwrap_or_default());
        }
    }
    let bytes = <[u8; 32]>::try_from(bytes).unwrap_or_else(|_| panic!("{public}"));
    Ed25519Verifier::from_public_key(&bytes).unwrap_or_else(|e| panic!("{e:?}"))
}

/// The release as the server's own agent opens it and takes it for its host.
fn taken(release: &SignedRelease, generation: u64) -> Manifest {
    let check = check(&key().public_base64url());
    let signature = Signature(release.signature.to_vec());
    let manifest =
        open(release.manifest.as_bytes(), &signature, &check).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let host = HostFacts {
        server: ServerId::parse(SERVER).unwrap_or_else(|e| panic!("{e:?}")),
        generation: uwu_agent::Generation(generation),
        agent: Version(0, 1, 0),
    };
    verify(&manifest, &signature, &host, &check).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    manifest
}

#[test]
fn issues_a_release_its_own_host_opens_and_takes() {
    let mut books = Books::new();
    assert_eq!(books.issue(&mut key()), Ok(1));
    let [release] = &books.handed[..] else {
        panic!("{:?}", books.handed);
    };
    let manifest = taken(release, 1);
    assert_eq!(manifest.sequence, Sequence(1));
    assert_eq!(release.artifact, STACK);
    assert_eq!(manifest.size, STACK.len() as u64);
    let digest = uwu_agent::Hasher::digest(&Sha256Hasher, &mut STACK.as_bytes()).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(manifest.digest, digest);
    // the most a host begins is a day ahead of its own clock, which may be behind this one
    let valid = manifest.expires_at_ms - NOW.ms();
    assert!((3_600_000 * 12..3_600_000 * 24).contains(&valid), "{valid}");
}

#[test]
fn installs_and_restarts_every_component_so_that_one_the_stack_does_not_name_leaves_the_host() {
    let mut books = Books::new();
    assert_eq!(books.issue(&mut key()), Ok(1));
    assert_eq!(
        taken(&books.handed[0], 1).actions,
        [
            Action::Install(Component::Engine),
            Action::Install(Component::Media),
            Action::Install(Component::VaultRuntime),
            Action::Restart(Component::Engine),
            Action::Restart(Component::Media),
            Action::Restart(Component::VaultRuntime),
        ]
    );
}

#[test]
fn goes_back_to_the_last_release_its_host_said_is_healthy() {
    let mut books = Books::new();
    assert_eq!(books.issue(&mut key()), Ok(1));
    let server = books.server.clone();
    assert!(books.journal.release_ends(&server, 1, ReleaseEnded::Healthy));
    assert_eq!(books.issue(&mut key()), Ok(2));
    assert!(books.journal.release_ends(&server, 2, ReleaseEnded::RolledBack));
    assert_eq!(books.issue(&mut key()), Ok(3));
    let named: Vec<(ReleaseId, Option<ReleaseId>)> = books
        .handed
        .iter()
        .map(|release| taken(release, 1))
        .map(|manifest| (manifest.release, manifest.rollback))
        .collect();
    let healthy = Some(named[0].0.clone());
    assert_eq!(named[0].1, None);
    assert_eq!((&named[1].1, &named[2].1), (&healthy, &healthy));
}

/// What a host is handed says nothing of it: the product, which knows the customer's work, reads it in the journal.
#[test]
fn runs_over_its_customers_work_only_when_its_operator_said_so_of_this_very_release() {
    let mut books = Books::new();
    let said = [Offered::OnceQuiet, Offered::OverWork, Offered::OnceQuiet];
    for (offered, release) in said.into_iter().zip(1..) {
        books.offered = offered;
        assert_eq!(books.issue(&mut key()), Ok(release));
    }
    let kept = [1, 2, 3].map(|release| books.journal.offers(&books.server, release));
    assert_eq!(kept, said.map(Some));
}

#[test]
fn burns_the_number_of_a_release_that_was_not_signed_or_not_kept_and_signs_under_another() {
    let mut books = Books::new();
    assert_eq!(books.issue(&mut Gone), Err(NotIssued::Unsigned));
    assert_eq!(books.handed, []);
    books.loses = true;
    let lost = NotIssued::Journal(JournalFault::Unavailable(Unanswered::Lost));
    assert_eq!(books.issue(&mut key()), Err(lost));
    assert_eq!(books.issue(&mut key()), Ok(3));
    assert_eq!(taken(&books.handed[0], 1).sequence, Sequence(3));
}

#[test]
fn takes_no_number_for_an_order_no_host_would_take() {
    let mut books = Books::new();
    let first = Generation(1);
    let wrong_stack = Err(NotIssued::NotAStack);
    for stack in [
        "",
        "uwu-stack 2\n",
        "uwu-stack 1\nengine n8n docker.io/n8nio/n8n:latest\n",
    ] {
        assert_eq!(
            books.issue_for(SERVER, first, stack, &mut Unasked),
            wrong_stack,
            "{stack}"
        );
    }
    // a stack its host reads and runs nothing of: signed, it would cost the host a release and a way back
    for stack in [
        STACK.replace("engine n8n", "engine app"),
        STACK.replace("media media", "vault-runtime vault"),
    ] {
        assert_eq!(
            books.issue_for(SERVER, first, &stack, &mut Unasked),
            Err(NotIssued::NotRunnable),
            "{stack}"
        );
    }
    assert_eq!(
        books.issue_for("server-1", first, STACK, &mut Unasked),
        Err(NotIssued::NotAServer)
    );
    assert_eq!(books.issue(&mut key()), Ok(1));
}

#[test]
fn signs_nothing_for_a_server_the_journal_takes_no_release_for() {
    let mut books = Books::new();
    let stranger = "00000000-0000-4000-8000-00000000dead";
    let answer = |answer| Err(NotIssued::NotTaken(answer));
    assert_eq!(
        books.issue_for(stranger, Generation(1), STACK, &mut Unasked),
        answer(ReleaseReserved::Unadopted)
    );
    assert_eq!(
        books.issue_for(SERVER, Generation(2), STACK, &mut Unasked),
        answer(ReleaseReserved::Stale)
    );
    let server = books.server.clone();
    books.journal.person_moves(&server, 0, Event::RequestHandover);
    assert_eq!(books.issue(&mut Unasked), answer(ReleaseReserved::Held));
}

#[test]
fn keeps_nothing_signed_for_a_generation_that_ended_meanwhile() {
    let mut books = Books::new();
    books.moves = true;
    assert_eq!(books.issue(&mut key()), Err(NotIssued::NotKept(ReleaseKept::Stale)));
}

#[test]
fn shows_nothing_of_its_key_but_the_public_half() {
    let shown = format!("{:?}", key());
    assert!(shown.contains(&key().public_base64url()), "{shown}");
    assert!(!shown.contains("7, 7") && !shown.contains("0707"), "{shown}");
}
