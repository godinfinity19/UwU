//! The program's log: one JSON line for each thing it does, in the words the journal and the door use.

use std::io::{self, Write};

use serde_json::{Map, Value};

use crate::clock::{At, OnController};
use crate::command::Skew;
use crate::journal::{Holder, Reservation};
use crate::plan::{Decision, ReviewReason};
use crate::provider::Answer;
use crate::reconcile::{Step, Written};
use crate::runner::{Stepped, Stop, Tick};
use crate::state::{DesiredState, Intent};

/// The program's lines: one JSON object a line, its fields in name order, written whole and flushed. A line that cannot
/// be written ends the turn, and the program with it, since a runner whose steps nobody can read must not go on.
pub struct Log<W> {
    out: W,
}

impl<W: Write> Log<W> {
    pub fn new(out: W) -> Self {
        Log { out }
    }

    pub fn started(&mut self, at: At<OnController>, holder: &Holder) -> io::Result<()> {
        self.line(
            at,
            "started",
            [
                ("holder", holder.0.as_str().into()),
                ("version", env!("CARGO_PKG_VERSION").into()),
            ],
        )
    }

    /// A setting or secret refused: its name and what it should hold, never its value.
    pub fn refused(&mut self, at: At<OnController>, what: &'static str, why: &'static str) -> io::Result<()> {
        self.line(at, "refused", [("what", what.into()), ("why", why.into())])
    }

    /// Something the program needs did not answer; its service manager starts it again.
    pub fn unavailable(&mut self, at: At<OnController>, what: &'static str, why: &'static str) -> io::Result<()> {
        self.line(at, "unavailable", [("what", what.into()), ("why", why.into())])
    }

    pub(super) fn clock(&mut self, at: At<OnController>, skew: Skew) -> io::Result<()> {
        let (verdict, ms) = match skew {
            Skew::Within { ms } => ("within", ms.into()),
            Skew::Beyond { ms } => ("beyond", ms.into()),
            Skew::Unread => ("unread", Value::Null),
        };
        self.line(at, "clock", [("verdict", verdict.into()), ("skew_ms", ms)])
    }

    pub(super) fn step(&mut self, tick: u64, stepped: &Stepped) -> io::Result<()> {
        let mut fields = step_fields(stepped);
        fields.push(("tick", tick.into()));
        self.line(stepped.at, "step", fields)
    }

    pub(super) fn tick(&mut self, at: At<OnController>, number: u64, tick: &Tick) -> io::Result<()> {
        let stop = match tick.stop {
            None => Value::Null,
            Some(Stop::ListUnread) => "list_unread".into(),
            Some(Stop::FaultsInARow) => "faults_in_a_row".into(),
            Some(Stop::Paced) => "paced".into(),
            Some(Stop::Interrupted) => "interrupted".into(),
        };
        self.line(
            at,
            "tick",
            [
                ("tick", number.into()),
                ("steps", tick.steps.len().into()),
                ("listed", tick.listed.into()),
                ("cut", tick.cut.into()),
                ("stop", stop),
                ("next", tick.next.ms().into()),
            ],
        )
    }

    fn line(
        &mut self,
        at: At<OnController>,
        event: &'static str,
        fields: impl IntoIterator<Item = (&'static str, Value)>,
    ) -> io::Result<()> {
        let mut object: Map<String, Value> = fields
            .into_iter()
            .map(|(name, value)| (name.to_owned(), value))
            .collect();
        object.insert("event".to_owned(), event.into());
        object.insert("at".to_owned(), at.ms().into());
        let mut line = serde_json::to_vec(&Value::Object(object))?;
        line.push(b'\n');
        self.out.write_all(&line)?;
        self.out.flush()
    }
}

/// What a step did, in the words the journal and the door use.
fn step_fields(stepped: &Stepped) -> Vec<(&'static str, Value)> {
    let desired = &stepped.desired;
    let mut fields: Vec<(&'static str, Value)> = vec![
        ("allocation", desired.allocation.0.as_str().into()),
        ("generation", desired.generation.0.into()),
        (
            "desired",
            match desired.state {
                DesiredState::Running => "running",
                DesiredState::Ended => "ended",
            }
            .into(),
        ),
    ];
    match &stepped.step {
        Step::Unadopted => fields.push(("step", "unadopted".into())),
        Step::JournalDown => fields.push(("step", "journal_down".into())),
        Step::ProviderDown { retry_at } => {
            fields.extend([("step", "provider_down".into()), ("retry_at", retry_at.ms().into())]);
        }
        Step::Occupied { until } => fields.extend([("step", "occupied".into()), ("until", until.ms().into())]),
        Step::Settled { intent } => {
            fields.push(("step", "settled".into()));
            fields.extend(intent_fields(intent));
        }
        Step::Planned(decision) => {
            fields.push(("step", "planned".into()));
            fields.extend(decision_fields(decision));
        }
        Step::Held { intent, reservation } => {
            fields.push(("step", "held".into()));
            fields.extend(intent_fields(intent));
            fields.push(("reservation", reservation_word(*reservation).into()));
        }
        Step::Sent {
            intent,
            answer,
            written,
        } => {
            fields.push(("step", "sent".into()));
            fields.extend(intent_fields(intent));
            match answer {
                Answer::Accepted(reference) => {
                    fields.extend([
                        ("answer", "accepted".into()),
                        ("reference", reference.0.as_str().into()),
                    ]);
                }
                Answer::Refused => fields.push(("answer", "refused".into())),
                Answer::Lost => fields.push(("answer", "lost".into())),
            }
            let written = match written {
                Written::Yes => "yes",
                Written::Fenced => "fenced",
                Written::JournalDown => "journal_down",
            };
            fields.push(("written", written.into()));
        }
    }
    fields
}

/// The intent's name, which traces carry (`allocation:generation:kind#attempt`), and its parts.
fn intent_fields(intent: &Intent) -> [(&'static str, Value); 3] {
    [
        ("intent", intent.to_string().into()),
        ("kind", intent.kind.as_str().into()),
        ("attempt", intent.attempt.into()),
    ]
}

fn decision_fields(decision: &Decision) -> Vec<(&'static str, Value)> {
    match decision {
        Decision::Converged => vec![("decision", "converged".into())],
        Decision::Send(intent) => {
            let mut fields = vec![("decision", "send".into())];
            fields.extend(intent_fields(intent));
            fields
        }
        Decision::WaitUntil { at } => vec![("decision", "wait".into()), ("until", at.ms().into())],
        Decision::StaleGeneration { current } => vec![("decision", "stale".into()), ("current", current.0.into())],
        Decision::NeedsReview(reason) => {
            let (review, kind) = match reason {
                ReviewReason::UnknownOutcome(kind) => ("unknown_outcome", Some(kind)),
                ReviewReason::AttemptsSpent(kind) => ("attempts_spent", Some(kind)),
                ReviewReason::OrderNotSeen => ("order_not_seen", None),
                ReviewReason::ProviderNeedsAction => ("provider_needs_action", None),
                ReviewReason::ProviderFailed => ("provider_failed", None),
                ReviewReason::ServerStopped => ("server_stopped", None),
                ReviewReason::SeveralServers => ("several_servers", None),
            };
            let mut fields = vec![("decision", "review".into()), ("review", review.into())];
            if let Some(kind) = kind {
                fields.push(("kind", kind.as_str().into()));
            }
            fields
        }
    }
}

fn reservation_word(reservation: Reservation) -> &'static str {
    match reservation {
        Reservation::Reserved(_) => "reserved",
        Reservation::Taken => "taken",
        Reservation::Busy => "busy",
        Reservation::Done => "done",
        Reservation::Stale => "stale",
        Reservation::Unadopted => "unadopted",
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::{step_fields, Stepped};
    use crate::clock::At;
    use crate::journal::Reservation;
    use crate::plan::{Decision, ReviewReason};
    use crate::provider::{Answer, ProviderRef};
    use crate::reconcile::{Step, Written};
    use crate::state::{AllocationId, CommandKind, Desired, DesiredState, Generation, Intent};

    fn intent(kind: CommandKind, attempt: u32) -> Intent {
        Intent {
            allocation: AllocationId("a-1".into()),
            generation: Generation(3),
            kind,
            attempt,
        }
    }

    fn line(step: Step) -> Value {
        let stepped = Stepped {
            at: At::from_ms(6),
            desired: Desired {
                allocation: AllocationId("a-1".into()),
                generation: Generation(3),
                state: DesiredState::Ended,
            },
            step,
        };
        Value::Object(
            step_fields(&stepped)
                .into_iter()
                .map(|(name, value)| (name.to_owned(), value))
                .collect(),
        )
    }

    /// Every step, in the words an operator searches the log for.
    #[test]
    fn names_every_step_in_the_journals_and_the_doors_words() {
        let create = intent(CommandKind::Create, 1);
        let cancel = intent(CommandKind::Cancel, 2);
        let cases: [(Step, Value); 20] = [
            (Step::Unadopted, json!({"step": "unadopted"})),
            (Step::JournalDown, json!({"step": "journal_down"})),
            (
                Step::ProviderDown {
                    retry_at: At::from_ms(7),
                },
                json!({"step": "provider_down", "retry_at": 7}),
            ),
            (
                Step::Occupied { until: At::from_ms(8) },
                json!({"step": "occupied", "until": 8}),
            ),
            (
                Step::Settled { intent: cancel.clone() },
                json!({"step": "settled", "intent": "a-1:3:cancel#2", "kind": "cancel", "attempt": 2}),
            ),
            (
                Step::Planned(Decision::Converged),
                json!({"step": "planned", "decision": "converged"}),
            ),
            (
                Step::Planned(Decision::Send(create.clone())),
                json!({"step": "planned", "decision": "send", "intent": "a-1:3:create", "kind": "create"}),
            ),
            (
                Step::Planned(Decision::WaitUntil { at: At::from_ms(9) }),
                json!({"step": "planned", "decision": "wait", "until": 9}),
            ),
            (
                Step::Planned(Decision::StaleGeneration { current: Generation(4) }),
                json!({"step": "planned", "decision": "stale", "current": 4}),
            ),
            (
                Step::Planned(Decision::NeedsReview(ReviewReason::UnknownOutcome(CommandKind::Cancel))),
                json!({"decision": "review", "review": "unknown_outcome", "kind": "cancel"}),
            ),
            (
                Step::Planned(Decision::NeedsReview(ReviewReason::AttemptsSpent(CommandKind::Create))),
                json!({"decision": "review", "review": "attempts_spent", "kind": "create"}),
            ),
            (
                Step::Planned(Decision::NeedsReview(ReviewReason::OrderNotSeen)),
                json!({"review": "order_not_seen", "kind": null}),
            ),
            (
                Step::Planned(Decision::NeedsReview(ReviewReason::ProviderNeedsAction)),
                json!({"review": "provider_needs_action"}),
            ),
            (
                Step::Planned(Decision::NeedsReview(ReviewReason::ProviderFailed)),
                json!({"review": "provider_failed"}),
            ),
            (
                Step::Planned(Decision::NeedsReview(ReviewReason::ServerStopped)),
                json!({"review": "server_stopped"}),
            ),
            (
                Step::Planned(Decision::NeedsReview(ReviewReason::SeveralServers)),
                json!({"review": "several_servers"}),
            ),
            (
                Step::Held {
                    intent: create.clone(),
                    reservation: Reservation::Busy,
                },
                json!({"step": "held", "reservation": "busy", "intent": "a-1:3:create"}),
            ),
            (
                Step::Sent {
                    intent: cancel.clone(),
                    answer: Answer::Accepted(ProviderRef("ovh-order-1".into())),
                    written: Written::Fenced,
                },
                json!({"step": "sent", "answer": "accepted", "reference": "ovh-order-1", "written": "fenced"}),
            ),
            (
                Step::Sent {
                    intent: create.clone(),
                    answer: Answer::Refused,
                    written: Written::JournalDown,
                },
                json!({"answer": "refused", "reference": null, "written": "journal_down", "attempt": 1}),
            ),
            (
                Step::Sent {
                    intent: create,
                    answer: Answer::Lost,
                    written: Written::Yes,
                },
                json!({"answer": "lost", "written": "yes"}),
            ),
        ];
        for (step, expected) in cases {
            let line = line(step.clone());
            assert_eq!(
                (line["allocation"].clone(), line["generation"].clone()),
                ("a-1".into(), 3.into()),
                "{step:?}"
            );
            assert_eq!(line["desired"], "ended", "{step:?}");
            for (field, value) in expected.as_object().into_iter().flatten() {
                assert_eq!(line.get(field).unwrap_or(&Value::Null), value, "{step:?}: {field}");
            }
        }
    }

    #[test]
    fn names_every_reservation_the_journal_can_give() {
        let words = [
            (Reservation::Taken, "taken"),
            (Reservation::Busy, "busy"),
            (Reservation::Done, "done"),
            (Reservation::Stale, "stale"),
            (Reservation::Unadopted, "unadopted"),
            (
                Reservation::Reserved(crate::journal::Ticket { intent_id: 1, claim: 1 }),
                "reserved",
            ),
        ];
        for (reservation, word) in words {
            assert_eq!(super::reservation_word(reservation), word);
        }
    }
}
