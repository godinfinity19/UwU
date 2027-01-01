//! A gate with a database, a provider and a disk that do as a test says, and remember what they were asked.

#![allow(clippy::unwrap_used, clippy::expect_used, dead_code)]

use std::io;
use std::net::{IpAddr, Ipv4Addr};
use std::sync::{Arc, Mutex, MutexGuard};

use uwu_provider::gate::{Gate, Parts, Said};
use uwu_provider::journal::{Closed, Dispatch, Fault, HostOpened, HostToken, Journal, On, Receipt, Sending, Settled};
use uwu_provider::ledger::{Ledger, Page};
use uwu_provider::limits::{Limits, Terms};
use uwu_provider::log::Log;
use uwu_provider::servers::{Named, NewServer, Ordered, Provider, Server, Trouble, Wipe};
use uwu_provider::wire::{Allocation, Answer, Command, Kind, Order, Refusal, Seen, Status};
use uwu_provider::Day;

/// The one-use token the database hands out for a new host. Tests look for it where it may stand and where it may
/// not.
pub const TOKEN: &str = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
/// Noon of 30 December 2026.
pub const NOON: u64 = 1_798_632_000_000;
/// In milliseconds, as every clock here counts.
pub const HOUR: u64 = 3_600_000;
pub const DAY: u64 = 24 * HOUR;

/// An allocation that differs from the others in its last two figures.
pub fn allocation(last: u8) -> Allocation {
    Allocation::parse(&format!("6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f{last:02x}")).unwrap()
}

/// The first try of a command, in the allocation's first generation.
pub fn order(kind: Kind, last: u8) -> Order {
    Order {
        kind,
        allocation: allocation(last),
        generation: 1,
        attempt: 1,
    }
}

/// The name an allocation's server carries at the provider.
pub fn name(last: u8) -> String {
    format!("uwu-prod-{}", allocation(last))
}

/// What the database asks for unless a test changes it: inside the trial's limits, at the price they name.
pub fn terms() -> Terms {
    Terms {
        product: "V153".to_owned(),
        region: "EU".to_owned(),
        monthly_cents: 550,
    }
}

/// A day as the wire writes it, "2027-01-30".
pub fn day(text: &str) -> Day {
    Day::parse(text).unwrap()
}

/// A server as the provider shows one that was ordered on `terms`.
pub fn server(id: &str, name: &str) -> Server {
    Server {
        id: id.to_owned(),
        name: name.to_owned(),
        status: Status::Running,
        ipv4: Some(Ipv4Addr::new(192, 0, 2, 7)),
        ends_on: None,
        product: Some("V153".to_owned()),
        region: Some("EU".to_owned()),
        has_add_ons: false,
    }
}

/// One command in the database: reserved, then given its receipt, then closed.
pub struct Row {
    pub order: Order,
    pub is_reserved: bool,
    pub receipt: Option<(i64, u64)>,
    pub settled: Option<Settled>,
}

/// What the database holds and what it is made to say.
pub struct Books {
    pub rows: Vec<Row>,
    pub provider: String,
    pub terms: Terms,
    /// Said to the next command in place of what the rows say.
    pub dispatch: Option<Dispatch>,
    pub host: HostOpened,
    pub is_heard: bool,
    pub addresses: Vec<(Allocation, IpAddr)>,
    /// The calls that fail, by name.
    pub down: Vec<&'static str>,
    pub calls: Vec<&'static str>,
    pub now: u64,
}

/// The database the gate speaks to. It counts nothing: a refusal of its own is set in `Books::dispatch`.
pub struct Database(Arc<Mutex<Books>>);

impl Database {
    /// Notes the call, and fails it where a test said it is down.
    fn call(&self, name: &'static str) -> Result<MutexGuard<'_, Books>, Fault> {
        let mut books = self.0.lock().unwrap();
        books.calls.push(name);
        if books.down.contains(&name) {
            return Err(Fault::Refused("the call"));
        }
        Ok(books)
    }
}

/// A receipt is given once for a command, and an end or a wipe is told the server of the allocation's last accepted
/// order.
impl Journal for Database {
    fn dispatch(&mut self, order: &Order) -> Result<Dispatch, Fault> {
        let mut books = self.call("dispatch")?;
        if let Some(said) = books.dispatch.take() {
            return Ok(said);
        }
        let ordered = |row: &Row| row.order.kind == Kind::Create && row.order.allocation == order.allocation;
        let reference = books
            .rows
            .iter()
            .rev()
            .filter(|row| ordered(row))
            .find_map(|row| match &row.settled {
                Some(Settled::Accepted { server, .. }) => Some(server.clone()),
                _ => None,
            });
        let on = match (order.kind, reference) {
            (Kind::Create, _) => On::Terms(books.terms.clone()),
            (_, Some(server)) => On::Server(server),
            (_, None) => return Ok(Dispatch::No(Refusal::NoServer)),
        };
        let (now, provider) = (books.now, books.provider.clone());
        let next = i64::try_from(books.rows.len()).unwrap() + 100;
        let Some(row) = books.rows.iter_mut().find(|row| &row.order == order) else {
            return Ok(Dispatch::No(Refusal::Unreserved));
        };
        if row.receipt.is_some() {
            return Ok(Dispatch::Repeat);
        }
        row.receipt = Some((next, now));
        row.is_reserved = false;
        Ok(Dispatch::Leave {
            receipt: next,
            provider,
            on,
        })
    }

    fn settle(&mut self, receipt: i64, settled: &Settled) -> Result<bool, Fault> {
        let mut books = self.call("settle")?;
        let row = books
            .rows
            .iter_mut()
            .find(|row| row.receipt.is_some_and(|(id, _)| id == receipt));
        let row = row.expect("a receipt that was given");
        let same = row.settled.as_ref().is_none_or(|before| before == settled);
        if same {
            row.settled = Some(settled.clone());
        }
        Ok(same)
    }

    fn hand_back(&mut self, receipt: i64) -> Result<bool, Fault> {
        let mut books = self.call("hand_back")?;
        let mut given = books.rows.iter_mut();
        let Some(row) = given.find(|row| row.receipt.is_some_and(|(id, _)| id == receipt)) else {
            return Ok(true);
        };
        if row.settled.is_some() {
            return Ok(false);
        }
        row.receipt = None;
        Ok(true)
    }

    fn sendings(&mut self, allocation: &Allocation) -> Result<Vec<Sending>, Fault> {
        let books = self.call("sendings")?;
        let of_allocation = books.rows.iter().filter(|row| &row.order.allocation == allocation);
        Ok(of_allocation
            .map(|row| Sending {
                kind: row.order.kind,
                generation: row.order.generation,
                attempt: row.order.attempt,
                is_reserved: row.is_reserved,
                receipt: row.receipt.map(|(id, given_at)| Receipt {
                    id,
                    given_at,
                    answer: row.settled.as_ref().map(|settled| match settled {
                        Settled::Accepted { server, .. } => Closed::Accepted(server.clone()),
                        Settled::Refused => Closed::Refused,
                    }),
                }),
            })
            .collect())
    }

    fn address(&mut self, allocation: &Allocation, address: IpAddr) -> Result<(), Fault> {
        self.call("address")?.addresses.push((allocation.clone(), address));
        Ok(())
    }

    fn open_host(&mut self, _: &Allocation, _: i64) -> Result<HostOpened, Fault> {
        Ok(self.call("open_host")?.host.clone())
    }

    fn is_host_heard(&mut self, _: &Allocation) -> Result<bool, Fault> {
        Ok(self.call("is_host_heard")?.is_heard)
    }
}

/// How the provider takes the next command that costs or destroys.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Takes {
    It,
    /// It gives a server of another product.
    Otherwise,
    Not,
    /// It does it, and its answer is lost.
    ItUnheard,
    /// The command itself is lost.
    Nothing,
}

/// What the provider holds, and everything it was sent.
pub struct Account {
    pub servers: Vec<Server>,
    /// Left out of the list, and there when asked for by id.
    pub unlisted: Vec<String>,
    pub takes: Takes,
    /// The calls that are not answered, by name.
    pub down: Vec<&'static str>,
    pub sent: Vec<String>,
    pub first_boots: Vec<String>,
    pub wipes: Vec<(String, String)>,
    next: u32,
}

/// The provider the gate speaks to. It sees the disk, to check that a command was written down before it left.
pub struct Provided {
    account: Arc<Mutex<Account>>,
    disk: Arc<Mutex<Disk>>,
}

impl Provided {
    /// The account, unless a test said that this call goes unanswered.
    fn read(&self, name: &'static str) -> Result<MutexGuard<'_, Account>, Trouble> {
        let account = self.account.lock().unwrap();
        if account.down.contains(&name) {
            return Err(Trouble::Lost("no answer".to_owned()));
        }
        Ok(account)
    }

    /// Takes a command, once the record on the disk says it leaves.
    fn write(&self, sent: String, order: &str) -> (MutexGuard<'_, Account>, Result<(), Trouble>) {
        let kept = String::from_utf8(self.disk.lock().unwrap().bytes.clone()).unwrap();
        let last = kept.lines().last().unwrap().to_owned();
        assert!(
            last.contains(r#""what":"sent""#) && last.contains(order),
            "it left first: {last}"
        );
        let mut account = self.account.lock().unwrap();
        account.sent.push(sent);
        let answer = match account.takes {
            Takes::It | Takes::Otherwise => Ok(()),
            Takes::Not => Err(Trouble::Refused(format!("refused {TOKEN}"))),
            Takes::ItUnheard | Takes::Nothing => Err(Trouble::Lost("no answer".to_owned())),
        };
        (account, answer)
    }
}

/// An order makes a server, an end dates it and a wipe is kept under its request, whenever `Account::takes` says it
/// was done.
impl Provider for Provided {
    type Orderer = ();
    type Ender = ();
    type Wiper = ();

    fn orderer(&self) -> Result<(), Trouble> {
        self.read("sign_in").map(drop)
    }

    fn ender(&self) -> Result<(), Trouble> {
        self.read("sign_in").map(drop)
    }

    fn wiper(&self) -> Result<(), Trouble> {
        self.read("sign_in").map(drop)
    }

    fn has_system(&self) -> Result<bool, Trouble> {
        Ok(true)
    }

    fn named(&self, name: &str) -> Result<Named, Trouble> {
        let account = self.read("named")?;
        let mut named = account.servers.iter().filter(|server| server.name == name);
        Ok(match (named.next(), named.next()) {
            (None, _) => Named::Nothing,
            (Some(server), None) => Named::One(server.clone()),
            _ => Named::Several,
        })
    }

    fn server(&self, id: &str) -> Result<Option<Server>, Trouble> {
        let account = self.read("server")?;
        Ok(account.servers.iter().find(|server| server.id == id).cloned())
    }

    fn servers(&self) -> Result<Vec<Server>, Trouble> {
        let account = self.read("servers")?;
        let listed = account
            .servers
            .iter()
            .filter(|server| !account.unlisted.contains(&server.id));
        Ok(listed.cloned().collect())
    }

    fn order(&self, (): (), new: &NewServer<'_>) -> Result<Ordered, Trouble> {
        let (mut account, answer) = self.write(format!("order {}", new.name), "create");
        account.first_boots.push(new.first_boot.to_owned());
        let id = account.next.to_string();
        let mut made = server(&id, new.name);
        made.product = Some(match account.takes {
            Takes::Otherwise => "V999".to_owned(),
            _ => new.terms.product.clone(),
        });
        let as_asked = made.is_on(new.terms);
        if !matches!(account.takes, Takes::Not | Takes::Nothing) {
            account.next += 1;
            account.servers.push(made);
        }
        answer.map(|()| Ordered { server: id, as_asked })
    }

    fn cancel(&self, (): (), id: &str) -> Result<Day, Trouble> {
        let (mut account, answer) = self.write(format!("cancel {id}"), "cancel");
        let on = day("2027-01-30");
        if !matches!(account.takes, Takes::Not | Takes::Nothing) {
            let server = account.servers.iter_mut().find(|server| server.id == id).unwrap();
            server.ends_on = Some(on.clone());
        }
        answer.map(|()| on)
    }

    fn wipe(&self, (): (), wipe: &Wipe<'_>) -> Result<(), Trouble> {
        let (mut account, answer) = self.write(format!("wipe {}", wipe.server), "reinstall");
        account.first_boots.push(wipe.first_boot.to_owned());
        if !matches!(account.takes, Takes::Not | Takes::Nothing) {
            account.wipes.push((wipe.server.to_owned(), wipe.request.to_owned()));
        }
        answer
    }

    fn was_wiped(&self, id: &str, request: &str) -> Result<bool, Trouble> {
        let wipe = (id.to_owned(), request.to_owned());
        Ok(self.read("was_wiped")?.wipes.contains(&wipe))
    }
}

/// The file the record is kept in.
#[derive(Default)]
pub struct Disk {
    pub bytes: Vec<u8>,
    /// The lines it still takes, none for as many as come.
    pub room: Option<usize>,
}

/// The record's way onto that disk.
struct Sheet(Arc<Mutex<Disk>>);

/// Takes a line while there is room, and says the disk is full after.
impl Page for Sheet {
    fn keep(&mut self, line: &[u8]) -> io::Result<()> {
        let mut disk = self.0.lock().unwrap();
        match &mut disk.room {
            Some(0) => return Err(io::Error::from(io::ErrorKind::StorageFull)),
            Some(room) => *room -= 1,
            None => {}
        }
        disk.bytes.extend_from_slice(line);
        Ok(())
    }
}

/// Where the log goes, for a test to read back.
#[derive(Clone, Default)]
pub struct Paper(Arc<Mutex<Vec<u8>>>);

impl Paper {
    pub fn text(&self) -> String {
        String::from_utf8(self.0.lock().unwrap().clone()).unwrap()
    }
}

impl io::Write for Paper {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// A gate with all it stands between, and a hand on each for the test.
pub struct World {
    pub gate: Gate<Database, Provided>,
    books: Arc<Mutex<Books>>,
    account: Arc<Mutex<Account>>,
    disk: Arc<Mutex<Disk>>,
    log: Paper,
    limits: String,
}

/// The limits file of a trial: one server, 20 euro a month.
pub fn limits(change: impl Fn(&mut serde_json::Value)) -> String {
    let mut file = serde_json::json!({
        "v": 1,
        "provider": "contabo",
        "environment": "prod",
        "products": { "V153": 550, "V154": 1_400 },
        "regions": ["EU"],
        "servers": 1,
        "monthlyCents": 2_000,
        "ordersADay": 2,
        "endsADay": 2,
        "wipesADay": 0,
        "neverTouch": ["777"],
        "agent": {
            "door": "https://dashboard.example.test",
            "program": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
            "signer": "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo",
        },
    });
    change(&mut file);
    file.to_string()
}

impl World {
    /// A gateway of a trial's limits, whose record was opened at noon.
    pub fn new() -> Self {
        World::with(&limits(|_| {}))
    }

    /// The same under other limits, in the words of the file.
    pub fn with(limits: &str) -> Self {
        let disk = Arc::new(Mutex::new(Disk::default()));
        let first = std::env::temp_dir().join(format!("uwu-gate-{}-{:p}", std::process::id(), Arc::as_ptr(&disk)));
        drop(Ledger::create(&first, NOON, Vec::new()).unwrap());
        disk.lock().unwrap().bytes = std::fs::read(&first).unwrap();
        std::fs::remove_file(&first).unwrap();
        let books = Arc::new(Mutex::new(Books {
            rows: Vec::new(),
            provider: "contabo".to_owned(),
            terms: terms(),
            dispatch: None,
            host: HostOpened::Opened(HostToken::parse(TOKEN).unwrap()),
            is_heard: false,
            addresses: Vec::new(),
            down: Vec::new(),
            calls: Vec::new(),
            now: NOON + HOUR,
        }));
        let account = Arc::new(Mutex::new(Account {
            servers: Vec::new(),
            unlisted: Vec::new(),
            takes: Takes::It,
            down: Vec::new(),
            sent: Vec::new(),
            first_boots: Vec::new(),
            wipes: Vec::new(),
            next: 42,
        }));
        let log = Paper::default();
        World {
            gate: gate(limits, &books, &account, &disk, &log),
            books,
            account,
            disk,
            log,
            limits: limits.to_owned(),
        }
    }

    /// The program started again, from what the disk holds.
    pub fn start_again(&mut self) {
        self.gate = gate(&self.limits, &self.books, &self.account, &self.disk, &self.log);
    }

    /// What the database holds, open to a change.
    pub fn books(&self) -> MutexGuard<'_, Books> {
        self.books.lock().unwrap()
    }

    /// What the provider holds, open to a change.
    pub fn account(&self) -> MutexGuard<'_, Account> {
        self.account.lock().unwrap()
    }

    /// The record's disk, to read, to spoil or to fill.
    pub fn disk(&self) -> MutexGuard<'_, Disk> {
        self.disk.lock().unwrap()
    }

    /// Every line logged so far.
    pub fn log(&self) -> String {
        self.log.text()
    }

    /// Time passes, in milliseconds.
    pub fn later(&self, by: u64) {
        self.books().now += by;
    }

    /// The database holds `order` as reserved, anew when it was handed back.
    pub fn reserve(&self, order: &Order) {
        let mut books = self.books();
        books.rows.retain(|row| &row.order != order || row.receipt.is_some());
        books.rows.push(Row {
            order: order.clone(),
            is_reserved: true,
            receipt: None,
            settled: None,
        });
    }

    /// Sends a command as it stands, reserved or not.
    pub fn send(&self, order: &Order) -> Answer {
        self.answer(&Command::Send(order.clone()))
    }

    /// Reserves `order` and sends it.
    pub fn ask(&self, order: &Order) -> Answer {
        self.reserve(order);
        self.send(order)
    }

    /// Asks what became of a command, as Rust Ops does after a lost answer.
    pub fn outcome(&self, order: &Order) -> Answer {
        self.answer(&Command::Outcome(order.clone()))
    }

    /// What is seen of an allocation's server, or none when it could not be read.
    pub fn lookup(&self, last: u8) -> Option<Seen> {
        match self.gate.take(&Command::Lookup(allocation(last))) {
            Said::Seen(seen) => Some(seen),
            Said::Unread => None,
            Said::Answer(answer) => panic!("a lookup was answered {answer:?}"),
        }
    }

    /// Every command that reached the provider, in order.
    pub fn sent(&self) -> Vec<String> {
        self.account().sent.clone()
    }

    /// How the database holds the receipt of `order`.
    pub fn settled(&self, order: &Order) -> Option<Settled> {
        let books = self.books();
        let row = books.rows.iter().find(|row| &row.order == order);
        row.and_then(|row| row.settled.clone())
    }

    /// Whether the database holds a receipt of `order`, open or closed.
    pub fn has_receipt(&self, order: &Order) -> bool {
        let books = self.books();
        books
            .rows
            .iter()
            .any(|row| &row.order == order && row.receipt.is_some())
    }

    /// What the record says, after its opening.
    pub fn record(&self) -> Vec<String> {
        let kept = String::from_utf8(self.disk().bytes.clone()).unwrap();
        let what = |line: &str| {
            let line: serde_json::Value = serde_json::from_str(line).unwrap();
            line["entry"]["what"].as_str().unwrap().to_owned()
        };
        kept.lines().skip(1).map(what).collect()
    }

    /// The gate's answer to a command that is no lookup.
    fn answer(&self, command: &Command) -> Answer {
        match self.gate.take(command) {
            Said::Answer(answer) => answer,
            said => panic!("a command was answered {said:?}"),
        }
    }
}

/// A gate over what the test holds, its record read from the disk as at a start.
fn gate(
    limits: &str,
    books: &Arc<Mutex<Books>>,
    account: &Arc<Mutex<Account>>,
    disk: &Arc<Mutex<Disk>>,
    log: &Paper,
) -> Gate<Database, Provided> {
    let bytes = disk.lock().unwrap().bytes.clone();
    let time = Arc::clone(books);
    Gate::new(Parts {
        limits: Limits::parse(limits.as_bytes()).unwrap(),
        journal: Database(Arc::clone(books)),
        ledger: Ledger::over(Box::new(Sheet(Arc::clone(disk))), &bytes).unwrap(),
        provider: Provided {
            account: Arc::clone(account),
            disk: Arc::clone(disk),
        },
        log: Arc::new(Log::new(log.clone())),
        clock: Box::new(move || time.lock().unwrap().now),
    })
}

/// The answer that names the server.
pub fn accepted(server: &str) -> Answer {
    Answer::Accepted(server.to_owned())
}

/// How the database closes an accepted order, which has no end date.
pub fn taken(server: &str) -> Option<Settled> {
    Some(Settled::Accepted {
        server: server.to_owned(),
        ends_on: None,
    })
}
