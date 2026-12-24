//! A release's way through the program: heard of from the product, checked against the key the host was brought at its
//! first boot, applied on the machine, and reported. The crypto is real; the product and the machine are in memory, and
//! the machine goes down wherever a test says.

mod common;

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::io;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;
use std::rc::Rc;

use common::issued::{enrollment, issue, manifest, sign, signer_hex, stack, Issued};
use common::machine::{Cut, Disk, Machine};
use common::program::Recorded;
use common::{release, NOW};
use uwu_agent::{
    now_ms, Action, Answer, Ask, Component, Ended, Envelope, Generation, Host, Manifest, Prepared, Product, Program,
    Sequence, ServerId, Systemd, Turn, Unheard, Version,
};

const BOTH: [Component; 2] = [Component::Engine, Component::Media];

/// The product's side of the door: the newest release of the host's generation while nobody reported it, and each
/// release's first report.
#[derive(Default)]
struct Office {
    generation: u64,
    newest: Option<(u64, Issued)>,
    reports: BTreeMap<u64, Ended>,
    turned_away: bool,
    /// The asks that arrive and whose answers are lost, by their names.
    lost: Vec<&'static str>,
    asked: Vec<String>,
}

#[derive(Clone)]
struct Door(Rc<RefCell<Office>>);

impl Product for Door {
    fn ask(&mut self, ask: Ask<'_>) -> Result<Answer, Unheard> {
        let mut office = self.0.borrow_mut();
        let name = match ask {
            Ask::Enroll { .. } => "enroll",
            Ask::Standing => "standing",
            Ask::Newest => "newest",
            Ask::Report { .. } => "report",
        };
        office.asked.push(name.to_owned());
        if office.turned_away {
            return Ok(Answer::Refused);
        }
        if let Ask::Report {
            release: Sequence(sequence),
            ended,
        } = ask
        {
            office.reports.entry(sequence).or_insert(ended);
        }
        if let Some(at) = office.lost.iter().position(|lost| *lost == name) {
            office.lost.remove(at);
            return Err(Unheard::Silent);
        }
        let generation = Generation(office.generation);
        let unreported = office
            .newest
            .as_ref()
            .filter(|(sequence, _)| name == "newest" && !office.reports.contains_key(sequence));
        Ok(match unreported {
            Some((_, issued)) => Answer::Release(
                generation,
                Envelope {
                    manifest: issued.manifest.clone(),
                    signature: issued.signature.clone(),
                    artifact: issued.artifact.clone(),
                },
            ),
            None => Answer::Held(generation),
        })
    }
}

/// The machine the program works on, which outlives the program.
#[derive(Clone)]
struct Shared(Rc<RefCell<Machine>>);

impl Host for Shared {
    fn now_ms(&self) -> u64 {
        self.0.borrow().now_ms()
    }

    fn run(&mut self, action: Action, artifact: &Path) -> io::Result<()> {
        self.0.borrow_mut().run(action, artifact)
    }

    fn is_healthy(&mut self) -> bool {
        self.0.borrow_mut().is_healthy()
    }
}

/// A managed server: its disk, its machine and the product it asks.
struct Server {
    disk: Disk,
    machine: Rc<RefCell<Machine>>,
    office: Rc<RefCell<Office>>,
    prepared: String,
    said: Vec<String>,
}

impl Server {
    fn new() -> Self {
        Server::prepared_with(&enrollment(Some(&signer_hex())))
    }

    fn prepared_with(prepared: &str) -> Self {
        Server {
            disk: Disk::new(),
            machine: Rc::new(RefCell::new(Machine::new())),
            office: Rc::new(RefCell::new(Office {
                generation: 3,
                ..Office::default()
            })),
            prepared: prepared.to_owned(),
            said: Vec::new(),
        }
    }

    /// Release number `sequence`, issued with images of `version`, going back to the release `back`.
    fn issue(&self, sequence: u64, version: char, back: Option<u64>) {
        let artifact = stack(version, &BOTH);
        let back = back.map(|sequence| release(&format!("2026.12.24-{sequence}")));
        self.offer(&manifest(sequence, back, &artifact), &artifact);
    }

    fn offer(&self, manifest: &Manifest, artifact: &[u8]) {
        self.office.borrow_mut().newest = Some((manifest.sequence.0, issue(manifest, artifact)));
    }

    fn program<W: io::Write>(&self, out: W) -> Program<Door, Shared, W> {
        let prepared = Prepared::read(self.prepared.as_bytes()).unwrap_or_else(|_| panic!("not prepared"));
        let (door, host) = (Door(self.office.clone()), Shared(self.machine.clone()));
        Program::new(prepared, door, self.disk.open(), host, out)
    }

    /// One start of the agent, for as many turns; false when the host went down under it.
    fn run(&mut self, turns: usize) -> bool {
        let mut lines = Vec::new();
        let run = catch_unwind(AssertUnwindSafe(|| {
            let mut program = self.program(&mut lines);
            for _ in 0..turns {
                if program.turn(|| NOW).unwrap_or_else(|e| panic!("{e}")) == Turn::TurnedAway {
                    break;
                }
            }
        }));
        self.said
            .extend(String::from_utf8_lossy(&lines).lines().map(str::to_owned));
        run.is_ok()
    }

    /// The agent started again, as its service manager does, until it stood through a whole start.
    fn run_until_it_stands(&mut self, turns: usize) {
        for _ in 0..40 {
            if self.run(turns) {
                return;
            }
        }
        panic!("the agent never stood: {:?}", self.machine.borrow().asked);
    }

    fn reports(&self) -> Vec<(u64, Ended)> {
        self.office.borrow().reports.clone().into_iter().collect()
    }

    fn runs(&self, version: char) -> bool {
        let machine = self.machine.borrow();
        BOTH.iter()
            .all(|c| machine.runs(*c) == Some(&stack(version, &BOTH)[..]))
    }

    fn asked_of_the_machine(&self) -> usize {
        self.machine.borrow().asked.len()
    }

    fn said(&self, what: &str) -> usize {
        self.said.iter().filter(|line| line.contains(what)).count()
    }
}

#[test]
fn a_host_that_is_let_in_applies_the_newest_release_and_reports_it_once() {
    let mut server = Server::new();
    server.issue(1, '1', None);

    server.run(6);

    assert!(server.runs('1'));
    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
    assert_eq!(
        server.office.borrow().asked,
        ["enroll", "newest", "report", "newest", "newest", "newest"]
    );
    assert_eq!(server.said(r#""event":"release","#), 1, "{:?}", server.said);

    server.issue(2, '2', Some(1));
    server.run(4);

    assert!(server.runs('2'));
    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::Healthy)]);
}

#[test]
fn an_unhealthy_release_goes_back_to_the_one_before_and_says_so() {
    let mut server = Server::new();
    server.issue(1, '1', None);
    server.run(3);
    let sick: &'static [u8] = stack('2', &BOTH).leak();
    server.machine.borrow_mut().sick.push(sick);
    server.issue(2, '2', Some(1));

    server.run(3);

    assert!(server.runs('1'));
    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::RolledBack)]);
}

/// The service manager starts a program that failed again after 30 seconds, so the busiest minute holds the first half
/// minutes of two runs and the first ask of a third: even then the door hears half of what it takes, or less
/// (`contract/enrollment/limits.json`).
#[test]
fn a_host_with_a_release_keeps_to_the_same_pace_whatever_goes_wrong() {
    let limits: serde_json::Value = serde_json::from_str(include_str!("contract/enrollment/limits.json"))
        .unwrap_or_else(|e| panic!("limits.json: {e}"));
    let limit = limits["requestsPerMinute"].as_u64().unwrap_or_default() as usize;
    let wrong: [fn(&Server); 5] = [
        // a disk that keeps no release
        |server| std::fs::write(server.disk.home.join("releases"), "").unwrap_or_else(|e| panic!("{e}")),
        |server| server.office.borrow_mut().lost = vec!["report"; 99],
        |server| server.office.borrow_mut().lost = vec!["newest"; 99],
        |server| server.machine.borrow_mut().fails = BTreeMap::from([("install engine", 99)]),
        |server| server.office.borrow_mut().generation = 4,
    ];
    for make_wrong in wrong {
        for moment in (0..1_000).step_by(37) {
            let server = Server::new();
            make_wrong(&server);
            server.issue(1, '1', None);
            let mut program = server.program(io::sink());
            let mut now = NOW + moment;
            while now < NOW + moment + 30_000 {
                match program.turn(|| now).unwrap_or_else(|e| panic!("{e}")) {
                    Turn::Again { wait_ms } => now += wait_ms,
                    Turn::TurnedAway => panic!("turned away"),
                }
                let asked = &server.office.borrow().asked;
                assert!(2 * asked.len() < limit / 2, "{asked:?}");
            }
        }
    }
}

#[test]
fn a_release_that_cannot_be_taken_back_is_reported_stuck() {
    let mut server = Server::new();
    server.machine.borrow_mut().sick.push(stack('1', &BOTH).leak());
    server.issue(1, '1', None);

    server.run(3);

    assert_eq!(server.reports(), [(1, Ended::Stuck)]);
}

/// Every place the host can go down, before each thing asked of it and after it: the next start goes on, and the
/// server and the product end the same.
#[test]
fn a_reboot_at_every_step_ends_as_if_there_had_been_none() {
    let release_is_sick = [false, true];
    for is_sick in release_is_sick {
        let last_step = {
            let server = after_a_second_release(is_sick, &[]);
            server.asked_of_the_machine()
        };
        assert!(last_step >= 10, "{last_step}");
        for step in 1..=last_step as u32 {
            for cut in [Cut::Before(step), Cut::After(step)] {
                let server = after_a_second_release(is_sick, &[cut]);

                assert!(server.runs(if is_sick { '1' } else { '2' }), "{cut:?}");
                let second = if is_sick { Ended::RolledBack } else { Ended::Healthy };
                assert_eq!(server.reports(), [(1, Ended::Healthy), (2, second)], "{cut:?}");
            }
        }
    }
}

fn after_a_second_release(is_sick: bool, cuts: &[Cut]) -> Server {
    let mut server = Server::new();
    server.machine.borrow_mut().cuts = cuts.to_vec();
    server.issue(1, '1', None);
    server.run_until_it_stands(4);
    if is_sick {
        server.machine.borrow_mut().sick.push(stack('2', &BOTH).leak());
    }
    server.issue(2, '2', Some(1));
    server.run_until_it_stands(4);
    server
}

#[test]
fn a_release_left_half_applied_is_finished_before_a_newer_one_is_begun() {
    let mut server = Server::new();
    // the host goes down once the engine is installed, and meanwhile a newer release is issued
    server.machine.borrow_mut().cuts.push(Cut::After(1));
    server.issue(1, '1', None);
    assert!(!server.run(2));
    server.issue(2, '2', Some(1));

    server.run(5);

    assert_eq!(server.reports(), [(1, Ended::Healthy), (2, Ended::Healthy)]);
    assert!(server.runs('2'));
}

#[test]
fn a_release_left_half_applied_is_finished_though_the_product_has_nothing_more_to_say_of_it() {
    let mut server = Server::new();
    server.machine.borrow_mut().cuts.push(Cut::After(1));
    server.issue(1, '1', None);
    assert!(!server.run(2));
    server.office.borrow_mut().newest = None;

    server.run(2);

    assert!(server.runs('1'));
    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
}

#[test]
fn a_report_whose_answer_was_lost_is_sent_again_and_the_release_is_not_applied_twice() {
    let mut server = Server::new();
    server.office.borrow_mut().lost = vec!["report", "report"];
    server.issue(1, '1', None);
    server.run(5);
    let asked = server.asked_of_the_machine();
    assert_eq!(asked, 5);
    assert_eq!(
        server.office.borrow().asked,
        ["enroll", "newest", "report", "report", "report"]
    );

    // the host went down before it reported: the next start is told of the release again, and only says how it ended
    server.office.borrow_mut().reports.clear();
    server.run(3);
    assert_eq!(server.asked_of_the_machine(), asked);
    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
}

#[test]
fn a_step_that_fails_is_tried_again_after_a_wait() {
    let mut server = Server::new();
    server.machine.borrow_mut().fails = BTreeMap::from([("install media", 2)]);
    server.issue(1, '1', None);

    server.run(5);

    assert_eq!(server.reports(), [(1, Ended::Healthy)]);
    assert_eq!(
        server.office.borrow().asked,
        ["enroll", "newest", "newest", "newest", "report"]
    );
    assert_eq!(server.said(r#""event":"release_halted""#), 1, "{:?}", server.said);
}

/// What is not this host's to apply, and the word its log says for it. Nothing is asked of the machine and nothing is
/// kept, however often it is offered.
#[test]
fn a_release_that_is_not_this_host_s_runs_nothing() {
    let artifact = stack('2', &BOTH);
    let second = || manifest(2, Some(release("2026.12.24-1")), &artifact);
    let another_server =
        || ServerId::parse("00000000-0000-4000-8000-000000000001").unwrap_or_else(|_| panic!("not a server id"));
    let forged = |text: &str, by: &str| {
        let mut issued = issue(&second(), &artifact);
        let changed = String::from_utf8_lossy(&issued.manifest).replacen(text, by, 1);
        assert_ne!(changed.as_bytes(), issued.manifest, "{text}");
        issued.manifest = changed.into_bytes();
        issued
    };
    let mut other_signature = issue(&second(), &artifact);
    other_signature.signature.0[7] ^= 1;
    let cases: Vec<(&str, Issued)> = vec![
        ("unsigned", other_signature),
        ("unsigned", forged("restart engine", "restart media")),
        (
            "other_artifact",
            Issued {
                artifact: stack('6', &BOTH),
                ..issue(&second(), &artifact)
            },
        ),
        (
            "other_artifact",
            Issued {
                artifact: Vec::new(),
                ..issue(&second(), &artifact)
            },
        ),
        (
            "other_server",
            issue(
                &Manifest {
                    target: another_server(),
                    ..second()
                },
                &artifact,
            ),
        ),
        (
            "other_generation",
            issue(
                &Manifest {
                    generation: Generation(2),
                    ..second()
                },
                &artifact,
            ),
        ),
        (
            "other_generation",
            issue(
                &Manifest {
                    generation: Generation(4),
                    ..second()
                },
                &artifact,
            ),
        ),
        ("superseded", issue(&manifest(0, None, &artifact), &artifact)),
        (
            "expired",
            issue(
                &Manifest {
                    expires_at_ms: NOW,
                    ..second()
                },
                &artifact,
            ),
        ),
        (
            "valid_too_long",
            issue(
                &Manifest {
                    expires_at_ms: NOW + 86_400_001,
                    ..second()
                },
                &artifact,
            ),
        ),
        (
            "no_way_back",
            issue(&manifest(2, Some(release("2026.12.24-0")), &artifact), &artifact),
        ),
        (
            "incompatible",
            issue(
                &Manifest {
                    agent: uwu_agent::Compat {
                        from: Version(9, 0, 0),
                        below: None,
                    },
                    ..second()
                },
                &artifact,
            ),
        ),
    ];
    for (why, issued) in cases {
        let mut server = Server::new();
        server.issue(1, '1', None);
        server.run(3);
        let asked = server.asked_of_the_machine();
        server.office.borrow_mut().newest = Some((2, issued));

        server.run(4);

        assert_eq!(server.asked_of_the_machine(), asked, "{why}");
        assert!(server.runs('1'), "{why}");
        assert_eq!(server.disk.kept(), ["1"], "{why}");
        assert_eq!(server.reports(), [(1, Ended::Healthy)], "{why}");
        // said once a start, not at every ask
        assert_eq!(
            server.said(&format!(r#""event":"release_refused","at":{NOW},"why":"{why}""#)),
            1,
            "{why}: {:?}",
            server.said
        );
    }
}

#[test]
fn a_host_that_was_brought_no_signer_s_key_applies_nothing_and_says_so() {
    let mut server = Server::prepared_with(&enrollment(None));
    server.issue(1, '1', None);

    server.run(4);

    assert_eq!(server.asked_of_the_machine(), 0);
    assert_eq!(
        server.office.borrow().asked,
        ["enroll", "standing", "standing", "standing"]
    );
    assert_eq!(server.said(r#""event":"no_signer""#), 1, "{:?}", server.said);
}

#[test]
fn a_host_that_was_turned_away_applies_nothing_more_and_ends() {
    let mut server = Server::new();
    server.machine.borrow_mut().cuts.push(Cut::After(1));
    server.issue(1, '1', None);
    assert!(!server.run(2));
    let asked = server.asked_of_the_machine();
    server.office.borrow_mut().turned_away = true;

    assert!(server.run(3));

    assert_eq!(server.asked_of_the_machine(), asked);
    assert_eq!(server.reports(), []);
}

/// On a real host's service manager, stood in for by a recorded `systemctl`: whatever a release says, what is run is
/// one of six requests by a fixed name. A manifest that names anything else is not one, though its signer signed it.
#[test]
fn the_agent_runs_nothing_but_the_fixed_units_whatever_the_release_says() {
    let artifact = stack('1', &Component::ALL);
    let all = Component::ALL.into_iter();
    let whole = Manifest {
        actions: all.flat_map(|c| [Action::Install(c), Action::Restart(c)]).collect(),
        ..manifest(1, None, &artifact)
    };
    let with_last_line = |line: &str| {
        let text = String::from_utf8_lossy(&whole.canonical_bytes()).replace("restart vault-runtime", line);
        sign(text.into_bytes(), &artifact)
    };
    let offered = [
        with_last_line("restart ssh.service"),
        with_last_line("restart engine; reboot"),
        with_last_line("install ../../etc/cron.d/x"),
        with_last_line("run /bin/sh -c id"),
        with_last_line("restart vault-runtime\nstop engine"),
        issue(&whole, &artifact),
    ];
    let disk = Disk::new();
    let systemctl = Recorded::new(&disk.home, "systemctl", "exit 0");
    let home = Disk::new();
    let office = Rc::new(RefCell::new(Office {
        generation: 3,
        ..Office::default()
    }));
    let host = Systemd {
        systemctl: systemctl.program.clone(),
        patience: std::time::Duration::ZERO,
        ..Systemd::new(home.home.clone())
    };
    let prepared = enrollment(Some(&signer_hex()));
    let prepared = Prepared::read(prepared.as_bytes()).unwrap_or_else(|_| panic!("not prepared"));
    let mut program = Program::new(prepared, Door(office.clone()), home.open(), host, io::sink());
    let expires = now_ms() + 3_600_000;
    let mut asked = Vec::new();
    for mut issued in offered {
        // this host reads a clock of its own
        let text = String::from_utf8_lossy(&issued.manifest).replace(
            &format!("expires {}", whole.expires_at_ms),
            &format!("expires {expires}"),
        );
        issued = sign(text.into_bytes(), &issued.artifact);
        office.borrow_mut().newest = Some((1, issued));
        for _ in 0..3 {
            program.turn(|| NOW).unwrap_or_else(|e| panic!("{e}"));
        }
        asked.push(systemctl.asked());
    }

    let ran = asked.pop().unwrap_or_default();
    assert!(asked.iter().all(Vec::is_empty), "{asked:?}");
    let mut fixed: Vec<String> = Vec::new();
    for component in Component::ALL {
        fixed.push(format!(
            "--no-ask-password start uwu-install@{}.service",
            component.name()
        ));
        fixed.push(format!(
            "--no-ask-password restart uwu-component@{}.service",
            component.name()
        ));
    }
    assert_eq!(ran, fixed);
}
