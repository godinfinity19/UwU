//! The program's log: one JSON line for each thing it does, in the words the journal and the door use.

mod handover;
mod release;
mod restore;

use std::io::{self, Write};

use serde_json::{Map, Value};

use crate::clock::{At, OnController};
use crate::command::Skew;
use crate::journal::{Holder, JournalFault, Reservation, Unanswered};
use crate::plan::Decision;
use crate::provider::Answer;
use crate::reconcile::{Step, Written};
use crate::runner::{Stepped, Stop, Tick};
use crate::state::{Desired, DesiredState, Intent, Outcome};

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

    /// Something the program needs did not answer, and why; its service manager starts it again.
    pub fn unavailable(&mut self, at: At<OnController>, what: &'static str, why: Unanswered) -> io::Result<()> {
        let [why, sqlstate] = cause_fields(why);
        self.line(at, "unavailable", [("what", what.into()), why, sqlstate])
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
        let mut fields = Vec::from(desired_fields(&stepped.desired));
        fields.extend(step_fields(&stepped.step));
        fields.push(("tick", tick.into()));
        self.line(stepped.at, "step", fields)
    }

    pub(super) fn tick(&mut self, at: At<OnController>, number: u64, tick: &Tick) -> io::Result<()> {
        let mut fields = vec![
            ("tick", number.into()),
            ("steps", tick.steps.len().into()),
            ("listed", tick.listed.into()),
            ("cut", tick.cut.into()),
            ("next", tick.next.ms().into()),
        ];
        fields.extend(stop_fields(tick.stop));
        self.line(at, "tick", fields)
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

/// The desired state a step served.
fn desired_fields(desired: &Desired) -> [(&'static str, Value); 3] {
    let state = match desired.state {
        DesiredState::Running => "running",
        DesiredState::Ended => "ended",
    };
    [
        ("allocation", desired.allocation.0.as_str().into()),
        ("generation", desired.generation.0.into()),
        ("desired", state.into()),
    ]
}

/// What a step did, in the words the journal and the door use.
fn step_fields(step: &Step) -> Vec<(&'static str, Value)> {
    let mut fields: Vec<(&'static str, Value)> = Vec::new();
    match step {
        Step::Unadopted => fields.push(("step", "unadopted".into())),
        Step::JournalDown(fault) => {
            fields.push(("step", "journal_down".into()));
            fields.extend(fault_fields(*fault));
        }
        Step::ProviderDown { retry_at } => {
            fields.extend([("step", "provider_down".into()), ("retry_at", retry_at.ms().into())]);
        }
        Step::Occupied { until } => fields.extend([("step", "occupied".into()), ("until", until.ms().into())]),
        Step::Settled { intent, outcome } => {
            fields.push(("step", "settled".into()));
            fields.extend(intent_fields(intent));
            fields.push(("outcome", outcome_word(*outcome).into()));
        }
        Step::GivenBack { intent } => {
            fields.push(("step", "given_back".into()));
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
                Answer::TurnedDown(why) => fields.extend([
                    ("answer", "turned_down".into()),
                    ("turned_down_for", why.as_str().into()),
                ]),
                Answer::Lost => fields.push(("answer", "lost".into())),
            }
            let (word, fault) = match written {
                Written::Yes => ("yes", None),
                Written::Fenced => ("fenced", None),
                Written::JournalDown(fault) => ("journal_down", Some(*fault)),
            };
            fields.push(("written", word.into()));
            fields.extend(fault.into_iter().flat_map(fault_fields));
        }
    }
    fields
}

/// Why a tick or a round ended with work left, and why its list could not be read when that was why.
fn stop_fields(stop: Option<Stop>) -> Vec<(&'static str, Value)> {
    let (word, fault) = match stop {
        None => (Value::Null, None),
        Some(Stop::ListUnread(fault)) => ("list_unread".into(), Some(fault)),
        Some(Stop::FaultsInARow) => ("faults_in_a_row".into(), None),
        Some(Stop::Paced) => ("paced".into(), None),
        Some(Stop::Interrupted) => ("interrupted".into(), None),
    };
    let mut fields = vec![("stop", word)];
    fields.extend(fault.into_iter().flat_map(fault_fields));
    fields
}

/// Why the journal did not answer: `fault` says whether it refused the call or could not answer it, `why` the refusal's
/// sentence or the cause's word, and `sqlstate` the database's code when it gave one.
fn fault_fields(fault: JournalFault) -> [(&'static str, Value); 3] {
    match fault {
        JournalFault::Refused(why) => [
            ("fault", "refused".into()),
            ("why", why.into()),
            ("sqlstate", Value::Null),
        ],
        JournalFault::Unavailable(why) => {
            let [why, sqlstate] = cause_fields(why);
            [("fault", "unavailable".into()), why, sqlstate]
        }
    }
}

fn cause_fields(why: Unanswered) -> [(&'static str, Value); 2] {
    let sqlstate = match why {
        Unanswered::Database(code) => code.as_str().into(),
        _ => Value::Null,
    };
    [("why", cause_word(why).into()), ("sqlstate", sqlstate)]
}

fn cause_word(why: Unanswered) -> &'static str {
    match why {
        Unanswered::Connect => "connect",
        Unanswered::Tls => "tls",
        Unanswered::CallLimit => "call_limit",
        Unanswered::StatementLimit => "statement_limit",
        Unanswered::LockLimit => "lock_limit",
        Unanswered::Lost => "lost",
        Unanswered::Database(_) => "database",
        Unanswered::Unreadable => "unreadable",
        Unanswered::Local => "local",
    }
}

/// The intent's name, which traces carry (`allocation:generation:kind#attempt`), and its parts.
fn outcome_word(outcome: Outcome) -> &'static str {
    match outcome {
        Outcome::Accepted => "accepted",
        Outcome::Refused => "refused",
        Outcome::Unknown => "unknown",
    }
}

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
            let (review, kind) = reason.word();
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
        Reservation::Held => "held",
        Reservation::Stale => "stale",
        Reservation::Unadopted => "unadopted",
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::{desired_fields, step_fields, Log, Stepped};
    use crate::clock::At;
    use crate::journal::{DatabaseCode, JournalFault, Reservation, Unanswered};
    use crate::plan::{Decision, ReviewReason};
    use crate::provider::{Answer, ProviderRef};
    use crate::reconcile::{Step, Written};
    use crate::runner::{Stop, Tick};
    use crate::state::{AllocationId, CommandKind, Desired, DesiredState, Generation, Intent, Outcome};

    const REFUSED: &str = "the journal refused a value outside its rules";

    fn code(text: &str) -> DatabaseCode {
        DatabaseCode::new(text).unwrap_or_else(|| panic!("{text} is a database's code"))
    }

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
            Vec::from(desired_fields(&stepped.desired))
                .into_iter()
                .chain(step_fields(&stepped.step))
                .map(|(name, value)| (name.to_owned(), value))
                .collect(),
        )
    }

    /// Every step, in the words an operator searches the log for.
    #[test]
    fn names_every_step_in_the_journals_and_the_doors_words() {
        let create = intent(CommandKind::Create, 1);
        let cancel = intent(CommandKind::Cancel, 2);
        let cases: [(Step, Value); 26] = [
            (Step::Unadopted, json!({"step": "unadopted", "fault": null})),
            (
                Step::JournalDown(JournalFault::Unavailable(Unanswered::LockLimit)),
                json!({"step": "journal_down", "fault": "unavailable", "why": "lock_limit", "sqlstate": null}),
            ),
            (
                Step::JournalDown(JournalFault::Unavailable(Unanswered::Database(code("40001")))),
                json!({"step": "journal_down", "fault": "unavailable", "why": "database", "sqlstate": "40001"}),
            ),
            (
                Step::JournalDown(JournalFault::Refused(REFUSED)),
                json!({"step": "journal_down", "fault": "refused", "why": REFUSED, "sqlstate": null}),
            ),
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
                Step::Settled {
                    intent: cancel.clone(),
                    outcome: Outcome::Accepted,
                },
                json!({"step": "settled", "intent": "a-1:3:cancel#2", "kind": "cancel", "attempt": 2, "outcome": "accepted"}),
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
                Step::Planned(Decision::NeedsReview(ReviewReason::EndNotSeen)),
                json!({"review": "end_not_seen"}),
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
                Step::Planned(Decision::NeedsReview(ReviewReason::ServerEnding)),
                json!({"review": "server_ending"}),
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
                Step::GivenBack { intent: cancel.clone() },
                json!({"step": "given_back", "intent": "a-1:3:cancel#2", "kind": "cancel", "attempt": 2}),
            ),
            (
                Step::Sent {
                    intent: create.clone(),
                    answer: Answer::TurnedDown("ceiling".into()),
                    written: Written::Yes,
                },
                json!({"step": "sent", "answer": "turned_down", "turned_down_for": "ceiling", "written": "yes"}),
            ),
            (
                Step::Sent {
                    intent: create.clone(),
                    answer: Answer::Refused,
                    written: Written::JournalDown(JournalFault::Unavailable(Unanswered::Lost)),
                },
                json!({"answer": "refused", "reference": null, "written": "journal_down", "attempt": 1,
                       "fault": "unavailable", "why": "lost", "sqlstate": null}),
            ),
            (
                Step::Sent {
                    intent: create,
                    answer: Answer::Lost,
                    written: Written::Yes,
                },
                json!({"answer": "lost", "written": "yes", "fault": null, "why": null}),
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

    /// Each cause of a journal that did not answer, in the one word an operator searches for: never the database's own
    /// message, which may name a host or an address.
    #[test]
    fn names_every_cause_of_a_journal_that_did_not_answer_in_one_word() {
        let words = [
            (Unanswered::Connect, "connect"),
            (Unanswered::Tls, "tls"),
            (Unanswered::CallLimit, "call_limit"),
            (Unanswered::StatementLimit, "statement_limit"),
            (Unanswered::LockLimit, "lock_limit"),
            (Unanswered::Lost, "lost"),
            (Unanswered::Database(code("57P01")), "database"),
            (Unanswered::Unreadable, "unreadable"),
            (Unanswered::Local, "local"),
        ];
        for (why, word) in words {
            assert_eq!(super::cause_word(why), word, "{why:?}");
        }
    }

    #[test]
    fn says_why_the_work_list_could_not_be_read() {
        let tick = Tick {
            steps: Vec::new(),
            listed: 0,
            cut: false,
            stop: Some(Stop::ListUnread(JournalFault::Unavailable(Unanswered::CallLimit))),
            next: At::from_ms(9),
        };
        let mut out = Vec::new();
        Log::new(&mut out)
            .tick(At::from_ms(6), 4, &tick)
            .unwrap_or_else(|e| panic!("{e}"));
        let line: Value = serde_json::from_slice(&out).unwrap_or_else(|e| panic!("{e}"));
        let said = ["stop", "fault", "why", "sqlstate"].map(|field| line[field].clone());
        assert_eq!(
            said,
            [
                "list_unread".into(),
                "unavailable".into(),
                "call_limit".into(),
                Value::Null
            ]
        );
    }

    #[test]
    fn names_every_reservation_the_journal_can_give() {
        let words = [
            (Reservation::Taken, "taken"),
            (Reservation::Busy, "busy"),
            (Reservation::Done, "done"),
            (Reservation::Held, "held"),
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
