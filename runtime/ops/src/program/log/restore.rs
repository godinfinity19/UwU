//! The lines of a server's return (ADR-209): one for each step that sent, settled, moved or needs a person, and one for
//! each round that stepped a server or stopped short. A server that only waits writes none: its journal says for what,
//! and a return can wait for days.

use std::io::{self, Write};

use serde_json::Value;

use super::handover::{answer_fields, move_fields, server_fields};
use super::{step_fields, stop_fields, Log};
use crate::clock::{At, OnController};
use crate::plan::Decision;
use crate::reconcile::Step;
use crate::restore::{RestoreStep, RestoreTick, Returning};

impl<W: Write> Log<W> {
    /// A step of a server's return, as its round read the server; nothing for one that only waits.
    pub(in crate::program) fn returning(&mut self, returning: &Returning) -> io::Result<()> {
        match returning_fields(returning) {
            Some(fields) => self.line(returning.at, "restore", fields),
            None => Ok(()),
        }
    }

    /// What a round did; nothing for a round that stepped no server and stopped for nothing.
    pub(in crate::program) fn restores(&mut self, at: At<OnController>, tick: &RestoreTick) -> io::Result<()> {
        if tick.steps.is_empty() && tick.stop.is_none() {
            return Ok(());
        }
        let mut fields = vec![
            ("listed", tick.listed.into()),
            ("steps", tick.steps.len().into()),
            ("cut", tick.cut.into()),
        ];
        fields.extend(stop_fields(tick.stop));
        self.line(at, "restores", fields)
    }
}

fn returning_fields(returning: &Returning) -> Option<Vec<(&'static str, Value)>> {
    let mut fields = server_fields(&returning.handover);
    match &returning.step {
        RestoreStep::Reinstall(Step::Occupied { .. } | Step::Planned(Decision::WaitUntil { .. })) => return None,
        RestoreStep::Reinstall(step) => fields.extend(step_fields(step)),
        RestoreStep::HostUnseen | RestoreStep::HostUnready { .. } => return None,
        RestoreStep::Asked(event, answer) => {
            fields.push(("step", "asked".into()));
            fields.extend(move_fields(*event));
            fields.extend(answer_fields(*answer));
        }
    }
    Some(fields)
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use crate::authority::{Authority, Event, Stage};
    use crate::clock::At;
    use crate::journal::{AuthorityMoved, Handover, JournalFault, Unanswered};
    use crate::plan::{Decision, ReviewReason};
    use crate::program::Log;
    use crate::provider::{Answer, ProviderRef};
    use crate::reconcile::{Step, Written};
    use crate::restore::{RestoreStep, RestoreTick, Returning};
    use crate::runner::Stop;
    use crate::state::{AllocationId, CommandKind, Generation, Intent, Outcome};

    const APPROVED: Authority = Authority {
        stage: Stage::RestoreApproved,
        generation: Generation(3),
        revision: 6,
    };

    fn returning(step: RestoreStep) -> Returning {
        Returning {
            handover: Handover {
                allocation: AllocationId("a-1".into()),
                authority: APPROVED,
                reported: None,
            },
            at: At::from_ms(6),
            step,
        }
    }

    /// The line `write` leaves, if any.
    fn written(write: impl FnOnce(&mut Log<&mut Vec<u8>>) -> std::io::Result<()>) -> Option<Value> {
        let mut out = Vec::new();
        write(&mut Log::new(&mut out)).unwrap_or_else(|e| panic!("{e}"));
        (!out.is_empty()).then(|| serde_json::from_slice(&out).unwrap_or_else(|e| panic!("{e}")))
    }

    #[test]
    fn says_every_step_that_did_something_or_needs_a_person_with_the_command_it_is_about() {
        let intent = Intent {
            allocation: AllocationId("a-1".into()),
            generation: Generation(3),
            kind: CommandKind::Reinstall,
            attempt: 2,
        };
        let rebuilding = Authority {
            stage: Stage::Rebuilding,
            revision: 7,
            ..APPROVED
        };
        let cases = [
            (
                RestoreStep::Reinstall(Step::Sent {
                    intent: intent.clone(),
                    answer: Answer::Accepted(ProviderRef("9002".into())),
                    written: Written::Yes,
                }),
                json!({"step": "sent", "intent": "a-1:3:reinstall#2", "kind": "reinstall", "attempt": 2,
                       "answer": "accepted", "reference": "9002", "written": "yes"}),
            ),
            (
                RestoreStep::Reinstall(Step::Settled {
                    intent,
                    outcome: Outcome::Refused,
                }),
                json!({"step": "settled", "intent": "a-1:3:reinstall#2", "outcome": "refused"}),
            ),
            (
                RestoreStep::Reinstall(Step::Planned(Decision::NeedsReview(ReviewReason::UnknownOutcome(
                    CommandKind::Reinstall,
                )))),
                json!({"step": "planned", "decision": "review", "review": "unknown_outcome", "kind": "reinstall"}),
            ),
            (
                RestoreStep::Asked(Event::ReinstallSubmitted, AuthorityMoved::Moved(rebuilding)),
                json!({"step": "asked", "move": "reinstall_submitted", "answer": "moved", "to": "rebuilding",
                       "to_generation": 3, "to_revision": 7}),
            ),
        ];
        for (step, expected) in cases {
            let line = written(|log| log.returning(&returning(step.clone()))).unwrap_or_else(|| panic!("{step:?}"));
            let server = json!({"event": "restore", "at": 6, "allocation": "a-1", "stage": "restore_approved",
                                "generation": 3, "revision": 6});
            for (field, value) in [&server, &expected].into_iter().filter_map(Value::as_object).flatten() {
                assert_eq!(line.get(field).unwrap_or(&Value::Null), value, "{step:?}: {field}");
            }
        }
    }

    #[test]
    fn writes_no_line_for_a_server_that_only_waits_nor_for_a_round_of_them() {
        let until = At::from_ms(9);
        for step in [
            RestoreStep::Reinstall(Step::Occupied { until }),
            RestoreStep::Reinstall(Step::Planned(Decision::WaitUntil { at: until })),
            RestoreStep::HostUnseen,
            RestoreStep::HostUnready { until },
        ] {
            assert_eq!(written(|log| log.returning(&returning(step))), None);
        }
        let idle = RestoreTick {
            steps: Vec::new(),
            listed: 4,
            cut: false,
            stop: None,
        };
        assert_eq!(written(|log| log.restores(At::from_ms(6), &idle)), None);
    }

    #[test]
    fn says_why_a_round_stopped_short() {
        let unread = RestoreTick {
            steps: Vec::new(),
            listed: 0,
            cut: false,
            stop: Some(Stop::ListUnread(JournalFault::Unavailable(Unanswered::Connect))),
        };
        assert_eq!(
            written(|log| log.restores(At::from_ms(6), &unread)),
            Some(
                json!({"event": "restores", "at": 6, "listed": 0, "steps": 0, "cut": false, "stop": "list_unread",
                        "fault": "unavailable", "why": "connect", "sqlstate": null})
            )
        );
    }
}
