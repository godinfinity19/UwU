//! Applying a verified release a step at a time, from what the journal says was done: a reboot in the middle resumes
//! at the step it interrupted, a release is applied only once healthy, an unhealthy one rolls back once, and nothing
//! loops on its own.

mod common;

use common::{manifest, release, verified};
use uwu_agent::{next_step, Action, Component, Entry, Manifest, Next, Sequence};

fn begun_as(id: &str, sequence: u64) -> Entry {
    Entry::Begun {
        release: release(id),
        sequence: Sequence(sequence),
    }
}

fn begun() -> Entry {
    begun_as("2026.12.20-1", 7)
}

fn done(step: u16) -> Entry {
    Entry::StepDone {
        release: release("2026.12.20-1"),
        step,
    }
}

fn all_steps() -> Vec<Entry> {
    let mut journal = vec![begun()];
    journal.extend((0..4).map(done));
    journal
}

#[test]
fn begins_a_release_the_journal_has_not_seen() {
    assert_eq!(next_step(&verified(&manifest()), &[]), Next::Begin);
}

#[test]
fn runs_the_allowlisted_steps_in_order() {
    assert_eq!(
        next_step(&verified(&manifest()), &[begun()]),
        Next::Run {
            step: 0,
            action: Action::Install(Component::Engine)
        }
    );
    assert_eq!(
        next_step(&verified(&manifest()), &[begun(), done(0), done(1)]),
        Next::Run {
            step: 2,
            action: Action::Restart(Component::Engine)
        }
    );
}

#[test]
fn checks_health_after_the_last_step_and_applies_only_a_healthy_release() {
    let mut journal = all_steps();
    assert_eq!(next_step(&verified(&manifest()), &journal), Next::CheckHealth);
    journal.push(Entry::Healthy(release("2026.12.20-1")));
    assert_eq!(next_step(&verified(&manifest()), &journal), Next::Applied);
}

#[test]
fn rolls_an_unhealthy_release_back_once_then_hands_it_to_a_person() {
    let mut journal = all_steps();
    journal.push(Entry::Unhealthy(release("2026.12.20-1")));
    assert_eq!(
        next_step(&verified(&manifest()), &journal),
        Next::RollBack(release("2026.12.01-2"))
    );
    journal.push(Entry::RolledBack {
        from: release("2026.12.20-1"),
        to: release("2026.12.01-2"),
    });
    assert_eq!(next_step(&verified(&manifest()), &journal), Next::NeedsReview);
}

#[test]
fn hands_an_unhealthy_release_with_nothing_to_roll_back_to_a_person() {
    let mut journal = all_steps();
    journal.push(Entry::Unhealthy(release("2026.12.20-1")));
    let first = Manifest {
        rollback: None,
        ..manifest()
    };
    assert_eq!(next_step(&verified(&first), &journal), Next::NeedsReview);
}

#[test]
fn waits_for_a_release_left_half_applied_before_beginning_another() {
    let earlier = vec![
        begun_as("2026.12.01-2", 6),
        Entry::StepDone {
            release: release("2026.12.01-2"),
            step: 0,
        },
    ];
    assert_eq!(
        next_step(&verified(&manifest()), &earlier),
        Next::Busy(release("2026.12.01-2"))
    );
}

#[test]
fn begins_a_new_release_once_the_last_one_is_settled() {
    let settled = vec![begun_as("2026.12.01-2", 6), Entry::Healthy(release("2026.12.01-2"))];
    assert_eq!(next_step(&verified(&manifest()), &settled), Next::Begin);
}

#[test]
fn hands_a_journal_that_skipped_a_step_to_a_person() {
    assert_eq!(
        next_step(&verified(&manifest()), &[begun(), done(0), done(2)]),
        Next::NeedsReview
    );
}

/// A signature holds for as long as the release is valid, so an older one still in its day arrives looking as good as the
/// newer one the host already runs.
#[test]
fn refuses_an_older_release_once_a_newer_one_was_begun() {
    let newer = release("2026.12.21-1");
    let mut journal = vec![begun(), Entry::Healthy(release("2026.12.20-1"))];
    journal.push(begun_as("2026.12.21-1", 8));
    let superseded = Next::Superseded(newer.clone());
    assert_eq!(next_step(&verified(&manifest()), &journal), superseded, "half applied");
    journal.push(Entry::Healthy(newer));
    assert_eq!(next_step(&verified(&manifest()), &journal), superseded, "applied");

    let never_seen = [journal[2].clone(), journal[3].clone()];
    assert_eq!(
        next_step(&verified(&manifest()), &never_seen),
        superseded,
        "never begun here"
    );
}

#[test]
fn goes_back_to_an_older_version_as_a_new_release_with_its_own_number() {
    let journal = [
        begun(),
        Entry::Healthy(release("2026.12.20-1")),
        begun_as("2026.12.21-1", 8),
        Entry::Healthy(release("2026.12.21-1")),
    ];
    let back = Manifest {
        sequence: Sequence(9),
        ..manifest()
    };
    assert_eq!(next_step(&verified(&back), &journal), Next::Begin);
}

/// The steps the journal counts belong to the manifest that began them; one signed again may hold others.
#[test]
fn finishes_a_half_applied_release_only_by_the_manifest_that_began_it() {
    let signed_again = Manifest {
        sequence: Sequence(8),
        ..manifest()
    };
    assert_eq!(
        next_step(&verified(&signed_again), &[begun(), done(0)]),
        Next::Busy(release("2026.12.20-1"))
    );
}

#[test]
fn hands_one_number_given_to_two_releases_to_a_person() {
    let other = [begun_as("2026.12.20-2", 7), Entry::Healthy(release("2026.12.20-2"))];
    assert_eq!(next_step(&verified(&manifest()), &other), Next::NeedsReview);
}

#[test]
fn hands_a_journal_whose_numbers_go_back_or_repeat_to_a_person() {
    let newest = Manifest {
        sequence: Sequence(9),
        ..manifest()
    };
    for second in [6, 7] {
        let journal = [
            begun(),
            Entry::Healthy(release("2026.12.20-1")),
            begun_as("2026.12.21-1", second),
            Entry::Healthy(release("2026.12.21-1")),
        ];
        assert_eq!(
            next_step(&verified(&newest), &journal),
            Next::NeedsReview,
            "7 then {second}"
        );
    }
}
