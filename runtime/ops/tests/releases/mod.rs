//! What each managed server is to run, at its port (`Releases`), the same as `app/src/test/sql/ops-releases.test.ts`
//! holds for the doors of migrations 0053 and 0054. Each rule is one function over a `ReleasesBench`, and
//! `releases_contract!` runs every one on an adapter: `tests/journal.rs` on the memory journal,
//! `tests/postgres_journal.rs` on Postgres.

use uwu_ops::{
    AllocationId, AuthorityMoved, Event, Generation, HostSeen, ReleaseEnded, ReleaseKept, ReleaseReserved, Releases,
    SignedRelease, Stage,
};

use crate::authorities::{moved, rebuild_begun, rebuilding, walked_from, AuthoritiesBench};
use crate::persons::Persons;
use crate::retire::retire;

/// A journal that keeps releases, and the product's door that takes a host's word on one.
pub trait ReleasesBench: AuthoritiesBench {
    /// The host that is in says how the release kept under `sequence` ended.
    fn release_ends(&mut self, allocation: &AllocationId, sequence: u64, ended: ReleaseEnded);
}

/// Every rule as a `#[test]` of its own.
macro_rules! releases_contract {
    ($bench:expr) => {
        releases_contract!(@each $bench;
            gives_a_number_once_whatever_became_of_the_one_before,
            names_the_last_healthy_release_to_go_back_to,
            keeps_what_was_signed_once_under_its_number,
            keeps_nothing_under_a_number_it_did_not_give_for_the_generation,
            takes_no_release_for_a_server_on_its_way_to_its_customer,
            restores_a_server_only_once_its_newest_release_is_healthy,
            restores_a_server_whatever_its_earlier_generations_were_given,
        );
    };
    (@each $bench:expr; $($rule:ident),+ $(,)?) => {
        $(
            #[test]
            fn $rule() {
                releases::$rule($bench);
            }
        )+
    };
}

/// The artifact every release here carries, and its SHA-256, which the manifest names.
const ARTIFACT: &str = "uwu-stack 1\nengine app registry.example.test/uwu/app@sha256:4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a4a\n";
const ARTIFACT_DIGEST: &str = "afc317abb6d3e325f12467a5ddee22e42afc938777a5068c99a5cd9df4ee9285";

/// A release as its signer spells it for this server, this generation and this number. `mark` tells two apart.
fn signed(allocation: &AllocationId, generation: Generation, sequence: u64, mark: u8) -> SignedRelease {
    SignedRelease {
        manifest: format!(
            "uwu-release 1\nrelease r{sequence}\ntarget {}\ngeneration {}\nsequence {sequence}\nexpires 1766303600000\n\
             digest {ARTIFACT_DIGEST}\nsize {}\nagent 0.1.0 -\nrollback -\ninstall engine\nrestart engine\n",
            allocation.0,
            generation.0,
            ARTIFACT.len()
        ),
        signature: [mark; 64],
        artifact: ARTIFACT.to_owned(),
    }
}

fn reserved<B: ReleasesBench>(bench: &mut B, allocation: &AllocationId, seen: Generation) -> ReleaseReserved {
    bench
        .store()
        .reserve_release(allocation, seen)
        .unwrap_or_else(|fault| panic!("reserve: {fault:?}"))
}

fn kept<B: ReleasesBench>(
    bench: &mut B,
    allocation: &AllocationId,
    seen: Generation,
    sequence: u64,
    release: &SignedRelease,
) -> ReleaseKept {
    bench
        .store()
        .keep_release(allocation, seen, sequence, release)
        .unwrap_or_else(|fault| panic!("keep: {fault:?}"))
}

const fn number(sequence: u64, healthy: Option<u64>) -> ReleaseReserved {
    ReleaseReserved::Reserved { sequence, healthy }
}

/// The next release of a server, under its number and kept. Answers the number.
pub fn issued<B: ReleasesBench>(bench: &mut B, allocation: &AllocationId, seen: Generation) -> u64 {
    let ReleaseReserved::Reserved { sequence, .. } = reserved(bench, allocation, seen) else {
        panic!("no number for {allocation:?}");
    };
    let release = signed(allocation, seen, sequence, 1);
    assert_eq!(kept(bench, allocation, seen, sequence, &release), ReleaseKept::Kept);
    sequence
}

pub fn gives_a_number_once_whatever_became_of_the_one_before<B: ReleasesBench>(mut bench: B) {
    let (one, other) = (bench.adopt(), bench.adopt());
    let first = Generation(1);
    assert_eq!(reserved(&mut bench, &one, first), number(1, None));
    assert_eq!(reserved(&mut bench, &one, first), number(2, None));
    let next = retire(bench.store(), &one).generation;
    assert_eq!(reserved(&mut bench, &one, first), ReleaseReserved::Stale);
    assert_eq!(reserved(&mut bench, &one, next), number(3, None));
    assert_eq!(reserved(&mut bench, &other, first), number(1, None));
    let stranger = bench.stranger();
    assert_eq!(reserved(&mut bench, &stranger, first), ReleaseReserved::Unadopted);
}

pub fn names_the_last_healthy_release_to_go_back_to<B: ReleasesBench>(mut bench: B) {
    let server = bench.adopt();
    let first = Generation(1);
    let healthy = issued(&mut bench, &server, first);
    bench.release_ends(&server, healthy, ReleaseEnded::Healthy);
    for ended in [ReleaseEnded::RolledBack, ReleaseEnded::Stuck, ReleaseEnded::Refused] {
        let failed = issued(&mut bench, &server, first);
        bench.release_ends(&server, failed, ended);
    }
    issued(&mut bench, &server, first);
    assert_eq!(reserved(&mut bench, &server, first), number(6, Some(healthy)));
    let next = retire(bench.store(), &server).generation;
    assert_eq!(reserved(&mut bench, &server, next), number(7, None));
}

pub fn keeps_what_was_signed_once_under_its_number<B: ReleasesBench>(mut bench: B) {
    let server = bench.adopt();
    let first = Generation(1);
    assert_eq!(reserved(&mut bench, &server, first), number(1, None));
    let (release, other) = (signed(&server, first, 1, 1), signed(&server, first, 1, 2));
    assert_eq!(kept(&mut bench, &server, first, 1, &release), ReleaseKept::Kept);
    assert_eq!(kept(&mut bench, &server, first, 1, &release), ReleaseKept::Kept);
    assert_eq!(kept(&mut bench, &server, first, 1, &other), ReleaseKept::Taken);
}

pub fn keeps_nothing_under_a_number_it_did_not_give_for_the_generation<B: ReleasesBench>(mut bench: B) {
    let server = bench.adopt();
    let first = Generation(1);
    let release = |generation| signed(&server, generation, 1, 1);
    assert_eq!(
        kept(&mut bench, &server, first, 1, &release(first)),
        ReleaseKept::Unreserved
    );
    assert_eq!(reserved(&mut bench, &server, first), number(1, None));
    let next = retire(bench.store(), &server).generation;
    assert_eq!(kept(&mut bench, &server, first, 1, &release(first)), ReleaseKept::Stale);
    assert_eq!(
        kept(&mut bench, &server, next, 1, &release(next)),
        ReleaseKept::Unreserved
    );
    let stranger = bench.stranger();
    assert_eq!(
        kept(&mut bench, &stranger, first, 1, &release(first)),
        ReleaseKept::Unadopted
    );
}

pub fn takes_no_release_for_a_server_on_its_way_to_its_customer<B: ReleasesBench>(mut bench: B) {
    let server = bench.adopt();
    let first = Generation(1);
    assert_eq!(reserved(&mut bench, &server, first), number(1, None));
    bench.store().person_moves(&server, 0, Event::RequestHandover);
    assert_eq!(reserved(&mut bench, &server, first), ReleaseReserved::Held);
    let release = signed(&server, first, 1, 1);
    assert_eq!(kept(&mut bench, &server, first, 1, &release), ReleaseKept::Held);
}

/// The rest of what a return waits for is held in `authorities`: with no release issued it stands on the host's
/// enrollment alone.
pub fn restores_a_server_only_once_its_newest_release_is_healthy<B: ReleasesBench>(mut bench: B) {
    let (server, begun) = rebuilding(&mut bench);
    let verifying = walked_from(&mut bench, &server, begun, &[Event::ReinstallVerified]);
    assert_eq!(bench.host_asks(&server), HostSeen::LetIn);
    let restored = |bench: &mut B| moved(bench, &server, verifying.revision, Event::Restored);
    for ended in [ReleaseEnded::RolledBack, ReleaseEnded::Stuck, ReleaseEnded::Refused] {
        let failed = issued(&mut bench, &server, verifying.generation);
        assert_eq!(restored(&mut bench), AuthorityMoved::Unapplied);
        bench.release_ends(&server, failed, ended);
        assert_eq!(restored(&mut bench), AuthorityMoved::Unapplied);
    }
    let newest = issued(&mut bench, &server, verifying.generation);
    assert_eq!(restored(&mut bench), AuthorityMoved::Unapplied);
    bench.release_ends(&server, newest, ReleaseEnded::Healthy);
    // a number nothing was signed under is no release
    let burned = reserved(&mut bench, &server, verifying.generation);
    assert_eq!(burned, number(newest + 1, Some(newest)));
    let AuthorityMoved::Moved(ready) = restored(&mut bench) else {
        panic!("{server:?} runs what it was given");
    };
    assert_eq!(ready.stage, Stage::ReadyPaused);
}

/// What an earlier generation was given to run died with its host.
pub fn restores_a_server_whatever_its_earlier_generations_were_given<B: ReleasesBench>(mut bench: B) {
    let server = bench.adopt();
    issued(&mut bench, &server, Generation(1));
    let begun = rebuild_begun(&mut bench, &server);
    let back = walked_from(&mut bench, &server, begun, &[Event::ReinstallVerified, Event::Restored]);
    assert_eq!(back.stage, Stage::ReadyPaused);
}
