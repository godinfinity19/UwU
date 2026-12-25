//! The agent's hands on a real host: what it asks of the service manager, word for word, and when it says the host
//! answers. No systemd runs in this container, so `systemctl` is a recorded stand-in; the loopback answers are real.

mod common;

use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener};
use std::path::PathBuf;
use std::thread;
use std::time::{Duration, Instant};

use common::machine::Disk;
use common::program::Recorded;
use uwu_agent::{Action, Component, Host, Systemd};

const RULE: &str = include_str!("../deploy/50-uwu-agent.rules");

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

/// Everything the agent may be told to do, on every component there is.
fn every_action() -> Vec<Action> {
    let all = Component::ALL.into_iter();
    all.flat_map(|c| [Action::Install(c), Action::Restart(c)]).collect()
}

#[test]
fn an_action_starts_the_one_unit_it_has_and_says_nothing_of_the_release() {
    let service = Service::new();
    let mut host = service.host(Duration::ZERO);

    for action in every_action() {
        host.run(action, &service.artifact("7"))
            .unwrap_or_else(|e| panic!("{e}"));
    }

    assert_eq!(
        service.systemctl.asked(),
        [
            "--no-ask-password start uwu-install@engine.service",
            "--no-ask-password restart uwu-component@engine.service",
            "--no-ask-password start uwu-install@media.service",
            "--no-ask-password restart uwu-component@media.service",
            "--no-ask-password start uwu-install@vault-runtime.service",
            "--no-ask-password restart uwu-component@vault-runtime.service",
        ]
    );
}

#[test]
fn the_host_s_rule_names_exactly_what_the_agent_asks_for() {
    let service = Service::new();
    let mut host = service.host(Duration::ZERO);
    for action in every_action() {
        host.run(action, &service.artifact("7"))
            .unwrap_or_else(|e| panic!("{e}"));
    }
    let mut asked: Vec<String> = service
        .systemctl
        .asked()
        .iter()
        .map(|line| line.trim_start_matches("--no-ask-password ").to_owned())
        .collect();

    let mut granted: Vec<String> = RULE
        .lines()
        .filter_map(|line| line.trim().strip_prefix('"')?.split('"').next())
        .map(str::to_owned)
        .collect();

    asked.sort();
    granted.sort();
    assert_eq!(granted, asked);
}

#[test]
fn an_install_hands_root_the_release_it_is_of_whichever_was_handed_before() {
    let service = Service::new();
    let mut host = service.host(Duration::ZERO);
    let handed = service.disk.home.join("handed");

    for sequence in ["7", "8", "8", "7"] {
        host.run(Action::Install(Component::Engine), &service.artifact(sequence))
            .unwrap_or_else(|e| panic!("{e}"));
        let artifact = fs::read_to_string(handed.join("artifact")).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(artifact, sequence);
    }
}

#[test]
fn a_unit_that_fails_fails_the_step() {
    let service = Service::new();
    service.systemctl.answers("exit 1");
    let mut host = service.host(Duration::ZERO);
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
            service.answers(Component::Media, "HTTP/1.1 503 Service Unavailable\r\n\r\n");
        }),
        ("it hangs up", |service| service.answers(Component::Media, "")),
        ("what answers is not it", |service| {
            service.answers(Component::Media, "SSH-2.0-OpenSSH\r\n");
        }),
        ("nothing listens", |_| {}),
        ("its unit is down", |service| {
            service.answers(Component::Media, "HTTP/1.1 200 OK\r\n\r\n");
            service.systemctl.answers("case \"$*\" in *media*) exit 3;; esac");
        }),
    ];
    for (name, make_sick) in sick {
        let mut service = Service::new();
        service.installed(Component::Engine);
        service.installed(Component::Media);
        service.answers(Component::Engine, "HTTP/1.1 200 OK\r\n\r\n");
        make_sick(&mut service);

        assert!(!service.is_healthy(), "{name}");
    }
}

/// n8n says on `/healthz` that it listens, seconds before its database is where its version needs it (measured: 5 s on an
/// empty one), and says so at every start of an engine that never gets there. Asked there, that release would be healthy.
#[test]
fn an_engine_that_listens_is_not_well_until_its_database_is_ready() {
    const YES: &str = "HTTP/1.1 200 OK\r\n\r\n";
    const NOT_YET: &str = "HTTP/1.1 503 Service Unavailable\r\n\r\n";
    let mut moving = Service::new();
    moving.installed(Component::Engine);
    moving.answers_by_path(Component::Engine, |path| if path == "/healthz" { YES } else { NOT_YET });
    assert!(!moving.is_healthy());

    let mut ready = Service::new();
    for component in [Component::Engine, Component::Media] {
        ready.installed(component);
        let its_own = if component == Component::Engine {
            "/healthz/readiness"
        } else {
            "/healthz"
        };
        ready.answers_by_path(component, move |path| if path == its_own { YES } else { NOT_YET });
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
    service.answers(Component::Engine, "HTTP/1.1 200 OK\r\n\r\n");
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
