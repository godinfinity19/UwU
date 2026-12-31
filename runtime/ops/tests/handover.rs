//! A handover as Rust Ops conducts it (ADR-198, `NewVisionRust/MASTER-PLAN.md` §6 and §12, sequence G): the planner
//! against every stage and every fact the product can report, written out by hand apart from the code it checks, then
//! one step at a time on the memory journal, the product's reports written as its door writes them, and last a
//! simulation of six hundred seeded handovers whose actors take turns in the order each seed draws.

use uwu_ops::{
    apply, conduct, next, AllocationId, Authorities, Authority, AuthorityMoved, Awaited, CommandKind, Conducted,
    Cursor, Event, Export, Fact, Generation, Holder, Intent, Journal, ManualClock, MemoryJournal, Next, ProviderRef,
    ReportWritten, Reports, Reservation, Settle, SplitMix64, Stage, Ticket, Waiting, ATTEMPTS,
};

const STAGES: [Stage; 14] = [
    Stage::Managed,
    Stage::HandoverRequested,
    Stage::Draining,
    Stage::Sealed,
    Stage::CustomerSetup,
    Stage::SelfManaged,
    Stage::RestoreApproved,
    Stage::Rebuilding,
    Stage::Verifying,
    Stage::ReadyPaused,
    Stage::NeedsReview(Cursor::Draining),
    Stage::NeedsReview(Cursor::CustomerSetup),
    Stage::NeedsReview(Cursor::Rebuilding),
    Stage::NeedsReview(Cursor::Verifying),
];

const fn drained(unknown_effects: u32, export: Export) -> Fact {
    Fact::Drained {
        unknown_effects,
        export,
    }
}

/// Nothing reported, and every fact the product's door takes: a drain with and without unknown effects, under each
/// export, and a person's review of what one left.
const REPORTS: [Option<Fact>; 9] = [
    None,
    Some(Fact::IntakeFrozen),
    Some(drained(0, Export::Verified)),
    Some(drained(0, Export::Waived)),
    Some(drained(0, Export::Missing)),
    Some(drained(2, Export::Verified)),
    Some(drained(2, Export::Waived)),
    Some(drained(2, Export::Missing)),
    Some(Fact::Reviewed),
];

fn at(stage: Stage) -> Authority {
    Authority {
        stage,
        generation: Generation(3),
        revision: 7,
    }
}

/// The plan's next step, written by hand: what Rust Ops sends, or on whom the server waits.
fn expected(stage: Stage, reported: Option<Fact>) -> Next {
    match (stage, reported) {
        (Stage::HandoverRequested, Some(Fact::IntakeFrozen)) => Next::Move(Event::IntakeFrozen),
        (Stage::HandoverRequested, _) => Next::Wait(Waiting::Product(Awaited::Freeze)),
        (
            Stage::Draining,
            Some(Fact::Drained {
                unknown_effects: 0,
                export: Export::Missing,
            }),
        ) => Next::Wait(Waiting::Product(Awaited::Export)),
        (
            Stage::Draining,
            Some(Fact::Drained {
                unknown_effects,
                export,
            }),
        ) => Next::Move(Event::Drained {
            unknown_effects,
            export,
        }),
        (Stage::Draining, _) => Next::Wait(Waiting::Product(Awaited::Drain)),
        (Stage::Managed | Stage::SelfManaged | Stage::ReadyPaused, _) => Next::Wait(Waiting::Owner),
        (Stage::NeedsReview(Cursor::Draining), Some(Fact::Reviewed)) => Next::Move(Event::ResumeFromReview),
        (Stage::NeedsReview(Cursor::Draining), _) => Next::Wait(Waiting::Product(Awaited::Review)),
        (Stage::NeedsReview(_), _) => Next::Wait(Waiting::Person),
        (Stage::RestoreApproved | Stage::Rebuilding | Stage::Verifying, _) => Next::Wait(Waiting::Return),
        (Stage::Sealed | Stage::CustomerSetup, _) => Next::Wait(Waiting::Unconducted),
    }
}

#[test]
fn chooses_every_next_step_as_the_plan_written_by_hand_does() {
    for stage in STAGES {
        for reported in REPORTS {
            assert_eq!(
                next(&at(stage), reported),
                expected(stage, reported),
                "{stage:?} with {reported:?}"
            );
        }
    }
}

/// Every move the planner chooses, with the stage it leads to.
fn chosen_moves() -> Vec<(Stage, Option<Fact>, Event, Stage)> {
    let mut moves = Vec::new();
    for stage in STAGES {
        for reported in REPORTS {
            if let Next::Move(event) = next(&at(stage), reported) {
                let Ok(after) = apply(&at(stage), 7, event) else {
                    panic!("{event:?} from {stage:?} with {reported:?}: the machine refuses it");
                };
                moves.push((stage, reported, event, after.stage));
            }
        }
    }
    moves
}

#[test]
fn never_chooses_a_move_the_machine_refuses() {
    // a drain that left nothing unknown and has no export yet waits for one
    assert_eq!(
        chosen_moves().len(),
        7,
        "the freeze, five of the six drains the product can report, and the review of a drain"
    );
}

#[test]
fn seals_only_on_a_drain_reported_with_nothing_unknown_and_the_export_verified_or_waived() {
    for (stage, reported, event, after) in chosen_moves() {
        if after == Stage::Sealed {
            assert!(
                matches!(
                    reported,
                    Some(Fact::Drained {
                        unknown_effects: 0,
                        export: Export::Verified | Export::Waived
                    })
                ),
                "{event:?} from {stage:?} sealed on {reported:?}"
            );
        }
    }
}

/// The owner's asks, a cancel, the company's access revoked and a resume are never the planner's: it takes a server
/// only as far as the seal, or to a person.
#[test]
fn moves_a_server_only_forward_through_the_takeover_and_never_past_the_seal() {
    for (stage, reported, event, after) in chosen_moves() {
        assert!(
            matches!(
                after,
                Stage::Draining | Stage::Sealed | Stage::NeedsReview(Cursor::Draining)
            ),
            "{event:?} from {stage:?} with {reported:?} leads to {after:?}"
        );
    }
}

/// The memory journal with one server adopted, and the product and the owner as the steps a test takes.
struct Handover {
    journal: MemoryJournal,
    server: AllocationId,
}

impl Handover {
    fn adopted() -> Handover {
        let mut journal = MemoryJournal::new(ManualClock::starting_at(1_000_000));
        let server = AllocationId("server-001".into());
        journal.adopt(&server);
        Handover { journal, server }
    }

    fn authority(&mut self) -> Authority {
        let Ok(Some(authority)) = self.journal.authority(&self.server) else {
            panic!("the server left the journal");
        };
        authority
    }

    /// The owner's ask, through their own door.
    fn owner(&mut self, event: Event) -> Authority {
        let seen = self.authority().revision;
        let AuthorityMoved::Moved(after) = self.journal.person_moves(&self.server, seen, event) else {
            panic!("{event:?} did not move");
        };
        after
    }

    /// The product's report, against the revision it reads.
    fn product(&mut self, fact: Fact) {
        let seen = self.authority().revision;
        assert_eq!(self.journal.report(&self.server, seen, fact), ReportWritten::Written);
    }

    fn conduct(&mut self) -> Conducted {
        let Ok(Some(conducted)) = conduct(&mut self.journal, &self.server) else {
            panic!("the server left the journal");
        };
        conducted
    }
}

#[test]
fn conducts_a_handover_from_its_ask_to_the_seal_on_the_products_reports() {
    let mut handover = Handover::adopted();
    handover.owner(Event::RequestHandover);
    assert_eq!(handover.conduct(), Conducted::Waits(Waiting::Product(Awaited::Freeze)));
    handover.product(Fact::IntakeFrozen);
    let draining = Authority {
        stage: Stage::Draining,
        generation: Generation(2),
        revision: 2,
    };
    assert_eq!(
        handover.conduct(),
        Conducted::Asked(Event::IntakeFrozen, AuthorityMoved::Moved(draining))
    );
    assert_eq!(handover.conduct(), Conducted::Waits(Waiting::Product(Awaited::Drain)));
    handover.product(drained(0, Export::Missing));
    assert_eq!(handover.conduct(), Conducted::Waits(Waiting::Product(Awaited::Export)));
    handover.product(drained(0, Export::Verified));
    let sealed = Authority {
        stage: Stage::Sealed,
        generation: Generation(2),
        revision: 3,
    };
    assert_eq!(
        handover.conduct(),
        Conducted::Asked(drained_event(0, Export::Verified), AuthorityMoved::Moved(sealed))
    );
    assert_eq!(handover.conduct(), Conducted::Waits(Waiting::Unconducted));
    assert_eq!(handover.authority(), sealed);
}

const fn drained_event(unknown_effects: u32, export: Export) -> Event {
    Event::Drained {
        unknown_effects,
        export,
    }
}

#[test]
fn sends_a_drain_that_left_an_effect_unknown_to_a_person_and_drains_again_on_their_word() {
    let mut handover = Handover::adopted();
    handover.owner(Event::RequestHandover);
    handover.product(Fact::IntakeFrozen);
    handover.conduct();
    handover.product(drained(1, Export::Missing));
    let Conducted::Asked(_, AuthorityMoved::Moved(after)) = handover.conduct() else {
        panic!("the drain did not move");
    };
    assert_eq!(after.stage, Stage::NeedsReview(Cursor::Draining));
    assert_eq!(handover.conduct(), Conducted::Waits(Waiting::Product(Awaited::Review)));
    handover.product(Fact::Reviewed);
    let again = Authority {
        stage: Stage::Draining,
        generation: after.generation,
        revision: after.revision + 1,
    };
    assert_eq!(
        handover.conduct(),
        Conducted::Asked(Event::ResumeFromReview, AuthorityMoved::Moved(again))
    );
    // the drain counts again: nothing it said before the review stands at the new revision
    assert_eq!(handover.conduct(), Conducted::Waits(Waiting::Product(Awaited::Drain)));
}

#[test]
fn waits_for_its_own_command_in_flight_and_seals_once_it_settles() {
    let mut handover = Handover::adopted();
    handover.owner(Event::RequestHandover);
    handover.product(Fact::IntakeFrozen);
    handover.conduct();
    let intent = Intent {
        allocation: handover.server.clone(),
        generation: Generation(2),
        kind: CommandKind::Cancel,
        attempt: 1,
    };
    let Ok(Reservation::Reserved(ticket)) = handover.journal.reserve(&intent, &Holder("ops-test".into()), 60_000)
    else {
        panic!("the cancel was not reserved");
    };
    handover.product(drained(0, Export::Waived));
    assert_eq!(
        handover.conduct(),
        Conducted::Asked(drained_event(0, Export::Waived), AuthorityMoved::Unsettled)
    );
    assert_eq!(handover.authority().stage, Stage::Draining);
    assert_eq!(
        handover
            .journal
            .settle(ticket, Settle::Accepted(ProviderRef("9002".into()))),
        Ok(true)
    );
    let Conducted::Asked(_, AuthorityMoved::Moved(after)) = handover.conduct() else {
        panic!("the seal did not move once the command settled");
    };
    assert_eq!(after.stage, Stage::Sealed);
}

#[test]
fn moves_on_no_report_made_at_another_revision() {
    let mut handover = Handover::adopted();
    handover.owner(Event::RequestHandover);
    handover.product(Fact::IntakeFrozen);
    handover.conduct();
    handover.owner(Event::Cancel);
    handover.owner(Event::RequestHandover);
    assert_eq!(handover.conduct(), Conducted::Waits(Waiting::Product(Awaited::Freeze)));
    assert_eq!(handover.authority().stage, Stage::HandoverRequested);
}

#[test]
fn answers_nothing_for_a_server_not_in_the_journal() {
    let mut journal = MemoryJournal::new(ManualClock::starting_at(1_000_000));
    assert_eq!(
        conduct(&mut journal, &AllocationId("server-not-adopted".into())),
        Ok(None)
    );
}

/// The seeds the simulation runs, each a handover of its own, and the most steps one takes.
const SEEDS: u64 = 600;
const STEPS: usize = 160;

/// A command Rust Ops reserved and has not seen settle: one of the journal's open intents, as its one controller knows
/// them.
struct Open {
    ticket: Ticket,
    kind: CommandKind,
    unknown: bool,
}

/// How often each path was taken over every seed, so a generator that stopped reaching a path fails here instead of
/// passing on nothing.
#[derive(Default)]
struct Reached {
    seals: u32,
    handed_over: u32,
    reviews: u32,
    resumed: u32,
    held: u32,
    stale_reports: u32,
    retired_refused: u32,
    cancels: u32,
}

/// One handover with its actors taking turns in the order a seed draws: Rust Ops conducting, the product reporting from
/// what it read (sometimes long before), the owner asking from what it read, and Rust Ops' commands reserved, settled
/// or left unknown. Every rule is checked as it is met.
struct Simulation {
    seed: u64,
    rng: SplitMix64,
    handover: Handover,
    open: Vec<Open>,
    /// What the product and the owner last read: each acts on it, and a late one is told the server moved.
    product_read: Authority,
    owner_read: Authority,
    /// Generations a move retired: a command reserved under one is never sent.
    retired: Vec<Generation>,
    /// Every attempt reserved so far, and the kinds of command a provider accepted: the journal answers from both.
    reserved: Vec<(Generation, CommandKind, u32)>,
    accepted: Vec<CommandKind>,
}

impl Simulation {
    fn new(seed: u64) -> Simulation {
        let mut handover = Handover::adopted();
        let read = handover.authority();
        Simulation {
            seed,
            rng: SplitMix64::new(seed),
            handover,
            open: Vec::new(),
            product_read: read,
            owner_read: read,
            retired: Vec::new(),
            reserved: Vec::new(),
            accepted: Vec::new(),
        }
    }

    fn run(mut self, reached: &mut Reached) {
        for _ in 0..STEPS {
            match self.rng.below(8) {
                0..=2 => self.conduct(reached),
                3 => self.product(reached),
                4 => self.owner(reached),
                5 => self.reserve(reached),
                _ => self.settle(),
            }
            if self.handover.authority().stage == Stage::CustomerSetup {
                reached.handed_over += 1;
                let seen = self.handover.authority().revision;
                let cancel = self
                    .handover
                    .journal
                    .person_moves(&self.handover.server, seen, Event::Cancel);
                assert!(
                    matches!(cancel, AuthorityMoved::Refused(_)),
                    "seed {}: a cancel past the irreversible point answered {cancel:?}",
                    self.seed
                );
                return;
            }
        }
    }

    /// Rust Ops' step: the planner's ask, then, at a sealed server, the revocation of the company's access that comes
    /// next (G2, not conducted yet), which the journal holds while a command is open.
    fn conduct(&mut self, reached: &mut Reached) {
        let before = self.handover.authority();
        match self.handover.conduct() {
            Conducted::Asked(event, AuthorityMoved::Moved(after)) => self.moved(before, event, after, reached),
            Conducted::Asked(_, AuthorityMoved::Unsettled) => {
                assert!(!self.open.is_empty(), "seed {}: held with no command open", self.seed);
                reached.held += 1;
            }
            Conducted::Asked(event, answer) => {
                panic!("seed {}: {event:?} from {before:?} answered {answer:?}", self.seed)
            }
            Conducted::Waits(_) if before.stage == Stage::Sealed => {
                let revoked =
                    self.handover
                        .journal
                        .move_authority(&self.handover.server, before.revision, Event::AccessRevoked);
                match revoked {
                    Ok(AuthorityMoved::Moved(_)) => {
                        assert!(
                            self.open.is_empty(),
                            "seed {}: handed over with a command open",
                            self.seed
                        );
                        self.retired.push(before.generation);
                    }
                    Ok(AuthorityMoved::Unsettled) => {
                        assert!(!self.open.is_empty(), "seed {}: held with no command open", self.seed);
                        reached.held += 1;
                    }
                    other => panic!("seed {}: the revocation answered {other:?}", self.seed),
                }
            }
            Conducted::Waits(_) => {}
        }
    }

    /// A move the planner asked for stood on the product's report at the revision it left.
    fn moved(&mut self, before: Authority, event: Event, after: Authority, reached: &mut Reached) {
        let reported = self.handover.journal.reported(&self.handover.server, before.revision);
        let Ok(reported) = reported else {
            panic!("seed {}: the report could not be read", self.seed);
        };
        match after.stage {
            Stage::Draining if before.stage == Stage::NeedsReview(Cursor::Draining) => {
                assert_eq!(reported, Some(Fact::Reviewed), "seed {}: resumed unreviewed", self.seed);
                reached.resumed += 1;
            }
            Stage::Draining => {
                assert_eq!(
                    reported,
                    Some(Fact::IntakeFrozen),
                    "seed {}: frozen unreported",
                    self.seed
                );
                self.retired.push(before.generation);
            }
            Stage::Sealed => {
                assert!(
                    matches!(
                        reported,
                        Some(Fact::Drained {
                            unknown_effects: 0,
                            export: Export::Verified | Export::Waived
                        })
                    ),
                    "seed {}: sealed on {reported:?}",
                    self.seed
                );
                assert!(self.open.is_empty(), "seed {}: sealed with a command open", self.seed);
                reached.seals += 1;
            }
            Stage::NeedsReview(Cursor::Draining) => {
                assert!(
                    matches!(
                        reported,
                        Some(Fact::Drained {
                            unknown_effects: 1..,
                            ..
                        })
                    ),
                    "seed {}: reviewed on {reported:?}",
                    self.seed
                );
                reached.reviews += 1;
            }
            stage => panic!("seed {}: {event:?} took the server to {stage:?}", self.seed),
        }
    }

    /// The product's step, a person's review among them: it reads the server now, or reports from what it read before,
    /// the fact the stage it read awaits. However late, it is told the server moved, never refused.
    fn product(&mut self, reached: &mut Reached) {
        if self.rng.chance(600) {
            self.product_read = self.handover.authority();
        }
        let read = self.product_read;
        let fact = match read.stage {
            Stage::HandoverRequested => Fact::IntakeFrozen,
            Stage::Draining => Fact::Drained {
                unknown_effects: u32::try_from(self.rng.below(3)).unwrap_or(0) * u32::from(self.rng.chance(300)),
                export: [Export::Verified, Export::Waived, Export::Missing][self.pick(3)],
            },
            Stage::NeedsReview(Cursor::Draining) => Fact::Reviewed,
            _ => return,
        };
        let current = self.handover.authority().revision;
        let written = self.handover.journal.report(&self.handover.server, read.revision, fact);
        if read.revision == current {
            assert_eq!(
                written,
                ReportWritten::Written,
                "seed {}: {fact:?} at {read:?}",
                self.seed
            );
        } else {
            assert_eq!(
                written,
                ReportWritten::Stale,
                "seed {}: {fact:?} at {read:?}",
                self.seed
            );
            reached.stale_reports += 1;
        }
    }

    /// The owner's step: a handover asked, or cancelled before the irreversible point, from what the owner read; a late
    /// one is told the server moved.
    fn owner(&mut self, reached: &mut Reached) {
        if self.rng.chance(700) {
            self.owner_read = self.handover.authority();
        }
        let read = self.owner_read;
        let event = match read.stage {
            Stage::Managed => Event::RequestHandover,
            Stage::HandoverRequested | Stage::Draining | Stage::Sealed if self.rng.chance(250) => Event::Cancel,
            Stage::NeedsReview(Cursor::Draining) if self.rng.chance(300) => Event::Cancel,
            _ => return,
        };
        let current = self.handover.authority();
        let answer = self
            .handover
            .journal
            .person_moves(&self.handover.server, read.revision, event);
        match answer {
            AuthorityMoved::Moved(after) => {
                assert_eq!(
                    read.revision, current.revision,
                    "seed {}: moved from a late read",
                    self.seed
                );
                if after.generation != current.generation {
                    self.retired.push(current.generation);
                }
                if event == Event::Cancel {
                    reached.cancels += 1;
                }
            }
            AuthorityMoved::Stale => {
                assert_ne!(
                    read.revision, current.revision,
                    "seed {}: stale on a fresh read",
                    self.seed
                )
            }
            other => panic!(
                "seed {}: the owner's {event:?} from {read:?} answered {other:?}",
                self.seed
            ),
        }
    }

    /// Rust Ops reserves a command under the generation it read, or one a move retired since: that one never is.
    fn reserve(&mut self, reached: &mut Reached) {
        let current = self.handover.authority().generation;
        let retired = !self.retired.is_empty() && self.rng.chance(300);
        let generation = if retired {
            let index = self.pick(self.retired.len());
            self.retired[index]
        } else {
            current
        };
        let kind = if self.rng.chance(500) {
            CommandKind::Cancel
        } else {
            CommandKind::Create
        };
        // an attempt the same command took before under this generation is answered `Taken`
        let attempt = u32::try_from(1 + self.rng.below(u64::from(*ATTEMPTS.end()))).unwrap_or(1);
        let intent = Intent {
            allocation: self.handover.server.clone(),
            generation,
            kind,
            attempt,
        };
        let before = self.reserved.contains(&(generation, kind, attempt));
        let answer = self
            .handover
            .journal
            .reserve(&intent, &Holder("ops-sim".into()), 60_000);
        match answer {
            Ok(Reservation::Reserved(ticket)) => {
                assert_eq!(generation, current, "seed {}: reserved under {generation:?}", self.seed);
                assert!(
                    self.open.is_empty() && !before,
                    "seed {}: reserved beside another",
                    self.seed
                );
                self.reserved.push((generation, kind, attempt));
                self.open.push(Open {
                    ticket,
                    kind,
                    unknown: false,
                });
            }
            Ok(Reservation::Stale) => {
                assert_ne!(
                    generation, current,
                    "seed {}: stale under the current generation",
                    self.seed
                );
                reached.retired_refused += 1;
            }
            Ok(Reservation::Taken) => assert!(before, "seed {}: taken by nobody", self.seed),
            Ok(Reservation::Busy) => assert!(!self.open.is_empty(), "seed {}: busy with nothing open", self.seed),
            Ok(Reservation::Done) => assert!(self.accepted.contains(&kind), "seed {}: done before", self.seed),
            other => panic!("seed {}: a reservation answered {other:?}", self.seed),
        }
    }

    /// A command settles: taken, refused, given back as never sent, or left unknown until a lookup says how it ended.
    fn settle(&mut self) {
        if self.open.is_empty() {
            return;
        }
        let index = self.pick(self.open.len());
        let open = &self.open[index];
        let outcome = match self.rng.below(4) {
            0 if !open.unknown => Settle::Unknown,
            1 => Settle::Accepted(ProviderRef("order-sim".into())),
            2 => Settle::TurnedDown,
            _ => Settle::Refused,
        };
        let unknown = outcome == Settle::Unknown;
        if matches!(outcome, Settle::Accepted(_)) {
            self.accepted.push(open.kind);
        }
        if outcome == Settle::TurnedDown {
            // its number is free again, and it was the last one reserved
            self.reserved.pop();
        }
        assert_eq!(
            self.handover.journal.settle(open.ticket, outcome),
            Ok(true),
            "seed {}: an open command did not settle",
            self.seed
        );
        if unknown {
            self.open[index].unknown = true;
        } else {
            self.open.swap_remove(index);
        }
    }

    fn pick(&mut self, n: usize) -> usize {
        usize::try_from(self.rng.below(u64::try_from(n).unwrap_or(u64::MAX))).unwrap_or(0)
    }
}

#[test]
fn hands_a_server_over_only_on_the_products_reports_and_settled_commands_whatever_order_its_actors_take() {
    let mut reached = Reached::default();
    for seed in 0..SEEDS {
        Simulation::new(seed).run(&mut reached);
    }
    let paths = [
        ("seals", reached.seals),
        ("handed over", reached.handed_over),
        ("reviews", reached.reviews),
        ("drained again after a review", reached.resumed),
        ("held for a command", reached.held),
        ("stale reports", reached.stale_reports),
        ("retired reservations refused", reached.retired_refused),
        ("cancels", reached.cancels),
    ];
    for (path, times) in paths {
        assert!(times >= 100, "{path}: reached {times} times in {SEEDS} seeds");
    }
}
