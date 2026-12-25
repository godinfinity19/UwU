//! A managed server in memory but for its disk: the program on it, its machine and the product it asks. The crypto and
//! Root's half of an install are real, and the machine goes down wherever a test says.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;
use std::rc::Rc;

use uwu_agent::{
    Action, Answer, Ask, Component, Ended, Envelope, Generation, Home, Host, Manifest, Prepared, Product, Program,
    Sequence, Turn, Unheard,
};

use super::issued::{enrollment, issue, manifest, signer_hex, stack_of, Issued};
use super::machine::{Disk, Machine};
use super::root::Root;
use super::{release, NOW};

/// The stack of a release whose media service is of `version`, beside the one engine all of them have: a release that
/// moves an engine on has no way back for it (`moved_on.rs`), and what is told and written of one is told here.
pub fn with_media(version: char) -> Vec<u8> {
    stack_of(&[(Component::Engine, 'e'), (Component::Media, version)])
}

/// The product's side of the door: the newest release of the host's generation while nobody reported it, and the first
/// report of each release of that generation. It knows no other by its number.
#[derive(Default)]
pub struct Office {
    pub generation: u64,
    pub newest: Option<(u64, Issued)>,
    /// The generation each release was offered under.
    pub offered: BTreeMap<u64, u64>,
    pub reports: BTreeMap<u64, Ended>,
    /// Work of the customer's is under way: a release that waits for a host is not offered to it.
    pub is_at_work: bool,
    pub turned_away: bool,
    /// The asks that arrive and whose answers are lost, by their names.
    pub lost: Vec<&'static str>,
    pub asked: Vec<String>,
}

#[derive(Clone)]
pub struct Door(pub Rc<RefCell<Office>>);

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
            if office.offered.get(&sequence) == Some(&office.generation) {
                office.reports.entry(sequence).or_insert(ended);
            }
        }
        if let Some(at) = office.lost.iter().position(|lost| *lost == name) {
            office.lost.remove(at);
            return Err(Unheard::Silent);
        }
        let generation = Generation(office.generation);
        let Office { newest, reports, .. } = &*office;
        let unreported = newest
            .as_ref()
            .filter(|(sequence, _)| name == "newest" && !reports.contains_key(sequence));
        let Some((sequence, issued)) = unreported else {
            return Ok(Answer::Held(generation));
        };
        if office.is_at_work {
            return Ok(Answer::Later);
        }
        let release = Sequence(*sequence);
        let offered = Envelope {
            release,
            manifest: issued.manifest.clone(),
            signature: issued.signature.clone(),
            artifact: issued.artifact.clone(),
        };
        office.offered.insert(release.0, generation.0);
        Ok(Answer::Release(generation, offered))
    }
}

/// The machine the program works on, which outlives the program.
#[derive(Clone)]
pub struct Shared(Rc<RefCell<Machine>>);

impl Host for Shared {
    fn now_ms(&self) -> u64 {
        self.0.borrow().now_ms()
    }

    fn can_take(&self, component: Component, artifact: &Path) -> io::Result<bool> {
        self.0.borrow().can_take(component, artifact)
    }

    fn bring(&mut self, component: Component, artifact: &Path) -> io::Result<()> {
        self.0.borrow_mut().bring(component, artifact)
    }

    fn run(&mut self, action: Action, artifact: &Path) -> io::Result<()> {
        self.0.borrow_mut().run(action, artifact)
    }

    fn is_healthy(&mut self) -> bool {
        self.0.borrow_mut().is_healthy()
    }
}

/// A managed server: its disk, its machine and the product it asks.
pub struct Server {
    pub disk: Disk,
    pub machine: Rc<RefCell<Machine>>,
    pub office: Rc<RefCell<Office>>,
    pub prepared: String,
    pub said: Vec<String>,
}

impl Server {
    pub fn new() -> Self {
        Server::prepared_with(&enrollment(Some(&signer_hex())))
    }

    pub fn prepared_with(prepared: &str) -> Self {
        let machine = Machine {
            root: Some(Root::prepared(prepared)),
            ..Machine::new()
        };
        Server {
            disk: Disk::new(),
            machine: Rc::new(RefCell::new(machine)),
            office: Rc::new(RefCell::new(Office {
                generation: 3,
                ..Office::default()
            })),
            prepared: prepared.to_owned(),
            said: Vec::new(),
        }
    }

    /// Release number `sequence`, issued `with_media` of `version`, going back to the release `back`.
    pub fn issue(&self, sequence: u64, version: char, back: Option<u64>) {
        let artifact = with_media(version);
        let back = back.map(|sequence| release(&format!("2026.12.24-{sequence}")));
        self.offer(&manifest(sequence, back, &artifact), &artifact);
    }

    pub fn offer(&self, manifest: &Manifest, artifact: &[u8]) {
        self.office.borrow_mut().newest = Some((manifest.sequence.0, issue(manifest, artifact)));
    }

    pub fn program<W: io::Write>(&self, out: W) -> Program<Door, Shared, W> {
        self.program_on(self.disk.open(), self.host(), out)
    }

    pub fn host(&self) -> Shared {
        Shared(self.machine.clone())
    }

    /// The program with another home or another host than the ones in memory.
    pub fn program_on<H: Host, W: io::Write>(&self, home: Home, host: H, out: W) -> Program<Door, H, W> {
        let prepared = Prepared::read(self.prepared.as_bytes()).unwrap_or_else(|_| panic!("not prepared"));
        Program::new(prepared, Door(self.office.clone()), home, host, out)
    }

    /// One start of the agent, for as many turns; false when the host went down under it.
    pub fn run(&mut self, turns: usize) -> bool {
        let mut lines = Vec::new();
        let run = self.disk.power(|| {
            let mut program = self.program(&mut lines);
            for _ in 0..turns {
                if program.turn(|| NOW).unwrap_or_else(|e| panic!("{e}")) == Turn::TurnedAway {
                    break;
                }
            }
        });
        self.said
            .extend(String::from_utf8_lossy(&lines).lines().map(str::to_owned));
        if let (None, Some(root)) = (&run, &self.machine.borrow().root) {
            root.cut();
        }
        run.is_some()
    }

    /// The agent started again, as its service manager does, until it stood through a whole start.
    pub fn run_until_it_stands(&mut self, turns: usize) {
        for _ in 0..40 {
            if self.run(turns) {
                return;
            }
        }
        panic!("the agent never stood: {:?}", self.machine.borrow().asked);
    }

    pub fn reports(&self) -> Vec<(u64, Ended)> {
        self.office.borrow().reports.clone().into_iter().collect()
    }

    pub fn runs(&self, version: char) -> bool {
        let machine = self.machine.borrow();
        [Component::Engine, Component::Media]
            .iter()
            .all(|c| machine.runs(*c) == Some(&with_media(version)[..]))
    }

    /// The agent's journal, as it stands on the disk.
    pub fn journal(&self) -> String {
        fs::read_to_string(self.disk.home.join("journal")).unwrap_or_else(|e| panic!("the journal: {e}"))
    }

    pub fn asked_of_the_machine(&self) -> usize {
        self.machine.borrow().asked.len()
    }

    pub fn said(&self, what: &str) -> usize {
        self.said.iter().filter(|line| line.contains(what)).count()
    }
}
