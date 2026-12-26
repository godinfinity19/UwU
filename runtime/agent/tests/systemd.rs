//! The agent's hands on a real host: what it asks of the service manager, word for word, and when it says the host
//! answers. No systemd runs in this container, so `systemctl` is a recorded stand-in; the loopback answers are real.

mod common;

use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use common::issued::stack;
use common::machine::Disk;
use common::program::{Recorded, ROOT_S_UNITS};
use uwu_agent::{Action, Component, Host, Stack, Systemd};

const RULE: &str = include_str!("../deploy/50-uwu-agent.rules");
/// How the service manager is asked whether one of Root's one-shots works, or waits to.
const IS_ROOT_AT_WORK: &str = "--no-ask-password list-jobs --no-legend uwu-fetch@* uwu-install@*";
/// What a component answers its host.
const IS_WELL: &str = "HTTP/1.1 200 OK\r\n\r\n";
const IS_SICK: &str = "HTTP/1.1 503 Service Unavailable\r\n\r\n";

/// A host with three releases kept in the agent's home, the last of the media service alone, and `systemctl` stood in for.
struct Service {
    disk: Disk,
    systemctl: Recorded,
    doors: Vec<(Component, SocketAddr)>,
}

impl Service {
    fn new() -> Self {
        let disk = Disk::new();
        for folder in ["stacks", "told"] {
            fs::create_dir(disk.home.join(folder)).unwrap_or_else(|e| panic!("{folder}: {e}"));
        }
        let every = &Component::ALL[..];
        for (version, components) in [('7', every), ('8', every), ('9', &[Component::Media])] {
            let folder = disk.home.join(format!("releases/{version}"));
            fs::create_dir_all(&folder).unwrap_or_else(|e| panic!("{e}"));
            fs::write(folder.join("artifact"), stack(version, components)).unwrap_or_else(|e| panic!("{e}"));
        }
        Service {
            systemctl: Recorded::new(&disk.home, "systemctl", ROOT_S_UNITS),
            disk,
            doors: Vec::new(),
        }
    }

    fn artifact(&self, sequence: &str) -> PathBuf {
        self.disk.home.join("releases").join(sequence).join("artifact")
    }

    /// The component runs by release 7.
    fn installed(&self, component: Component) {
        self.runs_by(component, '7');
    }

    fn runs_by(&self, component: Component, version: char) {
        let images = Stack::read(&stack(version, &[component])).map(|stack| stack.file_of(component));
        let images = images.unwrap_or_default().unwrap_or_default();
        fs::write(self.stack_file(component), images).unwrap_or_else(|e| panic!("{e}"));
    }

    fn stack_file(&self, component: Component) -> PathBuf {
        self.disk.home.join("stacks").join(format!("{}.env", component.name()))
    }

    /// The component answers `status` on the loopback, until the test ends.
    fn answers(&mut self, component: Component, status: &'static str) {
        self.answers_by_path(component, move |_| status);
    }

    /// The component answers each path it is asked for as `answer` says.
    fn answers_by_path(&mut self, component: Component, answer: impl Fn(&str) -> &'static str + Send + 'static) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap_or_else(|e| panic!("{e}"));
        self.doors
            .push((component, listener.local_addr().unwrap_or_else(|e| panic!("{e}"))));
        thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { return };
                let mut asked = [0; 512];
                let length = stream.read(&mut asked).unwrap_or_default();
                let asked = String::from_utf8_lossy(&asked[..length]);
                let path = asked.split(' ').nth(1).unwrap_or_default();
                let _ = write!(stream, "{}", answer(path));
            }
        });
    }

    /// The host as the program drives it, waiting `patience` for its components.
    fn host(&self, patience: Duration) -> Systemd {
        Systemd {
            systemctl: self.systemctl.program.clone(),
            home: self.disk.home.clone(),
            stacks: self.disk.home.join("stacks"),
            doors: self.doors.clone(),
            patience,
            root_within: patience,
            pace: Duration::from_millis(5),
        }
    }

    /// The release Root's one-shots would read now, by the version its digests repeat.
    fn handed(&self) -> String {
        let artifact = fs::read_to_string(self.disk.home.join("handed/artifact")).unwrap_or_else(|e| panic!("{e}"));
        artifact.trim_end().chars().last().map(String::from).unwrap_or_default()
    }

    fn is_healthy(&self) -> bool {
        self.host(Duration::from_millis(60)).is_healthy()
    }
}

/// Every step a release may have, on every component there is.
fn every_action() -> Vec<Action> {
    let all = Component::ALL.into_iter();
    all.flat_map(|c| [Action::Install(c), Action::Restart(c)]).collect()
}

/// All a release can have an agent do on its host.
fn do_everything(host: &mut Systemd, artifact: &Path) {
    for component in Component::ALL {
        host.bring(component, artifact).unwrap_or_else(|e| panic!("{e}"));
    }
    for action in every_action() {
        host.run(action, artifact).unwrap_or_else(|e| panic!("{e}"));
    }
}

/// What a host was asked for that changes something of it, without the word every ask begins with.
fn changes(service: &Service) -> Vec<String> {
    let asked = service.systemctl.asked();
    let said = asked.iter().filter_map(|line| line.strip_prefix("--no-ask-password "));
    said.filter(|line| !line.starts_with("is-active ") && !line.starts_with("list-jobs "))
        .map(str::to_owned)
        .collect()
}

/// What a component's unit is asked for once Root has told it of release 7, on a host that waits `patience` for it.
fn renewed(service: &Service, component: Component, patience: Duration) -> Vec<String> {
    renewed_by(service, "7", component, patience)
}

fn renewed_by(service: &Service, release: &str, component: Component, patience: Duration) -> Vec<String> {
    let ran = service
        .host(patience)
        .run(Action::Restart(component), &service.artifact(release));
    assert!(ran.is_ok(), "{ran:?}");
    asked_once_it_is_told(service, component)
}

fn asked_once_it_is_told(service: &Service, component: Component) -> Vec<String> {
    let mut asked = changes(service);
    assert_eq!(
        asked.remove(0),
        format!("start uwu-install@{}.service", component.name())
    );
    asked
}

#[test]
fn whatever_it_does_starts_the_one_unit_that_has_it_to_do_and_says_nothing_of_the_release() {
    let service = Service::new();
    let mut host = service.host(Duration::ZERO);

    do_everything(&mut host, &service.artifact("7"));

    assert_eq!(
        service.systemctl.asked(),
        [
            IS_ROOT_AT_WORK,
            "--no-ask-password start uwu-fetch@engine.service",
            IS_ROOT_AT_WORK,
            "--no-ask-password start uwu-fetch@media.service",
            IS_ROOT_AT_WORK,
            "--no-ask-password start uwu-fetch@vault-runtime.service",
            IS_ROOT_AT_WORK,
            "--no-ask-password start uwu-fetch@engine.service",
            IS_ROOT_AT_WORK,
            "--no-ask-password start uwu-install@engine.service",
            "--no-ask-password restart uwu-component@engine.service",
            IS_ROOT_AT_WORK,
            "--no-ask-password start uwu-fetch@media.service",
            IS_ROOT_AT_WORK,
            "--no-ask-password start uwu-install@media.service",
            "--no-ask-password restart uwu-component@media.service",
            IS_ROOT_AT_WORK,
            "--no-ask-password start uwu-fetch@vault-runtime.service",
            IS_ROOT_AT_WORK,
            "--no-ask-password start uwu-install@vault-runtime.service",
            "--no-ask-password restart uwu-component@vault-runtime.service",
        ]
    );
}

/// A customer's engine is in the middle of their work: a release that changes nothing of it does not stop it, and the
/// service manager is asked for the one thing that leaves a container alone unless it differs (`ExecReload=`).
#[test]
fn a_component_that_answers_takes_what_differs_and_is_not_stopped_for_the_rest() {
    let mut service = Service::new();
    service.installed(Component::Engine);
    service.answers(Component::Engine, IS_WELL);

    let asked = renewed(&service, Component::Engine, Duration::ZERO);

    assert_eq!(asked, ["reload-or-restart uwu-component@engine.service"]);
}

/// Busy for longer than one look waits, or still coming up after a boot: neither is an engine to stop.
#[test]
fn a_component_that_answers_late_is_not_stopped_either() {
    let mut service = Service::new();
    service.installed(Component::Engine);
    let looks = AtomicU32::new(0);
    service.answers_by_path(Component::Engine, move |_| {
        let is_late = looks.fetch_add(1, Ordering::Relaxed) < 4;
        if is_late {
            IS_SICK
        } else {
            IS_WELL
        }
    });

    let asked = renewed(&service, Component::Engine, Duration::from_secs(10));

    assert_eq!(asked, ["reload-or-restart uwu-component@engine.service"]);
}

/// Told to take what differs, a container that hangs and differs in nothing goes on hanging.
#[test]
fn a_component_that_was_sick_and_still_is_starts_anew() {
    let mut service = Service::new();
    service.installed(Component::Engine);
    service.answers(Component::Engine, IS_SICK);

    let began = Instant::now();
    let asked = renewed(&service, Component::Engine, Duration::from_millis(80));

    assert!(began.elapsed() >= Duration::from_millis(80));
    assert_eq!(
        asked,
        [
            "reload-or-restart uwu-component@engine.service",
            "restart uwu-component@engine.service"
        ]
    );
}

/// It was well until this release: whether the release is good is for the look at the host's health, which waits as long
/// itself, and started anew it would only be away for longer before the host goes back.
#[test]
fn a_component_a_release_makes_sick_is_not_started_anew() {
    let mut service = Service::new();
    service.installed(Component::Engine);
    let looks = AtomicU32::new(0);
    service.answers_by_path(Component::Engine, move |_| {
        let is_first = looks.fetch_add(1, Ordering::Relaxed) == 0;
        if is_first {
            IS_WELL
        } else {
            IS_SICK
        }
    });

    let asked = renewed(&service, Component::Engine, Duration::from_millis(80));

    assert_eq!(asked, ["reload-or-restart uwu-component@engine.service"]);
}

/// One that is down takes nothing (a unit that is not up does not reload), and one that left the host has no files to
/// take it from: started again, the first comes up and the second stays down.
#[test]
fn a_component_that_is_down_or_has_left_the_host_is_started_again() {
    let mut down = Service::new();
    down.installed(Component::Engine);
    down.answers(Component::Engine, IS_WELL);
    down.systemctl.answers("case \"$*\" in *is-active*) exit 3;; esac");
    let mut gone = Service::new();
    gone.answers(Component::Engine, IS_WELL);

    for (service, release) in [(down, "7"), (gone, "9")] {
        let asked = renewed_by(&service, release, Component::Engine, Duration::from_secs(10));
        assert_eq!(asked, ["restart uwu-component@engine.service"]);
    }
}

/// What Root tells a component of stands in the host's memory until its unit starts, for whatever reason: a word of a
/// release that failed at another component would be there for that once the release has ended.
#[test]
fn a_component_is_told_of_a_release_as_it_is_started_on_it_and_not_before() {
    let mut service = Service::new();
    service.runs_by(Component::Engine, '8');
    service.answers(Component::Engine, IS_WELL);
    let mut host = service.host(Duration::ZERO);
    let said = |folder: &str| fs::read_to_string(service.disk.home.join(folder).join("engine.env")).ok();

    for component in Component::ALL {
        host.run(Action::Install(component), &service.artifact("7"))
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(said("told"), None, "{component:?}");
    }
    host.run(Action::Restart(Component::Engine), &service.artifact("7"))
        .unwrap_or_else(|e| panic!("{e}"));

    assert_eq!(said("told"), None);
    let runs_by = said("stacks").unwrap_or_default();
    assert!(runs_by.trim_end().ends_with(&"7".repeat(64)), "{runs_by}");
}

/// Its unit is up, with what the component ran before: the containers of the release could not be started, or never made.
#[test]
fn a_component_that_goes_on_by_what_it_ran_before_fails_the_step() {
    for runs_before in [Some('8'), None] {
        let mut service = Service::new();
        if let Some(version) = runs_before {
            service.runs_by(Component::Engine, version);
        }
        service.answers(Component::Engine, IS_WELL);
        service.systemctl.answers("exit 0");

        let ran = service
            .host(Duration::ZERO)
            .run(Action::Restart(Component::Engine), &service.artifact("7"));

        assert_eq!(
            ran.map_err(|error| error.to_string()),
            Err("engine was not started by what the release says: see the journal of its unit".to_owned())
        );
    }
}

/// The way back from the first release of a component: a release that does not name it has it leave the host.
#[test]
fn a_component_the_release_does_not_name_is_started_by_nothing() {
    let mut service = Service::new();
    service.installed(Component::Engine);
    service.answers(Component::Engine, IS_WELL);

    let asked = renewed_by(&service, "9", Component::Engine, Duration::ZERO);

    assert_eq!(asked, ["restart uwu-component@engine.service"]);
    assert!(!service.stack_file(Component::Engine).exists());
}

#[test]
fn the_host_s_rule_names_exactly_what_the_agent_asks_for() {
    let service = Service::new();
    // sick ones, so that all there is to ask for is asked for
    for component in Component::ALL {
        service.installed(component);
    }
    do_everything(&mut service.host(Duration::ZERO), &service.artifact("7"));
    let mut asked = changes(&service);

    let mut granted: Vec<String> = RULE
        .lines()
        .filter_map(|line| line.trim().strip_prefix('"')?.split('"').next())
        .map(str::to_owned)
        .collect();

    asked.sort();
    asked.dedup();
    granted.sort();
    assert_eq!(granted.len(), 12);
    assert_eq!(granted, asked);
}

#[test]
fn root_is_handed_the_release_it_is_asked_for_whichever_was_handed_before() {
    let service = Service::new();
    let mut host = service.host(Duration::ZERO);

    for (brought, installed) in [("7", "8"), ("8", "7"), ("7", "7")] {
        host.bring(Component::Engine, &service.artifact(brought))
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(service.handed(), brought);
        host.run(Action::Restart(Component::Engine), &service.artifact(installed))
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(service.handed(), installed);
    }
}

/// An agent that was stopped left one of Root's one-shots at work, or waiting for Docker to come up. Asked for once
/// more, the service manager runs nothing new and says how the one under way ended (measured on systemd 255), so the
/// step would be done and what it installed would be the release before.
#[test]
fn root_ends_with_the_release_before_it_is_handed_another() {
    for step in [Action::Install(Component::Engine), Action::Restart(Component::Media)] {
        let service = Service::new();
        let mut host = Systemd {
            root_within: Duration::from_secs(10),
            ..service.host(Duration::ZERO)
        };
        host.run(step, &service.artifact("7")).unwrap_or_else(|e| panic!("{e}"));
        service.systemctl.asked();
        // at work for the first three looks, and at each ask what would be read then
        service.systemctl.answers(&format!(
            r#"echo "$2 $(tail -c 2 "${{0%/*}}/handed/artifact")" >> "$0.read"
            [ "$2" != list-jobs ] || [ "$(wc -l < "$0.asked")" -gt 3 ] || echo "3430 uwu-install@media.service start waiting"
            {ROOT_S_UNITS}"#
        ));

        host.run(step, &service.artifact("8")).unwrap_or_else(|e| panic!("{e}"));

        let read = fs::read_to_string(service.disk.home.join("systemctl.read")).unwrap_or_else(|e| panic!("{e}"));
        let until_root_starts: Vec<&str> = read.lines().take(5).collect();
        assert_eq!(
            until_root_starts,
            ["list-jobs 7", "list-jobs 7", "list-jobs 7", "list-jobs 7", "start 8"],
            "{step:?}"
        );
    }
}

/// The step is tried again, and Root goes on with what it was handed.
#[test]
fn root_is_handed_nothing_while_it_never_ends_or_nobody_can_say_whether_it_did() {
    let never_ends = r#"[ "$2" = start ] || echo "3430 uwu-fetch@engine.service start running""#;
    let nobody_says = r#"[ "$2" = start ]"#;
    for (answer, within) in [
        (never_ends, Duration::from_millis(80)),
        (nobody_says, Duration::from_secs(600)),
    ] {
        let service = Service::new();
        let mut host = service.host(within);
        host.bring(Component::Engine, &service.artifact("7"))
            .unwrap_or_else(|e| panic!("{e}"));
        service.systemctl.asked();
        service.systemctl.answers(answer);

        let began = Instant::now();
        assert!(host.bring(Component::Engine, &service.artifact("8")).is_err());

        assert_eq!(began.elapsed() >= Duration::from_millis(80), answer == never_ends);
        assert_eq!(service.handed(), "7");
        assert_eq!(changes(&service), Vec::<String>::new());
    }
}

/// The service manager stops one that has not ended by itself, so to wait for less would give up on one that will end.
#[test]
fn root_has_longer_to_end_than_the_service_manager_gives_it() {
    let stopped_within = Duration::from_secs(90); // systemd's own `DefaultTimeoutStopSec=`
    let given = Systemd::new(PathBuf::from("/"), Duration::ZERO).root_within;
    for unit in [
        include_str!("../deploy/uwu-fetch@.service"),
        include_str!("../deploy/uwu-install@.service"),
    ] {
        let minutes = unit.lines().find_map(|line| {
            line.strip_prefix("TimeoutStartSec=")?
                .strip_suffix("min")?
                .parse::<u64>()
                .ok()
        });
        let started_within = Duration::from_secs(60 * minutes.unwrap_or_else(|| panic!("a unit with no end")));
        assert!(given > started_within + stopped_within, "{given:?}");
    }
}

#[test]
fn a_unit_that_fails_fails_the_step() {
    let service = Service::new();
    service.systemctl.answers("exit 1");
    let mut host = service.host(Duration::ZERO);
    for component in Component::ALL {
        assert!(host.bring(component, &service.artifact("7")).is_err(), "{component:?}");
    }
    for action in every_action() {
        assert!(host.run(action, &service.artifact("7")).is_err(), "{action:?}");
    }
    let mut nowhere = Systemd {
        systemctl: PathBuf::from("/nonexistent/systemctl"),
        ..service.host(Duration::ZERO)
    };
    assert!(nowhere
        .run(Action::Restart(Component::Media), &service.artifact("7"))
        .is_err());
}

/// It fell on the way, as when somebody else has its port. The service manager leaves a unit that is up as it is, and
/// tries one that fails to start again until it holds (`Restart=` in its file): so it is started, once, and not only told.
#[test]
fn a_component_that_falls_while_it_takes_what_differs_is_started_anew() {
    let mut service = Service::new();
    service.installed(Component::Engine);
    let looks = AtomicU32::new(0);
    service.answers_by_path(Component::Engine, move |_| {
        let is_before = looks.fetch_add(1, Ordering::Relaxed) == 0;
        if is_before {
            IS_WELL
        } else {
            IS_SICK
        }
    });
    service
        .systemctl
        .answers("case \"$*\" in *reload-or-restart*) exit 1;; esac");

    let began = Instant::now();
    let asked = renewed(&service, Component::Engine, Duration::from_millis(80));

    assert!(began.elapsed() >= Duration::from_millis(80));
    assert_eq!(
        asked,
        [
            "reload-or-restart uwu-component@engine.service",
            "restart uwu-component@engine.service"
        ]
    );
}

/// It goes on as it was, so it is not stopped for what it could not take: the step is tried again, and nothing else is
/// asked for in its place.
#[test]
fn a_component_that_could_not_take_what_differs_fails_the_step() {
    let mut service = Service::new();
    service.installed(Component::Engine);
    service.answers(Component::Engine, IS_WELL);
    service
        .systemctl
        .answers("case \"$*\" in *reload-or-restart*) exit 1;; esac");

    let ran = service
        .host(Duration::ZERO)
        .run(Action::Restart(Component::Engine), &service.artifact("7"));

    assert!(ran.is_err());
    assert_eq!(
        asked_once_it_is_told(&service, Component::Engine),
        ["reload-or-restart uwu-component@engine.service"]
    );
}

/// Nor is one that is only busy: it answers late, before the release and after it.
#[test]
fn a_component_that_is_busy_and_could_not_take_what_differs_is_not_stopped_either() {
    let mut service = Service::new();
    service.installed(Component::Engine);
    let looks = AtomicU32::new(0);
    service.answers_by_path(Component::Engine, move |_| {
        let is_late = looks.fetch_add(1, Ordering::Relaxed) < 4;
        if is_late {
            IS_SICK
        } else {
            IS_WELL
        }
    });
    service
        .systemctl
        .answers("case \"$*\" in *reload-or-restart*) exit 1;; esac");

    let ran = service
        .host(Duration::from_secs(10))
        .run(Action::Restart(Component::Engine), &service.artifact("7"));

    assert!(ran.is_err());
    assert_eq!(
        asked_once_it_is_told(&service, Component::Engine),
        ["reload-or-restart uwu-component@engine.service"]
    );
}

#[test]
fn a_host_is_healthy_when_every_installed_component_is_active_and_answers() {
    let mut service = Service::new();
    service.installed(Component::Engine);
    service.installed(Component::Media);
    service.answers(Component::Engine, "HTTP/1.1 200 OK\r\n\r\nok");
    service.answers(Component::Media, "HTTP/1.0 200 OK\r\n\r\n");

    assert!(service.is_healthy());

    assert_eq!(
        service.systemctl.asked(),
        [
            "--no-ask-password is-active --quiet uwu-component@engine.service",
            "--no-ask-password is-active --quiet uwu-component@media.service",
        ]
    );
}

/// What is wrong with a component, and how it is made so.
type Sick = (&'static str, fn(&mut Service));

#[test]
fn a_host_is_not_healthy_while_one_of_them_is_not() {
    let sick: [Sick; 5] = [
        ("it answers that it is not", |service| {
            service.answers(Component::Media, IS_SICK);
        }),
        ("it hangs up", |service| service.answers(Component::Media, "")),
        ("what answers is not it", |service| {
            service.answers(Component::Media, "SSH-2.0-OpenSSH\r\n");
        }),
        ("nothing listens", |_| {}),
        ("its unit is down", |service| {
            service.answers(Component::Media, IS_WELL);
            service.systemctl.answers("case \"$*\" in *media*) exit 3;; esac");
        }),
    ];
    for (name, make_sick) in sick {
        let mut service = Service::new();
        service.installed(Component::Engine);
        service.installed(Component::Media);
        service.answers(Component::Engine, IS_WELL);
        make_sick(&mut service);

        assert!(!service.is_healthy(), "{name}");
    }
}

/// n8n says on `/healthz` that it listens, seconds before its database is where its version needs it (measured: 5 s on an
/// empty one), and says so at every start of an engine that never gets there. Asked there, that release would be healthy.
#[test]
fn an_engine_that_listens_is_not_well_until_its_database_is_ready() {
    let mut moving = Service::new();
    moving.installed(Component::Engine);
    moving.answers_by_path(
        Component::Engine,
        |path| if path == "/healthz" { IS_WELL } else { IS_SICK },
    );
    assert!(!moving.is_healthy());

    let mut ready = Service::new();
    for component in [Component::Engine, Component::Media] {
        ready.installed(component);
        let its_own = if component == Component::Engine {
            "/healthz/readiness"
        } else {
            "/healthz"
        };
        ready.answers_by_path(component, move |path| if path == its_own { IS_WELL } else { IS_SICK });
    }
    assert!(ready.is_healthy());
}

#[test]
fn a_host_with_nothing_installed_does_not_answer() {
    assert!(!Service::new().is_healthy());
}

#[test]
fn a_component_has_the_time_to_start_and_no_more() {
    let mut service = Service::new();
    service.installed(Component::Engine);
    service.answers(Component::Engine, IS_WELL);
    // it is not up the first three times it is looked for
    service.systemctl.answers("[ \"$(wc -l < \"$0.asked\")\" -gt 3 ]");
    assert!(service.host(Duration::from_secs(10)).is_healthy());

    service.systemctl.answers("exit 3");
    let began = Instant::now();
    assert!(!service.host(Duration::from_millis(80)).is_healthy());
    assert!(began.elapsed() >= Duration::from_millis(80));

    let told = Duration::from_secs(900);
    assert_eq!(Systemd::new(service.disk.home.clone(), told).patience, told);
}
