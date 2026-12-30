//! A controller's steps through the hosting command (ADR-190): `reconcile` on a journal in memory, its provider sending
//! signed commands to a door on this machine, so each way the wire can end reaches the journal as a runner will see it.
#![cfg(feature = "command")]

mod door;

use door::{door, Reply, Seen};
use serde_json::Value;
use uwu_ops::{
    reconcile, AllocationId, Answer, At, CommandKind, CommandProvider, Controller, Decision, Desired, DesiredState,
    Endpoint, Generation, Holder, Intent, ManualClock, MemoryJournal, Outcome, Policy, ProviderRef, RequestKey, Step,
    Written,
};

const START: u64 = 1_797_750_000_000;
const MINUTE: u64 = 60_000;
const POLICY: Policy = Policy {
    max_attempts: 3,
    max_orders: 2,
    first_wait_ms: MINUTE,
    longest_wait_ms: 60 * MINUTE,
    shows_within_ms: 60 * MINUTE,
};
const NOTHING: &str = r#"{"v":1,"lookup":"nothing"}"#;
const RUNNING: &str = r#"{"v":1,"lookup":"server","reference":"9004","status":"running","endsOn":null}"#;
const ENDING: &str = r#"{"v":1,"lookup":"server","reference":"9004","status":"running","endsOn":"2027-01-31"}"#;
const ACCEPTED: &str = r#"{"v":1,"answer":"accepted","reference":"9004"}"#;

/// One controller and one allocation on a journal in memory, its commands sent to the door at `origin`.
struct Rig {
    clock: ManualClock,
    journal: MemoryJournal,
    provider: CommandProvider,
}

impl Rig {
    fn new(origin: &str) -> Self {
        let clock = ManualClock::starting_at(START);
        let mut journal = MemoryJournal::new(clock.clone());
        journal.adopt(&server());
        let endpoint = Endpoint::parse(origin).unwrap_or_else(|error| panic!("{origin}: {error}"));
        let moments = clock.clone();
        let provider = CommandProvider::with_clock(endpoint, RequestKey::from_seed([7; 32]), move || {
            At::from_ms(moments.now_ms())
        });
        Rig {
            clock,
            journal,
            provider,
        }
    }

    /// A step toward a running server, then a minute on the clock.
    fn step(&mut self) -> Step {
        self.step_toward(DesiredState::Running)
    }

    /// A step toward `state`, then a minute on the clock.
    fn step_toward(&mut self, state: DesiredState) -> Step {
        let desired = Desired {
            allocation: server(),
            generation: Generation(1),
            state,
        };
        let me = Controller {
            holder: Holder("ops-a".into()),
            policy: POLICY,
            lease_ms: 2 * MINUTE,
        };
        let now = At::from_ms(self.clock.now_ms());
        let step = reconcile(&desired, &mut self.journal, &mut self.provider, &me, now);
        self.clock.advance(MINUTE);
        step
    }
}

fn server() -> AllocationId {
    AllocationId("6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13".to_owned())
}

fn create(attempt: u32) -> Intent {
    Intent {
        allocation: server(),
        generation: Generation(1),
        kind: CommandKind::Create,
        attempt,
    }
}

fn sent(attempt: u32, answer: Answer) -> Step {
    Step::Sent {
        intent: create(attempt),
        answer,
        written: Written::Yes,
    }
}

fn cancel(attempt: u32) -> Intent {
    Intent {
        kind: CommandKind::Cancel,
        ..create(attempt)
    }
}

fn accepted() -> Answer {
    Answer::Accepted(ProviderRef("9004".to_owned()))
}

fn answers(bodies: &[&str]) -> Vec<Reply> {
    bodies
        .iter()
        .map(|body| Reply::Answer(200, (*body).to_owned()))
        .collect()
}

/// The command each request the door saw carried, with its attempt for an order.
fn commands(seen: &[Seen]) -> Vec<String> {
    seen.iter()
        .map(|request| {
            let body: Value = serde_json::from_slice(&request.body)
                .unwrap_or_else(|error| panic!("a command that is not JSON: {error}"));
            match (body["command"].as_str(), body["attempt"].as_u64()) {
                (Some(command), Some(attempt)) => format!("{command} {attempt}"),
                (Some(command), None) => command.to_owned(),
                _ => panic!("no command in {body}"),
            }
        })
        .collect()
}

#[test]
fn a_server_is_ordered_through_the_door_once_and_then_seen_running() {
    let door = door(answers(&[NOTHING, ACCEPTED, RUNNING]));
    let mut rig = Rig::new(&door.origin());

    let steps = [rig.step(), rig.step()];

    assert_eq!(commands(&door.finish()), ["lookup", "create 1", "lookup"]);
    assert_eq!(steps, [sent(1, accepted()), Step::Planned(Decision::Converged)]);
}

#[test]
fn an_order_whose_answer_was_lost_is_settled_by_what_the_door_says_became_of_it_and_never_sent_again() {
    let mut replies = answers(&[NOTHING]);
    replies.push(Reply::HangUp);
    replies.extend(answers(&[ACCEPTED, RUNNING]));
    let door = door(replies);
    let mut rig = Rig::new(&door.origin());

    let lost = rig.step();
    // nobody asks about it before its own hold on it ends
    rig.clock.advance(MINUTE);
    let steps = [lost, rig.step(), rig.step()];

    assert_eq!(commands(&door.finish()), ["lookup", "create 1", "outcome 1", "lookup"]);
    assert_eq!(
        steps,
        [
            sent(1, Answer::Lost),
            Step::Settled {
                intent: create(1),
                outcome: Outcome::Accepted
            },
            Step::Planned(Decision::Converged)
        ]
    );
}

#[test]
fn an_order_turned_away_before_the_door_acted_is_sent_again_after_its_wait_as_the_next_attempt() {
    let mut replies = answers(&[NOTHING]);
    replies.push(Reply::Answer(429, String::new()));
    replies.extend(answers(&[NOTHING, ACCEPTED]));
    let door = door(replies);
    let mut rig = Rig::new(&door.origin());

    let refused = rig.step();
    // an order is not sent again before a server an earlier one made would have been seen
    rig.clock.advance(POLICY.shows_within_ms);
    let steps = [refused, rig.step()];

    assert_eq!(commands(&door.finish()), ["lookup", "create 1", "lookup", "create 2"]);
    assert_eq!(steps, [sent(1, Answer::Refused), sent(2, accepted())]);
}

#[test]
fn a_cancel_whose_answer_was_lost_is_settled_by_what_the_door_says_became_of_it() {
    let mut replies = answers(&[NOTHING, ACCEPTED, RUNNING, RUNNING]);
    replies.push(Reply::HangUp);
    replies.extend(answers(&[ACCEPTED, ENDING]));
    let door = door(replies);
    let mut rig = Rig::new(&door.origin());

    let sent_and_lost = [rig.step(), rig.step(), rig.step_toward(DesiredState::Ended)];
    // nobody asks about it before its own hold on it ends
    rig.clock.advance(MINUTE);
    let settled = [
        rig.step_toward(DesiredState::Ended),
        rig.step_toward(DesiredState::Ended),
    ];
    let steps = [&sent_and_lost[..], &settled[..]].concat();

    assert_eq!(
        commands(&door.finish()),
        [
            "lookup",
            "create 1",
            "lookup",
            "lookup",
            "cancel 1",
            "outcome 1",
            "lookup"
        ]
    );
    assert_eq!(
        steps,
        [
            sent(1, accepted()),
            Step::Planned(Decision::Converged),
            Step::Sent {
                intent: cancel(1),
                answer: Answer::Lost,
                written: Written::Yes
            },
            Step::Settled {
                intent: cancel(1),
                outcome: Outcome::Accepted
            },
            Step::Planned(Decision::Converged)
        ]
    );
}
