//! The whole way of an order, with nothing left out but the provider: Rust Ops' step and its signed requests, the
//! gateway's door, gate and record, and both sides' own roles on a real Postgres. Every guard is asked here from the
//! outside, as somebody who holds one part of the system would ask it. `scripts/sql-race/ops-journal.sh` boots that
//! Postgres and runs these.

#![allow(clippy::unwrap_used, clippy::expect_used)]

#[path = "../../ops/tests/cluster/mod.rs"]
mod cluster;

use std::net::{Ipv4Addr, TcpListener};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use cluster::{database, Admin};
use uwu_database::NoTls;
use uwu_ops::{
    reconcile, AllocationId, Answer, At, CommandKind, CommandProvider, Controller, Desired, DesiredState, Endpoint,
    Generation, Holder, Intent, Outcome, Policy, PostgresJournal, Provider as Commands, ProviderRef, RequestKey, Step,
};
use uwu_protocol::PublicKey;
use uwu_provider::door::{Door, MANNERS};
use uwu_provider::gate::{Gate, Parts};
use uwu_provider::journal::PostgresJournal as GatewayJournal;
use uwu_provider::ledger::Ledger;
use uwu_provider::limits::Limits;
use uwu_provider::log::Log;
use uwu_provider::servers::{Named, NewServer, Ordered, Provider, Server, Trouble, Wipe};
use uwu_provider::wire::Status;
use uwu_provider::Day;

/// One row holds the database's limits for them all, so these tests take turns.
static LIMITS: Mutex<()> = Mutex::new(());

/// The seed of the key Rust Ops signs with here, whose public half the gateway's door knows.
const RUST_OPS: [u8; 32] = [7; 32];

/// What the provider has and what it was asked.
#[derive(Default)]
struct Shelf {
    servers: Vec<Server>,
    sent: Vec<String>,
    /// It does as asked and its answer never arrives.
    is_unheard: bool,
}

/// The provider: what was ordered stands on its shelf.
#[derive(Clone, Default)]
struct Shop(Arc<Mutex<Shelf>>);

impl Shop {
    /// The shelf, to read or to change.
    fn shelf(&self) -> MutexGuard<'_, Shelf> {
        self.0.lock().unwrap()
    }

    /// The commands that reached it, in order.
    fn sent(&self) -> Vec<String> {
        self.shelf().sent.clone()
    }

    /// The answer, or none of it where the shop goes unheard.
    fn heard<T>(shelf: &Shelf, answer: T) -> Result<T, Trouble> {
        if shelf.is_unheard {
            return Err(Trouble::Lost("no answer".to_owned()));
        }
        Ok(answer)
    }
}

/// Everything it is asked for it does at once, whoever asks: what may be asked is the gateway's to say.
impl Provider for Shop {
    type Orderer = ();
    type Ender = ();
    type Wiper = ();

    fn orderer(&self) -> Result<(), Trouble> {
        Ok(())
    }

    fn ender(&self) -> Result<(), Trouble> {
        Ok(())
    }

    fn wiper(&self) -> Result<(), Trouble> {
        Ok(())
    }

    fn has_system(&self) -> Result<bool, Trouble> {
        Ok(true)
    }

    fn named(&self, name: &str) -> Result<Named, Trouble> {
        let shelf = self.shelf();
        let mut under = shelf.servers.iter().filter(|server| server.name == name);
        Ok(match (under.next(), under.next()) {
            (None, _) => Named::Nothing,
            (Some(server), None) => Named::One(server.clone()),
            _ => Named::Several,
        })
    }

    fn server(&self, id: &str) -> Result<Option<Server>, Trouble> {
        Ok(self.shelf().servers.iter().find(|server| server.id == id).cloned())
    }

    fn servers(&self) -> Result<Vec<Server>, Trouble> {
        Ok(self.shelf().servers.clone())
    }

    fn order(&self, (): (), new: &NewServer<'_>) -> Result<Ordered, Trouble> {
        let mut shelf = self.shelf();
        shelf.sent.push(format!("order {}", new.name));
        let id = provider_id();
        shelf.servers.push(Server {
            id: id.clone(),
            name: new.name.to_owned(),
            status: Status::Running,
            ipv4: Some(Ipv4Addr::new(192, 0, 2, 7)),
            ends_on: None,
            product: Some(new.terms.product.clone()),
            region: Some(new.terms.region.clone()),
            has_add_ons: false,
        });
        Shop::heard(
            &shelf,
            Ordered {
                server: id,
                as_asked: true,
            },
        )
    }

    fn cancel(&self, (): (), id: &str) -> Result<Day, Trouble> {
        let mut shelf = self.shelf();
        shelf.sent.push(format!("cancel {id}"));
        let on = Day::parse("2099-01-31").unwrap();
        let server = shelf.servers.iter_mut().find(|server| server.id == id).unwrap();
        server.ends_on = Some(on.clone());
        Shop::heard(&shelf, on)
    }

    fn wipe(&self, (): (), wipe: &Wipe<'_>) -> Result<(), Trouble> {
        self.shelf().sent.push(format!("wipe {}", wipe.server));
        Ok(())
    }

    fn was_wiped(&self, _: &str, _: &str) -> Result<bool, Trouble> {
        Ok(false)
    }
}

/// An id no other run on this database gave a server, since one id belongs to one allocation for good.
fn provider_id() -> String {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
    nanos.to_string()
}

/// The controller's own clock, in milliseconds.
fn now_ms() -> u64 {
    At::<uwu_ops::OnController>::now().ms()
}

/// The root-owned file of a trial that may hold `servers` servers.
fn limits(servers: u32) -> Limits {
    let file = serde_json::json!({
        "v": 1,
        "provider": "contabo",
        "environment": "prod",
        "products": { "V153": 600 },
        "regions": ["EU"],
        "servers": servers,
        "monthlyCents": 600 * servers,
        "ordersADay": 2,
        "endsADay": 2,
        "wipesADay": 0,
        "neverTouch": ["100000001"],
        "agent": {
            "door": "https://dashboard.example.test",
            "program": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
            "signer": "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo",
        },
    });
    Limits::parse(file.to_string().as_bytes()).unwrap()
}

/// The gateway's program over `shop`, listening on this machine alone.
fn gateway(limits: Limits, shop: &Shop) -> Endpoint {
    let record = std::env::temp_dir().join(format!("uwu-whole-way-{}-{}", std::process::id(), provider_id()));
    let log = Arc::new(Log::new(std::io::sink()));
    let gate = Gate::new(Parts {
        limits,
        journal: GatewayJournal::<NoTls>::connect_local(&format!("{} user=uwu_provider", database()), None).unwrap(),
        ledger: Ledger::create(&record, now_ms(), Vec::new()).unwrap(),
        provider: shop.clone(),
        log: Arc::clone(&log),
        clock: Box::new(now_ms),
    });
    let commander = PublicKey::from_base64url(&RequestKey::from_seed(RUST_OPS).public_base64url()).unwrap();
    let door = Door::new(gate, commander, log, Box::new(now_ms));
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || uwu_listener::serve(listener, MANNERS, move |request| door.answer(request)));
    Endpoint::parse(&format!("http://127.0.0.1:{port}")).unwrap()
}

/// Rust Ops, the gateway and the real database in one place, with a provider that is only ours.
struct Stage {
    admin: Admin,
    shop: Shop,
    gateway: Endpoint,
    journal: PostgresJournal<NoTls>,
    _turn: MutexGuard<'static, ()>,
}

impl Stage {
    /// A gateway whose file lets it hold `servers` servers, in a database that would allow a thousand.
    fn new(servers: u32) -> Self {
        let turn = LIMITS.lock().unwrap_or_else(PoisonError::into_inner);
        let shop = Shop::default();
        let stage = Stage {
            admin: Admin::connect(),
            gateway: gateway(limits(servers), &shop),
            shop,
            journal: PostgresJournal::connect_local(&format!("{} user=uwu_ops", database()), None).unwrap(),
            _turn: turn,
        };
        stage.database_allows(1_000);
        stage
    }

    /// How many servers may be ordered in one day, by the database's own count.
    fn database_allows(&self, orders_a_day: i64) {
        self.admin.run(
            "insert into public.ops_limits
               (servers, monthly_cents, orders_a_day, orders_a_day_each, ends_a_day, ends_a_day_each, wipes_a_day)
             values (1000, 1000000, $1::bigint::integer, 1000, 1000, 1000, 1000)
             on conflict (only_row) do update
               set servers = excluded.servers, monthly_cents = excluded.monthly_cents,
                   orders_a_day = excluded.orders_a_day, orders_a_day_each = excluded.orders_a_day_each,
                   ends_a_day = excluded.ends_a_day, ends_a_day_each = excluded.ends_a_day_each,
                   wipes_a_day = excluded.wipes_a_day",
            &[&orders_a_day],
        );
    }

    /// How many orders left in the last day, a refused one left out.
    fn orders_of_today(&self) -> i64 {
        let rows = self.admin.run(
            "select count(*) from public.ops_dispatches
              where kind = 'create' and answer is distinct from 'refused' and dispatched_at > now() - interval '24 hours'",
            &[],
        );
        rows[0].get(0)
    }

    /// A server of ours that nobody has asked for yet.
    fn adopted(&self) -> AllocationId {
        let server = self.admin.server();
        self.admin.run("select public.ops_adopt($1::text::uuid)", &[&server.0]);
        server
    }

    /// A server of ours that is wanted running.
    fn wanted(&self) -> AllocationId {
        let server = self.adopted();
        assert_eq!(self.admin.wants(&server, 1, "running"), "written");
        server
    }

    /// Whoever holds the key of this seed, before the gateway's door.
    fn signed_by(&self, seed: [u8; 32]) -> CommandProvider {
        CommandProvider::new(self.gateway.clone(), RequestKey::from_seed(seed))
    }

    /// One step of Rust Ops towards `state`.
    fn step(&mut self, server: &AllocationId, state: DesiredState) -> Step {
        let me = Controller {
            holder: Holder("whole-way".into()),
            policy: Policy {
                max_attempts: 5,
                max_orders: 2,
                first_wait_ms: 60_000,
                longest_wait_ms: 3_600_000,
                shows_within_ms: 3_600_000,
            },
            lease_ms: 1_000,
        };
        let wish = Desired {
            allocation: server.clone(),
            generation: Generation(1),
            state,
        };
        let mut gateway = self.signed_by(RUST_OPS);
        reconcile(&wish, &mut self.journal, &mut gateway, &me, At::now())
    }

    /// What the journal and the receipt say of the server's commands, oldest first.
    fn written(&self, server: &AllocationId) -> Vec<(String, String, Option<String>)> {
        let rows = self.admin.run(
            "select i.kind, i.outcome, d.answer from public.ops_intents i
               left join public.ops_dispatches d on d.intent_id = i.id
              where i.server_id = $1::text::uuid order by i.id",
            &[&server.0],
        );
        rows.iter().map(|row| (row.get(0), row.get(1), row.get(2))).collect()
    }
}

/// The gateway's own refusal, in its word.
fn turned_down(why: &str) -> Answer {
    Answer::TurnedDown(why.to_owned())
}

/// What was sent in a step, and the answer to it.
fn said(step: &Step) -> (CommandKind, &Answer) {
    match step {
        Step::Sent { intent, answer, .. } => (intent.kind, answer),
        other => panic!("{other:?}"),
    }
}

/// The name a server of ours carries at the provider.
fn name(server: &AllocationId) -> String {
    format!("uwu-prod-{}", server.0)
}

/// One line of `Stage::written`.
fn row(kind: &str, outcome: &str, answer: Option<&str>) -> (String, String, Option<String>) {
    (kind.to_owned(), outcome.to_owned(), answer.map(str::to_owned))
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn orders_a_wanted_server_once_and_ends_that_very_server() {
    let mut stage = Stage::new(1);
    let server = stage.wanted();

    let ordered = stage.step(&server, DesiredState::Running);
    let id = stage.shop.shelf().servers[0].id.clone();
    assert_eq!(
        said(&ordered),
        (CommandKind::Create, &Answer::Accepted(ProviderRef(id.clone())))
    );
    for _ in 0..3 {
        assert!(matches!(stage.step(&server, DesiredState::Running), Step::Planned(_)));
    }

    assert_eq!(stage.admin.wants(&server, 1, "ended"), "written");
    let ended = stage.step(&server, DesiredState::Ended);
    assert_eq!(
        said(&ended),
        (CommandKind::Cancel, &Answer::Accepted(ProviderRef(id.clone())))
    );
    for _ in 0..3 {
        assert!(matches!(stage.step(&server, DesiredState::Ended), Step::Planned(_)));
    }

    assert_eq!(
        stage.shop.sent(),
        [format!("order {}", name(&server)), format!("cancel {id}")]
    );
    assert_eq!(
        stage.written(&server),
        [
            row("create", "accepted", Some("accepted")),
            row("cancel", "accepted", Some("accepted")),
        ]
    );
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn asks_what_became_of_an_order_whose_answer_was_lost_and_orders_no_second() {
    let mut stage = Stage::new(2);
    let server = stage.wanted();
    stage.shop.shelf().is_unheard = true;

    let ordered = stage.step(&server, DesiredState::Running);
    assert_eq!(said(&ordered), (CommandKind::Create, &Answer::Lost));
    stage.shop.shelf().is_unheard = false;
    std::thread::sleep(std::time::Duration::from_millis(1_100));

    match stage.step(&server, DesiredState::Running) {
        Step::Settled { outcome, .. } => assert_eq!(outcome, Outcome::Accepted),
        other => panic!("{other:?}"),
    }
    assert!(matches!(stage.step(&server, DesiredState::Running), Step::Planned(_)));
    assert_eq!(stage.shop.sent(), [format!("order {}", name(&server))]);
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn an_order_whose_wish_was_taken_back_on_the_way_buys_nothing() {
    let mut stage = Stage::new(1);
    let server = stage.wanted();
    assert_eq!(stage.admin.wants(&server, 1, "ended"), "written");

    // Rust Ops read the wish a moment before it changed.
    let ordered = stage.step(&server, DesiredState::Running);

    assert_eq!(said(&ordered), (CommandKind::Create, &turned_down("unwanted")));
    assert!(stage.shop.sent().is_empty());
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn a_server_nobody_wished_for_is_not_ordered() {
    let mut stage = Stage::new(1);
    let server = stage.adopted();

    let ordered = stage.step(&server, DesiredState::Running);

    assert_eq!(said(&ordered), (CommandKind::Create, &turned_down("unwanted")));
    assert!(stage.shop.sent().is_empty());
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn a_server_that_is_wanted_is_not_ended() {
    let mut stage = Stage::new(1);
    let server = stage.wanted();
    stage.step(&server, DesiredState::Running);

    let ended = stage.step(&server, DesiredState::Ended);

    assert_eq!(said(&ended), (CommandKind::Cancel, &turned_down("unwanted")));
    assert_eq!(stage.shop.sent(), [format!("order {}", name(&server))]);
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn the_file_holds_its_ceiling_in_a_database_that_would_allow_a_thousand() {
    let mut stage = Stage::new(1);
    let (first, second) = (stage.wanted(), stage.wanted());
    stage.step(&first, DesiredState::Running);

    let ordered = stage.step(&second, DesiredState::Running);

    assert_eq!(said(&ordered), (CommandKind::Create, &turned_down("ceiling")));
    assert_eq!(stage.shop.sent(), [format!("order {}", name(&first))]);
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn the_database_holds_its_day_under_a_file_that_would_allow_more() {
    let mut stage = Stage::new(2);
    stage.database_allows(stage.orders_of_today() + 1);
    let (first, second) = (stage.wanted(), stage.wanted());
    stage.step(&first, DesiredState::Running);

    let ordered = stage.step(&second, DesiredState::Running);

    assert_eq!(said(&ordered), (CommandKind::Create, &turned_down("ceiling")));
    assert_eq!(stage.shop.sent(), [format!("order {}", name(&first))]);
}

/// A full day turns the order down more often than Rust Ops tries a command, and the wish still comes true.
#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn a_server_wished_for_on_a_full_day_is_ordered_once_there_is_room() {
    let mut stage = Stage::new(1);
    stage.database_allows(stage.orders_of_today());
    let server = stage.wanted();
    for _ in 0..8 {
        let ordered = stage.step(&server, DesiredState::Running);
        assert_eq!(said(&ordered), (CommandKind::Create, &turned_down("ceiling")));
    }

    stage.database_allows(stage.orders_of_today() + 1);
    let ordered = stage.step(&server, DesiredState::Running);

    assert!(matches!(said(&ordered), (CommandKind::Create, Answer::Accepted(_))));
    assert_eq!(stage.shop.sent(), [format!("order {}", name(&server))]);
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn a_command_another_key_signed_does_nothing() {
    let mut stage = Stage::new(1);
    let server = stage.wanted();
    let mut somebody_else = stage.signed_by([8; 32]);

    let create = Intent {
        allocation: server.clone(),
        generation: Generation(1),
        kind: CommandKind::Create,
        attempt: 1,
    };
    assert!(somebody_else.lookup(&server).is_err());
    assert_eq!(somebody_else.send(&create), turned_down("http-401"));
    assert!(stage.shop.sent().is_empty());

    // the same command, signed by Rust Ops
    let ordered = stage.step(&server, DesiredState::Running);
    assert!(matches!(said(&ordered), (CommandKind::Create, Answer::Accepted(_))));
}
