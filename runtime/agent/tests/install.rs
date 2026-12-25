//! What comes next for a verified release, from what the journal says was done: the steps in order, a step tried three
//! times at most, back once to the healthy release before it, and nothing on a journal that does not explain itself.

mod common;

use common::{manifest, release, signed, NOW};
use uwu_agent::{next_step, Action, Begun, Component, Entry, Manifest, Next, Sequence, Verdict, Work};

const EARLIER: &str = "2026.12.01-2";
const THIS: &str = "2026.12.20-1";
const NEWER: &str = "2026.12.21-1";

fn next(manifest: &Manifest, journal: &[Entry]) -> Next {
    next_step(&signed(manifest.clone()).verified(), journal, NOW)
}

fn begun(id: &str, sequence: u64, rollback: Option<&str>) -> Entry {
    Entry::Begun(Begun {
        release: release(id),
        sequence: Sequence(sequence),
        digest: manifest().digest,
        rollback: rollback.map(release),
    })
}

fn tried(id: &str, step: u16) -> Entry {
    Entry::Tried {
        release: release(id),
        step,
    }
}

/// A step tried once and ended.
fn done(id: &str, step: u16) -> [Entry; 2] {
    let release = release(id);
    [tried(id, step), Entry::StepDone { release, step }]
}

/// A release without a single action, asked for its health and found so.
fn healthy(id: &str, sequence: u64, rollback: Option<&str>) -> Vec<Entry> {
    vec![begun(id, sequence, rollback), tried(id, 0), Entry::Healthy(release(id))]
}

/// The host runs `EARLIER`, and this release is begun on it.
fn begun_after_earlier() -> Vec<Entry> {
    [healthy(EARLIER, 6, None), vec![begun(THIS, 7, Some(EARLIER))]].concat()
}

fn and(journal: &[Entry], more: &[Entry]) -> Vec<Entry> {
    [journal, more].concat()
}

fn all_steps() -> Vec<Entry> {
    let steps: Vec<Entry> = (0..4).flat_map(|step| done(THIS, step)).collect();
    and(&begun_after_earlier(), &steps)
}

#[test]
fn begins_a_release_on_a_host_that_runs_none_only_when_it_goes_back_to_none() {
    let first = Manifest {
        rollback: None,
        ..manifest()
    };
    assert_eq!(next(&first, &[]), Next::Do(Work::Begin));
    let no_way_back = Next::Rest(Verdict::NoWayBack(release(EARLIER)));
    assert_eq!(next(&manifest(), &[]), no_way_back);
}

#[test]
fn begins_a_release_only_when_the_one_it_goes_back_to_is_the_healthy_one_the_host_runs() {
    assert_eq!(next(&manifest(), &healthy(EARLIER, 6, None)), Next::Do(Work::Begin));
    let another = healthy("2026.12.10-1", 6, None);
    let no_way_back = Next::Rest(Verdict::NoWayBack(release(EARLIER)));
    assert_eq!(next(&manifest(), &another), no_way_back, "the host runs another");
    let failed = [
        begun(EARLIER, 6, None),
        tried(EARLIER, 0),
        Entry::Unhealthy(release(EARLIER)),
    ];
    assert_eq!(
        next(&manifest(), &failed),
        no_way_back,
        "the host is left in it, unhealthy"
    );
}

/// Going back was tried three times and never ended, so the host runs neither. The product hears that a release was
/// healthy and names the last one that was, and what stopped the way back may have passed.
#[test]
fn begins_the_release_after_one_it_was_left_in_with_the_way_back_that_one_had() {
    let failed = [tried(THIS, 0), Entry::Unhealthy(release(THIS))];
    let stuck = and(
        &and(&begun_after_earlier(), &failed),
        &vec![Entry::GoingBack(release(THIS)); 3],
    );
    let newer = |rollback: Option<&str>| Manifest {
        release: release(NEWER),
        sequence: Sequence(8),
        rollback: rollback.map(release),
        ..manifest()
    };
    assert_eq!(next(&newer(Some(EARLIER)), &stuck), Next::Do(Work::Begin));
    assert_eq!(next(&newer(None), &stuck), Next::Do(Work::Begin));
    let no_way_back = Next::Rest(Verdict::NoWayBack(release(THIS)));
    assert_eq!(next(&newer(Some(THIS)), &stuck), no_way_back, "the one it was left in");
}

#[test]
fn runs_the_allowlisted_steps_in_order_then_asks_for_the_hosts_health() {
    let run = |step, action| Next::Do(Work::Run { step, action });
    let mut journal = begun_after_earlier();
    let steps = [
        Action::Install(Component::Engine),
        Action::Install(Component::Media),
        Action::Restart(Component::Engine),
        Action::Restart(Component::Media),
    ];
    for (step, action) in (0..).zip(steps) {
        assert_eq!(next(&manifest(), &journal), run(step, action));
        journal.push(tried(THIS, step));
        assert_eq!(next(&manifest(), &journal), run(step, action), "cut short, so again");
        journal.extend(done(THIS, step));
    }
    assert_eq!(next(&manifest(), &journal), Next::Do(Work::CheckHealth { step: 4 }));
}

#[test]
fn applies_only_a_healthy_release() {
    let journal = and(&all_steps(), &[tried(THIS, 4), Entry::Healthy(release(THIS))]);
    assert_eq!(next(&manifest(), &journal), Next::Rest(Verdict::Applied));
}

#[test]
fn gives_a_step_up_after_three_tries_and_a_step_that_ended_starts_the_next_ones_count() {
    let tries = [tried(THIS, 0), tried(THIS, 0), tried(THIS, 0)];
    let journal = begun_after_earlier();
    let again = Next::Do(Work::Run {
        step: 0,
        action: Action::Install(Component::Engine),
    });
    assert_eq!(next(&manifest(), &and(&journal, &tries[..2])), again);
    assert_eq!(next(&manifest(), &and(&journal, &tries)), Next::Do(Work::GiveUp));
    let ended = and(&and(&journal, &tries[..2]), &done(THIS, 0));
    let second = Next::Do(Work::Run {
        step: 1,
        action: Action::Install(Component::Media),
    });
    let cut_twice = and(&ended, &[tried(THIS, 1), tried(THIS, 1)]);
    assert_eq!(next(&manifest(), &cut_twice), second);
}

#[test]
fn takes_an_unhealthy_release_back_once_then_rests() {
    let unhealthy = and(&all_steps(), &[tried(THIS, 4), Entry::Unhealthy(release(THIS))]);
    let Entry::Begun(earlier) = begun(EARLIER, 6, None) else {
        panic!("a release begun");
    };
    let back = Next::Do(Work::GoBack(earlier));
    let going = Entry::GoingBack(release(THIS));
    let rolled_back = Entry::RolledBack {
        from: release(THIS),
        to: release(EARLIER),
    };
    assert_eq!(next(&manifest(), &unhealthy), back);
    let cut_twice = and(&unhealthy, &[going.clone(), going.clone()]);
    assert_eq!(next(&manifest(), &cut_twice), back);
    assert_eq!(
        next(&manifest(), &and(&cut_twice, &[going.clone(), rolled_back])),
        Next::Rest(Verdict::RolledBack(release(EARLIER)))
    );
    assert_eq!(
        next(&manifest(), &and(&cut_twice, &[going])),
        Next::Rest(Verdict::Stuck)
    );
}

#[test]
fn waits_for_a_release_left_half_applied_before_beginning_another() {
    let newer = Manifest {
        release: release(NEWER),
        sequence: Sequence(8),
        rollback: Some(release(THIS)),
        ..manifest()
    };
    let busy = Next::Rest(Verdict::Busy(release(THIS)));
    assert_eq!(next(&newer, &and(&begun_after_earlier(), &done(THIS, 0))), busy);
    let unhealthy = and(&all_steps(), &[tried(THIS, 4), Entry::Unhealthy(release(THIS))]);
    assert_eq!(next(&newer, &unhealthy), busy, "it can still be taken back");
}

/// A signature holds for as long as the release is valid, so an older one still in its day arrives looking as good as the
/// newer one the host already runs.
#[test]
fn refuses_an_older_release_once_a_newer_one_was_begun() {
    let superseded = Next::Rest(Verdict::Superseded(release(NEWER)));
    let half_applied = [healthy(THIS, 7, None), vec![begun(NEWER, 8, Some(THIS))]].concat();
    assert_eq!(next(&manifest(), &half_applied), superseded, "half applied");
    let applied = [healthy(THIS, 7, None), healthy(NEWER, 8, Some(THIS))].concat();
    assert_eq!(next(&manifest(), &applied), superseded, "applied");
    assert_eq!(
        next(&manifest(), &healthy(NEWER, 8, None)),
        superseded,
        "never begun here"
    );
}

#[test]
fn goes_back_to_an_older_version_as_a_new_release_with_its_own_number() {
    let journal = [healthy(THIS, 7, None), healthy(NEWER, 8, Some(THIS))].concat();
    let back = Manifest {
        sequence: Sequence(9),
        rollback: Some(release(NEWER)),
        ..manifest()
    };
    assert_eq!(next(&back, &journal), Next::Do(Work::Begin));
}

/// The steps the journal counts belong to the manifest that began them; one signed again may hold others.
#[test]
fn finishes_a_half_applied_release_only_by_the_manifest_that_began_it() {
    let signed_again = Manifest {
        sequence: Sequence(8),
        ..manifest()
    };
    let journal = and(&begun_after_earlier(), &done(THIS, 0));
    assert_eq!(next(&signed_again, &journal), Next::Rest(Verdict::Busy(release(THIS))));
}

// ── time: only for beginning ────────────────────────────────────────────────

#[test]
fn begins_a_release_only_in_its_time_and_goes_on_with_one_at_any_time() {
    let release = signed(manifest());
    let at = |journal: &[Entry], now| next_step(&release.verified(), journal, now);
    let expires = release.manifest.expires_at_ms;
    let host = healthy(EARLIER, 6, None);
    let begin = Next::Do(Work::Begin);
    assert_eq!(at(&host, expires - 1), begin);
    assert_eq!(at(&host, expires), Next::Rest(Verdict::Expired));
    assert_eq!(at(&host, expires - 86_400_000), begin);
    let too_long = Next::Rest(Verdict::ValidTooLong);
    assert_eq!(at(&host, expires - 86_400_001), too_long, "signed for more than a day");
    assert_eq!(at(&host, 0), too_long, "a clock that lost its time");
    let begun = begun_after_earlier();
    assert_eq!(at(&begun, expires + 1), at(&begun, NOW));
}

// ── a journal that does not explain itself ──────────────────────────────────

#[test]
fn does_nothing_on_a_journal_nothing_here_would_write() {
    let begun_this = begun_after_earlier();
    let finished = [healthy(EARLIER, 6, None), healthy(THIS, 7, Some(EARLIER))].concat();
    let unhealthy = and(&all_steps(), &[tried(THIS, 4), Entry::Unhealthy(release(THIS))]);
    let going = Entry::GoingBack(release(THIS));
    let rolled_back = |to| Entry::RolledBack {
        from: release(THIS),
        to: release(to),
    };
    let ended = |step| Entry::StepDone {
        release: release(THIS),
        step,
    };
    let four = |entry: Entry| vec![entry; 4];
    let cases = [
        ("a step before any release", vec![tried(THIS, 0)]),
        ("a step skipped", and(&begun_this, &[tried(THIS, 1)])),
        ("a step ended that was never tried", and(&begun_this, &[ended(0)])),
        ("another step ended", and(&begun_this, &[tried(THIS, 0), ended(1)])),
        ("a fourth try", and(&begun_this, &four(tried(THIS, 0)))),
        ("another release's step", and(&begun_this, &[tried(EARLIER, 0)])),
        (
            "another release's step ended",
            and(&begun_this, &[tried(THIS, 0), done(EARLIER, 0)[1].clone()]),
        ),
        (
            "health nobody asked for",
            and(&begun_this, &[Entry::Healthy(release(THIS))]),
        ),
        (
            "sickness nobody asked for",
            and(&begun_this, &[Entry::Unhealthy(release(THIS))]),
        ),
        (
            "another's health",
            and(&begun_this, &[tried(THIS, 0), Entry::Healthy(release(EARLIER))]),
        ),
        (
            "another's sickness",
            and(&begun_this, &[tried(THIS, 0), Entry::Unhealthy(release(EARLIER))]),
        ),
        ("a step after its end", and(&finished, &[tried(THIS, 1)])),
        (
            "going back from a healthy one",
            and(&finished, std::slice::from_ref(&going)),
        ),
        (
            "a healthy one withdrawn",
            and(&finished, &[Entry::Withdrawn(release(THIS))]),
        ),
        (
            "another withdrawn",
            and(&begun_this, &[Entry::Withdrawn(release(EARLIER))]),
        ),
        (
            "withdrawn twice",
            and(&begun_this, &vec![Entry::Withdrawn(release(THIS)); 2]),
        ),
        ("a fourth way back", and(&unhealthy, &four(going.clone()))),
        (
            "another going back",
            and(&unhealthy, &[Entry::GoingBack(release(EARLIER))]),
        ),
        ("back with no try", and(&unhealthy, &[rolled_back(EARLIER)])),
        (
            "back to another release",
            and(&unhealthy, &[going.clone(), rolled_back(NEWER)]),
        ),
        (
            "another one back",
            and(
                &unhealthy,
                &[
                    going,
                    Entry::RolledBack {
                        from: release(NEWER),
                        to: release(EARLIER),
                    },
                ],
            ),
        ),
        (
            "begun over one half applied",
            and(&begun_this, &[begun(NEWER, 8, None)]),
        ),
        (
            "begun going back to one it does not run",
            and(&finished, &[begun(NEWER, 8, Some(EARLIER))]),
        ),
        ("a number that repeats", and(&finished, &healthy(NEWER, 7, None))),
        ("a number that goes back", and(&finished, &healthy(NEWER, 6, None))),
    ];
    // A release after every number above, so nothing but the journal itself can be why it is not begun.
    let latest = Manifest {
        sequence: Sequence(9),
        rollback: None,
        ..manifest()
    };
    for (what, journal) in cases {
        for release in [&manifest(), &latest] {
            assert_eq!(next(release, &journal), Next::Rest(Verdict::Unexplained), "{what}");
        }
    }
}

/// The journal does not say how many steps a release has; its own manifest does.
#[test]
fn does_nothing_when_more_steps_ended_than_the_release_has() {
    let journal = and(&all_steps(), &done(THIS, 4));
    assert_eq!(next(&manifest(), &journal), Next::Rest(Verdict::Unexplained));
}

#[test]
fn hands_one_number_given_twice_to_a_person() {
    let other_id = healthy("2026.12.20-2", 7, None);
    assert_eq!(next(&manifest(), &other_id), Next::Rest(Verdict::Unexplained));
    let other_bytes = Manifest {
        digest: common::digest_of(b"another build under the same name and number"),
        ..manifest()
    };
    let journal = begun_after_earlier();
    assert_eq!(next(&other_bytes, &journal), Next::Rest(Verdict::Unexplained));
}
