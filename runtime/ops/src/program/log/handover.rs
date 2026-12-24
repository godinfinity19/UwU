//! The conductor's lines (ADR-198): one for each move it asks of the journal, with the journal's answer, and one for
//! each round that read a server or stopped short. A server that waits on the product writes no line of its own: the
//! journal says where it stands, and its round counts it.

use std::io::{self, Write};

use serde_json::Value;

use super::{fault_fields, stop_fields, Log};
use crate::authority::{Event, Refusal};
use crate::clock::{At, OnController};
use crate::handover::{next, Conducted, HandoverStep, HandoverTick, Next};
use crate::journal::{AuthorityMoved, Handover};

impl<W: Write> Log<W> {
    /// A move the conductor asked of a server, as its round read the server, and the journal's answer or why there was
    /// none; nothing for a server that waits.
    pub(in crate::program) fn handover(&mut self, at: At<OnController>, stepped: &HandoverStep) -> io::Result<()> {
        match handover_fields(stepped) {
            Some(fields) => self.line(at, "handover", fields),
            None => Ok(()),
        }
    }

    /// What a round read, asked and moved; nothing for a round that read no server and stopped for nothing, so a
    /// program with no handover writes no line a minute for it.
    pub(in crate::program) fn handovers(&mut self, at: At<OnController>, tick: &HandoverTick) -> io::Result<()> {
        if tick.listed == 0 && tick.stop.is_none() {
            return Ok(());
        }
        let answers = tick.steps.iter().filter_map(|stepped| match stepped.step {
            Ok(Conducted::Asked(_, moved)) => Some(moved),
            Ok(Conducted::Waits(_)) | Err(_) => None,
        });
        let (asked, moved) = answers.fold((0_usize, 0_usize), |(asked, moved), answer| {
            (
                asked + 1,
                moved + usize::from(matches!(answer, AuthorityMoved::Moved(_))),
            )
        });
        let mut fields = vec![
            ("listed", tick.listed.into()),
            ("steps", tick.steps.len().into()),
            ("asked", asked.into()),
            ("moved", moved.into()),
            ("cut", tick.cut.into()),
        ];
        fields.extend(stop_fields(tick.stop));
        self.line(at, "handovers", fields)
    }
}

/// The server as its round read it, the move asked and the answer, or the fault in its place. None for a step that
/// asked nothing.
fn handover_fields(stepped: &HandoverStep) -> Option<Vec<(&'static str, Value)>> {
    let handover = &stepped.handover;
    let mut fields = server_fields(handover);
    match stepped.step {
        Ok(Conducted::Waits(_)) => return None,
        Ok(Conducted::Asked(event, moved)) => {
            fields.push(("step", "asked".into()));
            fields.extend(move_fields(event));
            fields.extend(answer_fields(moved));
        }
        Err(fault) => {
            fields.push(("step", "journal_down".into()));
            // once its round has read the server, only the move can fault: the one `next` chose from what it read
            if let Next::Move(event) = next(&handover.authority, handover.reported) {
                fields.extend(move_fields(event));
            }
            fields.extend(fault_fields(fault));
        }
    }
    Some(fields)
}

/// The server as its round read it.
pub(super) fn server_fields(handover: &Handover) -> Vec<(&'static str, Value)> {
    vec![
        ("allocation", handover.allocation.0.as_str().into()),
        ("stage", handover.authority.stage.as_str().into()),
        ("generation", handover.authority.generation.0.into()),
        ("revision", handover.authority.revision.into()),
    ]
}

/// The move by the word the journal records it under (`ops_authority_moves.event`), and what a drain reported.
pub(super) fn move_fields(event: Event) -> Vec<(&'static str, Value)> {
    let mut fields = vec![("move", event.recorded_as().into())];
    if let Event::Drained {
        unknown_effects,
        export,
    } = event
    {
        fields.extend([
            ("unknown_effects", unknown_effects.into()),
            ("export", export.as_str().into()),
        ]);
    }
    fields
}

/// The journal's answer in its door's words (`ops_move`), or the machine's when it refused before the door: where a
/// move took the server, and why a refusal refused.
pub(super) fn answer_fields(moved: AuthorityMoved) -> Vec<(&'static str, Value)> {
    match moved {
        AuthorityMoved::Moved(after) => vec![
            ("answer", "moved".into()),
            ("to", after.stage.as_str().into()),
            ("to_generation", after.generation.0.into()),
            ("to_revision", after.revision.into()),
        ],
        AuthorityMoved::Unmoved(_) => vec![("answer", "unmoved".into())],
        AuthorityMoved::Stale => vec![("answer", "stale".into())],
        AuthorityMoved::Unadopted => vec![("answer", "unadopted".into())],
        AuthorityMoved::Unsettled => vec![("answer", "unsettled".into())],
        AuthorityMoved::ReinstallSent => vec![("answer", "sent".into())],
        AuthorityMoved::ReinstallUnsent => vec![("answer", "unsent".into())],
        AuthorityMoved::HostUnseen => vec![("answer", "unseen".into())],
        AuthorityMoved::Unapplied => vec![("answer", "unapplied".into())],
        AuthorityMoved::Unreported => vec![("answer", "unreported".into())],
        AuthorityMoved::NotItsCallers => vec![("answer", "not_its_callers".into())],
        AuthorityMoved::Refused(refusal) => {
            vec![("answer", "refused".into()), ("refusal", refusal_word(refusal).into())]
        }
    }
}

fn refusal_word(refusal: Refusal) -> &'static str {
    match refusal {
        Refusal::StaleRevision { .. } => "stale_revision",
        Refusal::PastIrreversiblePoint => "past_irreversible_point",
        Refusal::ExportUnsettled => "export_unsettled",
        Refusal::OutOfOrder => "out_of_order",
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::{handover_fields, refusal_word};
    use crate::authority::{Authority, Event, Export, Fact, Refusal, Stage};
    use crate::clock::At;
    use crate::handover::{Awaited, Conducted, HandoverStep, HandoverTick, Waiting};
    use crate::journal::{AuthorityMoved, Handover, JournalFault, Unanswered};
    use crate::program::Log;
    use crate::runner::Stop;
    use crate::state::{AllocationId, Generation};

    const ASKED_AT: Authority = Authority {
        stage: Stage::HandoverRequested,
        generation: Generation(1),
        revision: 1,
    };
    const DRAINING: Authority = Authority {
        stage: Stage::Draining,
        generation: Generation(2),
        revision: 2,
    };

    fn stepped(authority: Authority, reported: Option<Fact>, step: Result<Conducted, JournalFault>) -> HandoverStep {
        HandoverStep {
            handover: Handover {
                allocation: AllocationId("a-1".into()),
                authority,
                reported,
            },
            step,
        }
    }

    fn object(fields: Vec<(&'static str, Value)>) -> Value {
        Value::Object(
            fields
                .into_iter()
                .map(|(name, value)| (name.to_owned(), value))
                .collect(),
        )
    }

    fn line(stepped: &HandoverStep) -> Value {
        object(handover_fields(stepped).unwrap_or_else(|| panic!("no line for {stepped:?}")))
    }

    fn holds(line: &Value, expected: &Value) {
        for (field, value) in expected.as_object().into_iter().flatten() {
            assert_eq!(line.get(field).unwrap_or(&Value::Null), value, "{line}: {field}");
        }
    }

    /// Every answer, in the words an operator searches the log for.
    #[test]
    fn names_every_answer_in_the_words_of_the_journals_door_and_of_the_machine() {
        let cases = [
            (
                AuthorityMoved::Moved(DRAINING),
                json!({"answer": "moved", "to": "draining", "to_generation": 2, "to_revision": 2, "refusal": null}),
            ),
            (
                AuthorityMoved::Unmoved(ASKED_AT),
                json!({"answer": "unmoved", "to": null}),
            ),
            (AuthorityMoved::Stale, json!({"answer": "stale", "to": null})),
            (AuthorityMoved::Unadopted, json!({"answer": "unadopted"})),
            (AuthorityMoved::Unsettled, json!({"answer": "unsettled"})),
            (AuthorityMoved::ReinstallSent, json!({"answer": "sent"})),
            (AuthorityMoved::ReinstallUnsent, json!({"answer": "unsent"})),
            (AuthorityMoved::HostUnseen, json!({"answer": "unseen"})),
            (AuthorityMoved::Unapplied, json!({"answer": "unapplied"})),
            (AuthorityMoved::Unreported, json!({"answer": "unreported"})),
            (AuthorityMoved::NotItsCallers, json!({"answer": "not_its_callers"})),
            (
                AuthorityMoved::Refused(Refusal::OutOfOrder),
                json!({"answer": "refused", "refusal": "out_of_order", "to": null}),
            ),
        ];
        for (answer, expected) in cases {
            let line = line(&stepped(
                ASKED_AT,
                Some(Fact::IntakeFrozen),
                Ok(Conducted::Asked(Event::IntakeFrozen, answer)),
            ));
            holds(
                &line,
                &json!({"allocation": "a-1", "stage": "handover_requested", "generation": 1, "revision": 1,
                        "step": "asked", "move": "intake_frozen", "unknown_effects": null, "export": null}),
            );
            holds(&line, &expected);
        }
    }

    #[test]
    fn names_every_refusal_of_the_machine() {
        let words = [
            (Refusal::StaleRevision { current: 3 }, "stale_revision"),
            (Refusal::PastIrreversiblePoint, "past_irreversible_point"),
            (Refusal::ExportUnsettled, "export_unsettled"),
            (Refusal::OutOfOrder, "out_of_order"),
        ];
        for (refusal, word) in words {
            assert_eq!(refusal_word(refusal), word, "{refusal:?}");
        }
    }

    #[test]
    fn names_a_drain_by_what_it_left() {
        for (export, word) in [
            (Export::Verified, "verified"),
            (Export::Waived, "waived"),
            (Export::Missing, "missing"),
        ] {
            let drained = Event::Drained {
                unknown_effects: 2,
                export,
            };
            let line = line(&stepped(
                DRAINING,
                None,
                Ok(Conducted::Asked(drained, AuthorityMoved::Unreported)),
            ));
            holds(
                &line,
                &json!({"stage": "draining", "move": "drained", "unknown_effects": 2, "export": word}),
            );
        }
    }

    /// Only the move can fault once the round has read the server, so its line names the move the journal did not
    /// answer, and why.
    #[test]
    fn names_the_move_a_journal_did_not_answer_and_why() {
        let fact = Fact::Drained {
            unknown_effects: 0,
            export: Export::Waived,
        };
        let line = line(&stepped(
            DRAINING,
            Some(fact),
            Err(JournalFault::Unavailable(Unanswered::Lost)),
        ));
        holds(
            &line,
            &json!({"step": "journal_down", "move": "drained", "unknown_effects": 0, "export": "waived",
                    "fault": "unavailable", "why": "lost", "sqlstate": null, "answer": null}),
        );
    }

    #[test]
    fn writes_no_line_for_a_server_that_waits() {
        let waits = stepped(ASKED_AT, None, Ok(Conducted::Waits(Waiting::Product(Awaited::Freeze))));
        let mut out = Vec::new();
        Log::new(&mut out)
            .handover(At::from_ms(6), &waits)
            .unwrap_or_else(|e| panic!("{e}"));
        assert!(out.is_empty(), "{}", String::from_utf8_lossy(&out));
    }

    fn round(tick: &HandoverTick) -> Option<Value> {
        let mut out = Vec::new();
        Log::new(&mut out)
            .handovers(At::from_ms(6), tick)
            .unwrap_or_else(|e| panic!("{e}"));
        (!out.is_empty()).then(|| serde_json::from_slice(&out).unwrap_or_else(|e| panic!("{e}")))
    }

    #[test]
    fn writes_a_round_only_when_it_read_a_server_or_stopped_short() {
        let quiet = HandoverTick {
            steps: Vec::new(),
            listed: 0,
            cut: false,
            stop: None,
        };
        assert_eq!(round(&quiet), None);

        let unread = HandoverTick {
            stop: Some(Stop::ListUnread(JournalFault::Unavailable(Unanswered::Connect))),
            ..quiet.clone()
        };
        let line = round(&unread).unwrap_or_else(|| panic!("no line for an unread list"));
        holds(
            &line,
            &json!({"event": "handovers", "listed": 0, "steps": 0, "stop": "list_unread", "fault": "unavailable",
                    "why": "connect", "at": 6}),
        );
    }

    #[test]
    fn counts_what_a_round_asked_and_moved() {
        let drained = Event::Drained {
            unknown_effects: 0,
            export: Export::Verified,
        };
        let tick = HandoverTick {
            steps: vec![
                stepped(
                    ASKED_AT,
                    Some(Fact::IntakeFrozen),
                    Ok(Conducted::Asked(Event::IntakeFrozen, AuthorityMoved::Moved(DRAINING))),
                ),
                stepped(ASKED_AT, None, Ok(Conducted::Waits(Waiting::Product(Awaited::Freeze)))),
                stepped(DRAINING, None, Ok(Conducted::Asked(drained, AuthorityMoved::Unsettled))),
                stepped(
                    ASKED_AT,
                    Some(Fact::IntakeFrozen),
                    Err(JournalFault::Unavailable(Unanswered::Lost)),
                ),
            ],
            listed: 7,
            cut: true,
            stop: Some(Stop::Interrupted),
        };
        let line = round(&tick).unwrap_or_else(|| panic!("no line"));
        holds(
            &line,
            &json!({"listed": 7, "steps": 4, "asked": 2, "moved": 1, "cut": true, "stop": "interrupted",
                    "fault": null}),
        );
    }
}
