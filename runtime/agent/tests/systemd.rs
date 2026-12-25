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

use common::machine::Disk;
use common::program::Recorded;
use uwu_agent::{Action, Component, Host, Systemd};

const RULE: &str = include_str!("../deploy/50-uwu-agent.rules");
/// What a component answers its host.
const IS_WELL: &str = "HTTP/1.1 200 OK\r\n\r\n";
const IS_SICK: &str = "HTTP/1.1 503 Service Unavailable\r\n\r\n";

/// A host with a release kept in the agent's home and `systemctl` stood in for.
struct Service {
    disk: Disk,
    systemctl: Recorded,
    doors: Vec<(Component, SocketAddr)>,
}

impl Service {
    fn new() -> Self {
        let disk = Disk::new();
        for folder in ["releases/7", "releases/8", "stacks"] {
            fs::create_dir_all(disk.home.join(folder)).unwrap_or_else(|e| panic!("{folder}: {e}"));
        }
        for sequence in ["7", "8"] {
            fs::write(disk.home.join(format!("releases/{sequence}/artifact")), sequence)
                .unwrap_or_else(|e| panic!("{e}"));
        }
        Service {
            systemctl: Recorded::new(&disk.home, "systemctl", "exit 0"),
            disk,
            doors: Vec::new(),
        }
    }

    fn artifact(&self, sequence: &str) -> PathBuf {
        self.disk.home.join("releases").join(sequence).join("artifact")
    }

    fn installed(&self, component: Component) {
        fs::write(
            self.disk.home.join("stacks").join(format!("{}.env", component.name())),
            "IMAGE_APP=x",
        )
        .unwrap_or_else(|e| panic!("{e}"));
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
            pace: Duration::from_millis(5),
        }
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
    said.filter(|line| !line.starts_with("is-active "))
        .map(str::to_owned)
        .collect()
}

/// A component told to start again, on a host that waits `patience` for it.
fn renewed(service: &Service, component: Component, patience: Duration) -> Vec<String> {
    let ran = service
        .host(patience)
        .run(Action::Restart(component), &service.artifact("7"));
    assert!(ran.is_ok(), "{ran:?}");
    changes(service)
}

#[test]
fn whatever_it_does_starts_the_one_unit_that_has_it_to_do_and_says_nothing_of_the_release() {
    let service = Service::new();
    let mut host = service.host(Duration::ZERO);

    do_everything(&mut host, &service.artifact("7"));

    assert_eq!(
        service.systemctl.asked(),
        [
            "--no-ask-password start uwu-fetch@engine.service",
            "--no-ask-password start uwu-fetch@media.service",
            "--no-ask-password start uwu-fetch@vault-runtime.service",
            "--no-ask-password start uwu-install@engine.service",
            "--no-ask-password restart uwu-component@engine.service",
            "--no-ask-password start uwu-install@media.service",
            "--no-ask-password restart uwu-component@media.service",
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

    for service in [down, gone] {
        let asked = renewed(&service, Component::Engine, Duration::from_secs(10));
        assert_eq!(asked, ["restart uwu-component@engine.service"]);
    }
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
    granted.sort();
    assert_eq!(granted.len(), 12);
    assert_eq!(granted, asked);
}

#[test]
fn root_is_handed_the_release_it_is_asked_for_whichever_was_handed_before() {
    let service = Service::new();
    let mut host = service.host(Duration::ZERO);
    let handed = || fs::read_to_string(service.disk.home.join("handed/artifact")).unwrap_or_else(|e| panic!("{e}"));

    for (brought, installed) in [("7", "8"), ("8", "7"), ("7", "7")] {
        host.bring(Component::Engine, &service.artifact(brought))
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(handed(), brought);
        host.run(Action::Install(Component::Engine), &service.artifact(installed))
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(handed(), installed);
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

/// Its containers may be half made anew: the step is tried again, and nothing else is asked for in its place.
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
    assert_eq!(changes(&service), ["reload-or-restart uwu-component@engine.service"]);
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
