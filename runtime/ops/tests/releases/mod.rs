//! What each managed server is to run, at its port (`Releases`), the same as `app/src/test/sql/ops-releases.test.ts`
//! holds for the doors of migrations 0053 and 0054. Each rule is one function over a `ReleasesBench`, and
//! `releases_contract!` runs every one on an adapter: `tests/journal.rs` on the memory journal,
//! `tests/postgres_journal.rs` on Postgres.

use uwu_ops::{
    AllocationId, AuthorityMoved, Event, Generation, HostSeen, Offered, ReleaseEnded, ReleaseKept, ReleaseReserved,
    Releases, SignedRelease, Stage,
};

use crate::authorities::{moved, rebuild_begun, rebuilding, walked_from, AuthoritiesBench};
use crate::persons::Persons;
use crate::retire::retire;

/// A journal that keeps releases, and the product's doors: a host's word on one, its own, and when it offers it.
pub trait ReleasesBench: AuthoritiesBench {
    /// The host that is in says how the release kept under `sequence` ended, or the product puts it off.
    fn release_ends(&mut self, allocation: &AllocationId, sequence: u64, ended: ReleaseEnded);

    /// When the product offers the release kept under `sequence`, as it reads it.
    fn offers(&mut self, allocation: &AllocationId, sequence: u64) -> Offered;
}

/// Every way a release ends but the one that leaves the server running it. Refused for the one it goes back to, it is
/// refused as well, and has rules of its own.
const NOT_HEALTHY: [ReleaseEnded; 4] = [
    ReleaseEnded::RolledBack,
    ReleaseEnded::Stuck,
    ReleaseEnded::Refused,
    ReleaseEnded::CustomerBusy,
];

/// Every rule as a `#[test]` of its own.
macro_rules! releases_contract {
    ($bench:expr) => {
        releases_contract!(@each $bench;
            gives_a_number_once_whatever_became_of_the_one_before,
            names_the_last_healthy_release_to_go_back_to,
            names_none_to_go_back_to_from_before_its_server_was_reinstalled,
            names_no_release_again_that_its_host_would_not_go_back_to,
            names_the_one_that_ended_healthy_while_the_next_was_issued,
            names_the_one_that_ended_healthy_while_its_server_was_asked_for,
            keeps_what_was_signed_once_under_its_number,
            waits_for_its_customers_work_unless_its_operator_said_not_to,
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
    kept_offered(bench, (allocation, seen, sequence), release, Offered::OnceQuiet)
}

fn kept_offered<B: ReleasesBench>(
    bench: &mut B,
    (allocation, seen, sequence): (&AllocationId, Generation, u64),
    release: &SignedRelease,
    offered: Offered,
) -> ReleaseKept {
    bench
        .store()
        .keep_release(allocation, seen, sequence, release, offered)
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
    for ended in NOT_HEALTHY {
        let failed = issued(&mut bench, &server, first);
        bench.release_ends(&server, failed, ended);
    }
    issued(&mut bench, &server, first);
    assert_eq!(reserved(&mut bench, &server, first), number(7, Some(healthy)));
    // called off, a handover leaves the server where it was, with what it runs
    let next = retire(bench.store(), &server).generation;
    assert_eq!(reserved(&mut bench, &server, next), number(8, Some(healthy)));
}

/// A reinstall is what empties a server's disk. Nothing else that issues its next generation does, the end of its return
/// among them.
pub fn names_none_to_go_back_to_from_before_its_server_was_reinstalled<B: ReleasesBench>(mut bench: B) {
    let server = bench.adopt();
    let before = issued(&mut bench, &server, Generation(1));
    bench.release_ends(&server, before, ReleaseEnded::Healthy);
    let begun = rebuild_begun(&mut bench, &server);
    assert_eq!(reserved(&mut bench, &server, begun.generation), number(2, None));
    let mut stands = walked_from(&mut bench, &server, begun, &[Event::ReinstallVerified]);
    assert_eq!(bench.host_asks(&server), HostSeen::LetIn);
    let since = issued(&mut bench, &server, stands.generation);
    bench.release_ends(&server, since, ReleaseEnded::Healthy);
    for event in [Event::Restored, Event::Resume] {
        let AuthorityMoved::Moved(next) = moved(&mut bench, &server, stands.revision, event) else {
            panic!("{event:?} from {stands:?} did not move");
        };
        stands = next;
    }
    assert!(stands.generation > begun.generation);
    assert_eq!(reserved(&mut bench, &server, stands.generation), number(4, Some(since)));
    // and it emptied no other server's
    let neighbour = bench.adopt();
    let healthy = issued(&mut bench, &neighbour, Generation(1));
    bench.release_ends(&neighbour, healthy, ReleaseEnded::Healthy);
    assert_eq!(
        reserved(&mut bench, &neighbour, Generation(1)),
        number(2, Some(healthy))
    );
}

/// A host whose disk holds less than was heard of it, as when a snapshot was put back, would refuse every release after.
pub fn names_no_release_again_that_its_host_would_not_go_back_to<B: ReleasesBench>(mut bench: B) {
    let server = bench.adopt();
    let first = Generation(1);
    for ended in [ReleaseEnded::Healthy, ReleaseEnded::Healthy, ReleaseEnded::NoWayBack] {
        let sequence = issued(&mut bench, &server, first);
        bench.release_ends(&server, sequence, ended);
    }
    // nor the one before it, which that disk may hold as little
    assert_eq!(reserved(&mut bench, &server, first), number(4, None));
    let since = issued(&mut bench, &server, first);
    bench.release_ends(&server, since, ReleaseEnded::Healthy);
    assert_eq!(reserved(&mut bench, &server, first), number(6, Some(since)));
}

/// A release issued while its server was still applying the one before goes back past that one, and is refused for it.
pub fn names_the_one_that_ended_healthy_while_the_next_was_issued<B: ReleasesBench>(mut bench: B) {
    let server = bench.adopt();
    let first = Generation(1);
    let healthy = issued(&mut bench, &server, first);
    bench.release_ends(&server, healthy, ReleaseEnded::Healthy);
    let (applied, too_soon) = (issued(&mut bench, &server, first), issued(&mut bench, &server, first));
    bench.release_ends(&server, applied, ReleaseEnded::Healthy);
    bench.release_ends(&server, too_soon, ReleaseEnded::NoWayBack);
    assert_eq!(reserved(&mut bench, &server, first), number(4, Some(applied)));
}

/// A host says how a release ended once it has, which may be after its server's customer asked for the server and thought
/// better of it: by then under another generation, over the same disk.
pub fn names_the_one_that_ended_healthy_while_its_server_was_asked_for<B: ReleasesBench>(mut bench: B) {
    let server = bench.adopt();
    let first = Generation(1);
    let healthy = issued(&mut bench, &server, first);
    bench.release_ends(&server, healthy, ReleaseEnded::Healthy);
    let applied = issued(&mut bench, &server, first);
    let next = retire(bench.store(), &server).generation;
    bench.release_ends(&server, applied, ReleaseEnded::Healthy);
    assert_eq!(reserved(&mut bench, &server, next), number(3, Some(applied)));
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

/// An operator who forgot the word says it by keeping the same release again, and nobody takes it back by leaving it out.
pub fn waits_for_its_customers_work_unless_its_operator_said_not_to<B: ReleasesBench>(mut bench: B) {
    let server = bench.adopt();
    let first = Generation(1);
    let keep = |bench: &mut B, sequence, mark, offered| {
        let release = signed(&server, first, sequence, mark);
        let verdict = kept_offered(bench, (&server, first, sequence), &release, offered);
        (verdict, bench.offers(&server, sequence))
    };
    let (quiet, over) = (Offered::OnceQuiet, Offered::OverWork);
    for sequence in [1, 2] {
        assert_eq!(
            bench.store().reserve_release(&server, first),
            Ok(number(sequence, None))
        );
    }
    assert_eq!(keep(&mut bench, 1, 1, quiet), (ReleaseKept::Kept, quiet));
    assert_eq!(keep(&mut bench, 1, 2, over), (ReleaseKept::Taken, quiet));
    assert_eq!(keep(&mut bench, 1, 1, over), (ReleaseKept::Kept, over));
    assert_eq!(keep(&mut bench, 1, 1, quiet), (ReleaseKept::Kept, over));
    assert_eq!(keep(&mut bench, 2, 1, quiet), (ReleaseKept::Kept, quiet));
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
    for ended in NOT_HEALTHY {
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
