//! Applying a verified release a step at a time, from what the journal says was done: a reboot in the middle resumes
//! at the step it interrupted, a release is applied only once healthy, an unhealthy one rolls back once, and nothing
//! loops on its own.

mod common;

use common::{manifest, release, verified};
use uwu_agent::{next_step, Action, Component, Entry, Manifest, Next};

fn begun() -> Entry {
    Entry::Begun(release("2026.12.20-1"))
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
        Entry::Begun(release("2026.12.01-2")),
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
    let settled = vec![
        Entry::Begun(release("2026.12.01-2")),
        Entry::Healthy(release("2026.12.01-2")),
    ];
    assert_eq!(next_step(&verified(&manifest()), &settled), Next::Begin);
}

#[test]
fn hands_a_journal_that_skipped_a_step_to_a_person() {
    assert_eq!(
        next_step(&verified(&manifest()), &[begun(), done(0), done(2)]),
        Next::NeedsReview
    );
}
