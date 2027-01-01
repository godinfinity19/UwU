//! The gateway's side of the database on a real Postgres, signed in as its own role: each word a door answers, read as
//! what it means here. `scripts/sql-race/ops-journal.sh` boots that Postgres and runs these.

#![allow(clippy::unwrap_used, clippy::expect_used)]

#[path = "../../ops/tests/cluster/mod.rs"]
mod cluster;

use std::sync::{Mutex, MutexGuard, PoisonError};

use cluster::{database, Admin};
use uwu_database::NoTls;
use uwu_provider::journal::{Closed, Dispatch, Fault, HostOpened, Journal, On, PostgresJournal, Sending, Settled};
use uwu_provider::limits::Terms;
use uwu_provider::wire::{Allocation, Kind, Order, Refusal};
use uwu_provider::Day;

/// One row holds the limits for them all, so these tests take turns.
static LIMITS: Mutex<()> = Mutex::new(());

/// One server in the real database, and the gateway's own way into it.
struct Stage {
    admin: Admin,
    journal: PostgresJournal<NoTls>,
    server: uwu_ops::AllocationId,
    allocation: Allocation,
    _turn: MutexGuard<'static, ()>,
}

impl Stage {
    /// A server that is wanted, under limits it is well within.
    fn new() -> Self {
        let turn = LIMITS.lock().unwrap_or_else(PoisonError::into_inner);
        let admin = Admin::connect();
        let stage = Stage {
            journal: PostgresJournal::connect_local(&format!("{} user=uwu_provider", database()), None).unwrap(),
            server: admin.server(),
            allocation: Allocation::parse("00000000-0000-4000-8000-000000000000").unwrap(),
            admin,
            _turn: turn,
        };
        stage.orders_a_day(1_000);
        let allocation = Allocation::parse(&stage.server.0).unwrap();
        stage
            .admin
            .run("select public.ops_adopt($1::text::uuid)", &[&stage.server.0]);
        assert_eq!(stage.admin.wants(&stage.server, 1, "running"), "written");
        Stage { allocation, ..stage }
    }

    /// Sets how many orders may leave in a day, over limits nothing here reaches.
    fn orders_a_day(&self, most: i32) {
        self.admin.run(
            "insert into public.ops_limits
               (servers, monthly_cents, orders_a_day, orders_a_day_each, ends_a_day, ends_a_day_each, wipes_a_day)
             values (1000, 1000000, $1, 1000, 1000, 1000, 1000)
             on conflict (only_row) do update
               set servers = excluded.servers, monthly_cents = excluded.monthly_cents,
                   orders_a_day = excluded.orders_a_day",
            &[&most],
        );
    }

    /// The server's first try of a command.
    fn order(&self, kind: Kind) -> Order {
        Order {
            kind,
            allocation: self.allocation.clone(),
            generation: 1,
            attempt: 1,
        }
    }

    /// Rust Ops reserved the command.
    fn reserve(&self, order: &Order) -> i64 {
        let rows = self.admin.run(
            "select verdict, intent_id from public.ops_reserve($1::text::uuid, $2, $3, $4, 'gateway-test', 60)",
            &[&self.server.0, &order.generation, &order.kind.word(), &order.attempt],
        );
        assert_eq!(rows[0].get::<_, &str>(0), "reserved");
        rows[0].get(1)
    }

    /// The server's owner asks for it and calls the ask off, which retires its generation.
    fn retires(&self) {
        for (seen, event, stage) in [
            (0_i64, "request_handover", "handover_requested"),
            (1, "cancel", "managed"),
        ] {
            let moved = self.admin.text(
                "select public.ops_move_by($1::text::uuid, $2, $3, $4, gen_random_uuid())",
                &[&self.server.0, &seen, &event, &stage],
            );
            assert_eq!(moved, "moved");
        }
    }

    /// Reserves the command, and is given its receipt.
    fn leaves(&mut self, order: &Order) -> (i64, On) {
        let intent = self.reserve(order);
        match self.journal.dispatch(order).unwrap() {
            Dispatch::Leave { receipt, provider, on } => {
                assert_eq!((receipt, provider.as_str()), (intent, "contabo"));
                (receipt, on)
            }
            other => panic!("{other:?}"),
        }
    }
}

/// What the gateway closes a receipt with.
fn taken(server: &str, ends_on: Option<&str>) -> Settled {
    Settled::Accepted {
        server: server.to_owned(),
        ends_on: ends_on.map(|on| Day::parse(on).unwrap()),
    }
}

/// A server id of this run alone, since one id belongs to one allocation for good.
fn reference(stage: &Stage) -> String {
    stage
        .admin
        .text("select (900000000000 + (random() * 90000000000)::bigint)::text", &[])
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn follows_a_server_from_its_order_to_its_end() {
    let mut stage = Stage::new();
    let id = reference(&stage);
    let create = stage.order(Kind::Create);

    let intent = stage.reserve(&create);
    let reserved = |receipt| Sending {
        kind: Kind::Create,
        generation: 1,
        attempt: 1,
        is_reserved: true,
        receipt,
    };
    assert_eq!(stage.journal.sendings(&stage.allocation).unwrap(), [reserved(None)]);
    let terms = Terms {
        product: "V153".to_owned(),
        region: "EU".to_owned(),
        monthly_cents: 600,
    };
    let leaves = Dispatch::Leave {
        receipt: intent,
        provider: "contabo".to_owned(),
        on: On::Terms(terms),
    };
    assert_eq!(stage.journal.dispatch(&create).unwrap(), leaves);
    assert_eq!(stage.journal.dispatch(&create).unwrap(), Dispatch::Repeat);

    let host = stage.journal.open_host(&stage.allocation, 1).unwrap();
    assert!(matches!(host, HostOpened::Opened(_)), "{host:?}");
    let host = stage.journal.open_host(&stage.allocation, 9).unwrap();
    assert_eq!(host, HostOpened::No(Refusal::Stale));
    assert!(!stage.journal.is_host_heard(&stage.allocation).unwrap());
    let heard = "update public.ops_agents set heard_at = now() where server_id = $1::text::uuid and ended_at is null";
    stage.admin.run(heard, &[&stage.server.0]);
    assert!(stage.journal.is_host_heard(&stage.allocation).unwrap());
    for _ in 0..2 {
        stage
            .journal
            .address(&stage.allocation, "192.0.2.7".parse().unwrap())
            .unwrap();
    }

    assert!(stage.journal.settle(intent, &taken(&id, None)).unwrap());
    assert!(stage.journal.settle(intent, &taken(&id, None)).unwrap());
    assert!(!stage.journal.settle(intent, &Settled::Refused).unwrap());
    let sendings = stage.journal.sendings(&stage.allocation).unwrap();
    assert_eq!(sendings[0].ordered(), Some(id.as_str()));
    let receipt = sendings[0].receipt.clone().unwrap();
    assert_eq!(
        (receipt.id, receipt.answer),
        (intent, Some(Closed::Accepted(id.clone())))
    );
    let now: i64 = stage
        .admin
        .run("select (extract(epoch from now()) * 1000)::bigint", &[])[0]
        .get(0);
    let since = u64::try_from(now).unwrap() - receipt.given_at;
    assert!(since < 60_000, "given {since} ms ago");

    stage
        .admin
        .run("select public.ops_settle($1, 1, 'accepted', $2::text)", &[&intent, &id]);
    assert_eq!(stage.admin.wants(&stage.server, 1, "ended"), "written");
    let end = stage.order(Kind::Cancel);
    let (intent, on) = stage.leaves(&end);
    assert_eq!(on, On::Server(id.clone()));
    // an end without its day is not one the database takes
    assert!(stage.journal.settle(intent, &taken(&id, None)).is_err());
    assert!(stage.journal.settle(intent, &taken(&id, Some("2027-01-30"))).unwrap());
    let ends_on = "select ends_on::text from public.ops_dispatches where intent_id = $1";
    assert_eq!(stage.admin.text(ends_on, &[&intent]), "2027-01-30");
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn hands_back_the_receipt_of_a_command_that_did_not_leave() {
    let mut stage = Stage::new();
    let create = stage.order(Kind::Create);
    let (intent, _) = stage.leaves(&create);
    for _ in 0..2 {
        assert!(stage.journal.hand_back(intent).unwrap());
    }
    assert_eq!(stage.journal.sendings(&stage.allocation).unwrap()[0].receipt, None);
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn keeps_the_receipt_of_a_command_the_provider_answered() {
    let mut stage = Stage::new();
    let create = stage.order(Kind::Create);
    let (intent, _) = stage.leaves(&create);
    assert!(stage.journal.settle(intent, &Settled::Refused).unwrap());

    assert!(!stage.journal.hand_back(intent).unwrap());
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn reads_each_word_of_a_command_that_may_not_leave() {
    let mut stage = Stage::new();
    let create = stage.order(Kind::Create);
    assert_eq!(
        stage.journal.dispatch(&create).unwrap(),
        Dispatch::No(Refusal::Unreserved)
    );
    stage.reserve(&create);
    stage.orders_a_day(0);
    assert_eq!(stage.journal.dispatch(&create).unwrap(), Dispatch::No(Refusal::Ceiling));
    stage.orders_a_day(1_000);
    let there = "update public.managed_servers set hostname = '203.0.113.9' where id = $1::text::uuid";
    stage.admin.run(there, &[&stage.server.0]);
    assert_eq!(
        stage.journal.dispatch(&create).unwrap(),
        Dispatch::No(Refusal::HasAddress)
    );
    assert_eq!(stage.admin.wants(&stage.server, 1, "ended"), "written");
    assert_eq!(
        stage.journal.dispatch(&create).unwrap(),
        Dispatch::No(Refusal::Unwanted)
    );
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn is_told_that_the_generation_of_a_command_was_retired() {
    let mut stage = Stage::new();
    let create = stage.order(Kind::Create);
    stage.reserve(&create);
    stage.retires();
    assert_eq!(stage.journal.dispatch(&create).unwrap(), Dispatch::No(Refusal::Stale));
    let host = stage.journal.open_host(&stage.allocation, 1).unwrap();
    assert_eq!(host, HostOpened::No(Refusal::Stale));
}

#[test]
#[ignore = "needs the Postgres of scripts/sql-race/ops-journal.sh"]
fn is_told_that_a_server_belongs_to_one_allocation() {
    let mut stage = Stage::new();
    let id = reference(&stage);
    let create = stage.order(Kind::Create);
    let (intent, _) = stage.leaves(&create);
    assert!(stage.journal.settle(intent, &taken(&id, None)).unwrap());
    drop(stage);

    let mut other = Stage::new();
    let create = other.order(Kind::Create);
    let (intent, _) = other.leaves(&create);
    assert_eq!(
        other.journal.settle(intent, &taken(&id, None)),
        Err(Fault::Refused("a server of the provider belongs to one allocation"))
    );
    assert!(other.journal.settle(intent, &Settled::Refused).unwrap());
    let sendings = other.journal.sendings(&other.allocation).unwrap();
    assert_eq!(sendings[0].receipt.as_ref().unwrap().answer, Some(Closed::Refused));
}
