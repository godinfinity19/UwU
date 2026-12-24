//! The conductor (ADR-198, amended): every server whose handover waits on the product, read as one list with the
//! product's reports a page at a time, and stepped once a round on the memory journal. A journal that faults is a
//! wrapper that turns chosen calls into faults.

mod persons;

use std::collections::HashSet;
use std::ops::ControlFlow;

use persons::Persons;
use uwu_ops::{
    AllocationId, Authorities, Authority, AuthorityMoved, Awaited, Conducted, Conductor, Event, Export, Fact,
    Generation, Handover, HandoverStep, HandoverTick, Handovers, JournalFault, ManualClock, MemoryJournal, Stage, Stop,
    Unanswered, Waiting,
};

const LOST: JournalFault = JournalFault::Unavailable(Unanswered::Lost);

fn journal() -> MemoryJournal {
    MemoryJournal::new(ManualClock::starting_at(1_000_000))
}

fn authority_of<S: Authorities>(store: &mut S, server: &AllocationId) -> Authority {
    let Ok(Some(authority)) = store.authority(server) else {
        panic!("{server:?} is not in the journal");
    };
    authority
}

/// The server moved on by `event`, by whoever's move it is.
fn moved(journal: &mut MemoryJournal, server: &AllocationId, event: Event) -> Authority {
    let seen = authority_of(journal, server).revision;
    let Ok(AuthorityMoved::Moved(after)) = journal.moved_by_its_own(server, seen, event) else {
        panic!("{event:?} did not move {server:?}");
    };
    after
}

/// The product's report, against the revision it reads.
fn product(journal: &mut MemoryJournal, server: &AllocationId, fact: Fact) {
    let seen = authority_of(journal, server).revision;
    assert_eq!(
        journal.report(server, seen, fact),
        uwu_ops::ReportWritten::Written,
        "{fact:?} for {server:?}"
    );
}

/// A server adopted under `name`, its handover asked.
fn asked(journal: &mut MemoryJournal, name: &str) -> AllocationId {
    let server = AllocationId(name.into());
    journal.adopt(&server);
    moved(journal, &server, Event::RequestHandover);
    server
}

/// Servers `server-1` to `server-<count>`, each asked and its intake reported frozen: a step on each sends a move.
fn frozen(journal: &mut MemoryJournal, count: usize) -> Vec<AllocationId> {
    (1..=count)
        .map(|n| {
            let server = asked(journal, &format!("server-{n}"));
            product(journal, &server, Fact::IntakeFrozen);
            server
        })
        .collect()
}

fn conductor(page: usize) -> Conductor {
    Conductor::new(page).unwrap_or_else(|pace| panic!("{pace:?}"))
}

fn round<S: Handovers + Authorities>(conductor: &mut Conductor, store: &mut S) -> HandoverTick {
    conductor.tick(store, |_| ControlFlow::Continue(()))
}

/// The servers a round stepped, by name, in the order it stepped them.
fn stepped(tick: &HandoverTick) -> Vec<&str> {
    tick.steps
        .iter()
        .map(|step| step.handover.allocation.0.as_str())
        .collect()
}

#[test]
fn steps_once_a_round_every_server_whose_handover_waits_on_the_product() {
    let mut journal = journal();
    let frozen = asked(&mut journal, "server-1");
    product(&mut journal, &frozen, Fact::IntakeFrozen);
    let waiting = asked(&mut journal, "server-2");
    journal.adopt(&AllocationId("server-3".into()));
    let sealed = asked(&mut journal, "server-4");
    product(&mut journal, &sealed, Fact::IntakeFrozen);
    moved(&mut journal, &sealed, Event::IntakeFrozen);
    product(
        &mut journal,
        &sealed,
        Fact::Drained {
            unknown_effects: 0,
            export: Export::Waived,
        },
    );
    let draining = authority_of(&mut journal, &sealed);
    let drain = Event::Drained {
        unknown_effects: 0,
        export: Export::Waived,
    };
    let Ok(AuthorityMoved::Moved(_)) = journal.move_authority(&sealed, draining.revision, drain) else {
        panic!("server-4 did not seal");
    };

    let tick = round(&mut conductor(100), &mut journal);

    let asked_at = Authority {
        stage: Stage::HandoverRequested,
        generation: Generation(1),
        revision: 1,
    };
    let draining = Authority {
        stage: Stage::Draining,
        generation: Generation(2),
        revision: 2,
    };
    assert_eq!(
        tick,
        HandoverTick {
            steps: vec![
                HandoverStep {
                    handover: Handover {
                        allocation: frozen.clone(),
                        authority: asked_at,
                        reported: Some(Fact::IntakeFrozen),
                    },
                    step: Ok(Conducted::Asked(Event::IntakeFrozen, AuthorityMoved::Moved(draining))),
                },
                HandoverStep {
                    handover: Handover {
                        allocation: waiting,
                        authority: asked_at,
                        reported: None,
                    },
                    step: Ok(Conducted::Waits(Waiting::Product(Awaited::Freeze))),
                },
            ],
            listed: 2,
            cut: false,
            stop: None,
        }
    );
    assert_eq!(authority_of(&mut journal, &frozen), draining);
}

/// Five servers, two a round: each round takes the next two after the last it stepped, on past the end of the list and
/// from its start, so every server is stepped within as many rounds as the list holds pages.
#[test]
fn reads_a_list_longer_than_a_page_a_page_a_round_each_from_where_the_last_stopped() {
    let mut journal = journal();
    for n in 1..=5 {
        asked(&mut journal, &format!("server-{n}"));
    }
    let mut conductor = conductor(2);
    let rounds: Vec<(Vec<String>, usize, bool)> = (0..5)
        .map(|_| {
            let tick = round(&mut conductor, &mut journal);
            let names = stepped(&tick).into_iter().map(str::to_owned).collect();
            (names, tick.listed, tick.cut)
        })
        .collect();
    let expected = [
        ["server-1", "server-2"],
        ["server-3", "server-4"],
        ["server-5", "server-1"],
        ["server-2", "server-3"],
        ["server-4", "server-5"],
    ];
    for (round, (names, listed, cut)) in rounds.iter().enumerate() {
        assert_eq!(names, &expected[round], "round {round}");
        assert_eq!((*listed, *cut), (2, true), "round {round}");
    }
}

#[test]
fn reads_the_whole_list_from_its_start_each_round_while_it_fits_a_page() {
    let mut journal = journal();
    for n in 1..=3 {
        asked(&mut journal, &format!("server-{n}"));
    }
    let mut conductor = conductor(3);
    for _ in 0..2 {
        let tick = round(&mut conductor, &mut journal);
        assert_eq!(stepped(&tick), ["server-1", "server-2", "server-3"]);
        assert_eq!((tick.listed, tick.cut, tick.stop), (3, false, None));
    }
}

/// The memory journal, with the calls a test chooses turned into faults: the list, or the moves of some servers.
struct Faulty {
    journal: MemoryJournal,
    list_fails: bool,
    moves_fail: HashSet<AllocationId>,
}

impl Faulty {
    fn new(journal: MemoryJournal) -> Faulty {
        Faulty {
            journal,
            list_fails: false,
            moves_fail: HashSet::new(),
        }
    }
}

impl Handovers for Faulty {
    fn handovers(
        &mut self,
        stages: &[Stage],
        after: Option<&AllocationId>,
        limit: usize,
    ) -> Result<Vec<Handover>, JournalFault> {
        if self.list_fails {
            return Err(LOST);
        }
        self.journal.handovers(stages, after, limit)
    }
}

impl Authorities for Faulty {
    fn authority(&mut self, allocation: &AllocationId) -> Result<Option<Authority>, JournalFault> {
        self.journal.authority(allocation)
    }

    fn move_authority(
        &mut self,
        allocation: &AllocationId,
        seen: u64,
        event: Event,
    ) -> Result<AuthorityMoved, JournalFault> {
        if self.moves_fail.contains(allocation) {
            return Err(LOST);
        }
        self.journal.move_authority(allocation, seen, event)
    }
}

/// Three faults in a row mean the journal is down, not one server's call: the round ends, and the next reads on after
/// the last server it stepped, so the servers it did not reach go first.
#[test]
fn ends_a_round_at_three_faults_in_a_row_and_reads_on_from_there_the_next() {
    let mut journal = journal();
    let servers = frozen(&mut journal, 5);
    let mut store = Faulty::new(journal);
    store.moves_fail = servers[..3].iter().cloned().collect();
    let mut conductor = conductor(100);

    let tick = round(&mut conductor, &mut store);

    assert_eq!(stepped(&tick), ["server-1", "server-2", "server-3"]);
    assert!(tick.steps.iter().all(|step| step.step == Err(LOST)), "{tick:?}");
    assert_eq!((tick.listed, tick.stop), (5, Some(Stop::FaultsInARow)));
    assert_eq!(authority_of(&mut store, &servers[3]).stage, Stage::HandoverRequested);

    store.moves_fail.clear();
    let tick = round(&mut conductor, &mut store);

    assert_eq!(
        stepped(&tick),
        ["server-4", "server-5", "server-1", "server-2", "server-3"]
    );
    assert_eq!(tick.stop, None);
    for server in &servers {
        assert_eq!(authority_of(&mut store, server).stage, Stage::Draining, "{server:?}");
    }
}

/// A fault in one server's step holds back that server alone, and faults that do not come in a row never end a round,
/// however many they are.
#[test]
fn steps_every_other_server_past_faults_that_come_alone() {
    let mut journal = journal();
    let servers = frozen(&mut journal, 5);
    let mut store = Faulty::new(journal);
    store.moves_fail = [servers[0].clone(), servers[2].clone(), servers[4].clone()].into();

    let tick = round(&mut conductor(100), &mut store);

    assert_eq!(tick.steps.len(), 5);
    assert_eq!(tick.stop, None);
    let stages: Vec<Stage> = servers
        .iter()
        .map(|server| authority_of(&mut store, server).stage)
        .collect();
    assert_eq!(
        stages,
        [
            Stage::HandoverRequested,
            Stage::Draining,
            Stage::HandoverRequested,
            Stage::Draining,
            Stage::HandoverRequested
        ]
    );
}

#[test]
fn says_why_the_list_could_not_be_read_and_reads_from_the_same_place_next() {
    let mut journal = journal();
    for n in 1..=3 {
        asked(&mut journal, &format!("server-{n}"));
    }
    let mut store = Faulty::new(journal);
    let mut conductor = conductor(2);
    assert_eq!(stepped(&round(&mut conductor, &mut store)), ["server-1", "server-2"]);

    store.list_fails = true;
    let tick = round(&mut conductor, &mut store);
    assert_eq!(
        tick,
        HandoverTick {
            steps: Vec::new(),
            listed: 0,
            cut: false,
            stop: Some(Stop::ListUnread(LOST)),
        }
    );

    store.list_fails = false;
    assert_eq!(stepped(&round(&mut conductor, &mut store)), ["server-3", "server-1"]);
}

/// Each step is told as soon as it is taken, so a program stopped in the middle of a round has said what it did; one
/// told to stop takes no further step, and the next round reads on after the last.
#[test]
fn takes_no_further_step_once_told_to_stop() {
    let mut journal = journal();
    let servers = frozen(&mut journal, 3);
    let mut conductor = conductor(100);
    let mut told = Vec::new();

    let tick = conductor.tick(&mut journal, |step| {
        told.push(step.handover.allocation.clone());
        ControlFlow::Break(())
    });

    assert_eq!(told, [servers[0].clone()]);
    assert_eq!((tick.steps.len(), tick.stop), (1, Some(Stop::Interrupted)));
    assert_eq!(authority_of(&mut journal, &servers[1]).stage, Stage::HandoverRequested);
    assert_eq!(
        stepped(&round(&mut conductor, &mut journal)),
        ["server-2", "server-3", "server-1"]
    );
}

#[test]
fn refuses_a_page_of_no_server() {
    assert!(Conductor::new(0).is_err());
}
