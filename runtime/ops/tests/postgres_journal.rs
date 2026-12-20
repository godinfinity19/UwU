//! The journal's contract (`tests/contract`) on Postgres with migration 0033 applied (ADR-188), as Rust Ops' own role,
//! and what only a real database shows: settings that would reach it over the network without TLS, a connection that
//! drops, a lock another session holds, and controllers that reserve the same intent at once.
//!
//! `scripts/sql-race/ops-journal.sh` runs them: it boots a throwaway cluster and names it in `UWU_OPS_TEST_DATABASE`
//! (its socket folder and database, no role).
#![cfg(feature = "postgres")]

#[macro_use]
mod contract;

use std::net::TcpListener;
use std::time::{Duration, Instant};

use contract::{Bench, LEASE};
use tokio::runtime::{Builder, Runtime};
use tokio_postgres::types::ToSql;
use tokio_postgres::{Client, NoTls};
use uwu_ops::{
    AllocationId, CommandKind, Generation, Holder, Intent, Journal, JournalFault, PostgresJournal, Reservation,
};

fn database() -> String {
    std::env::var("UWU_OPS_TEST_DATABASE")
        .unwrap_or_else(|_| panic!("run scripts/sql-race/ops-journal.sh: it boots the Postgres these tests need"))
}

fn as_ops(application: &str) -> String {
    format!("{} user=uwu_ops application_name={application}", database())
}

fn journal(application: &str) -> PostgresJournal<NoTls> {
    PostgresJournal::connect(&as_ops(application), NoTls).unwrap_or_else(|fault| panic!("connect: {fault:?}"))
}

/// The cluster's superuser, for what no door does: a server to adopt, the clock moved under the rows, a lock held.
struct Admin {
    runtime: Runtime,
    client: Client,
}

impl Admin {
    fn connect() -> Admin {
        let runtime = Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap_or_else(|e| panic!("runtime: {e}"));
        let settings = format!("{} user=postgres", database());
        let (client, connection) = runtime
            .block_on(tokio_postgres::connect(&settings, NoTls))
            .unwrap_or_else(|e| panic!("admin connect: {e}"));
        runtime.spawn(connection);
        Admin { runtime, client }
    }

    fn run(&self, sql: &str, params: &[&(dyn ToSql + Sync)]) -> Vec<tokio_postgres::Row> {
        self.runtime
            .block_on(self.client.query(sql, params))
            .unwrap_or_else(|e| panic!("{sql}: {e}"))
    }

    fn text(&self, sql: &str, params: &[&(dyn ToSql + Sync)]) -> String {
        let rows = self.run(sql, params);
        rows.first()
            .and_then(|row| row.try_get::<_, String>(0).ok())
            .unwrap_or_else(|| panic!("{sql}: no text"))
    }

    /// A new server of some organization, not yet in the journal.
    fn server(&self) -> AllocationId {
        self.run(
            "insert into auth.users (id, email) values (gen_random_uuid(), 'ops-' || gen_random_uuid() || '@example.com')",
            &[],
        );
        AllocationId(self.text(
            "insert into public.managed_servers (org_id, provider)
             select id, 'ovh' from public.organizations order by created_at desc limit 1 returning id::text",
            &[],
        ))
    }
}

struct Pg {
    journal: PostgresJournal<NoTls>,
    admin: Admin,
    server: AllocationId,
}

fn postgres() -> Pg {
    let admin = Admin::connect();
    let server = admin.server();
    let mut journal = journal("ops-contract");
    assert_eq!(journal.adopt(&server), Ok(Some(Generation(1))));
    Pg { journal, admin, server }
}

impl Bench for Pg {
    type Journal = PostgresJournal<NoTls>;

    fn journal(&mut self) -> &mut PostgresJournal<NoTls> {
        &mut self.journal
    }

    fn server(&self) -> AllocationId {
        self.server.clone()
    }

    fn advance(&mut self, seen: Generation) -> Option<Generation> {
        self.journal
            .advance(&self.server, seen)
            .unwrap_or_else(|fault| panic!("advance: {fault:?}"))
    }

    /// The rows move back instead: the same for every comparison with the database's clock.
    fn pass(&mut self, ms: u64) {
        let ms = i64::try_from(ms).unwrap_or(i64::MAX);
        self.admin.run(
            "update public.ops_intents
                set reserved_at = reserved_at - make_interval(secs => $2::bigint / 1000.0),
                    settled_at = settled_at - make_interval(secs => $2::bigint / 1000.0),
                    leased_until = leased_until - make_interval(secs => $2::bigint / 1000.0)
              where server_id = $1::text::uuid",
            &[&self.server.0, &ms],
        );
    }

    fn now_ms(&mut self) -> u64 {
        let rows = self.admin.run(
            "select floor(extract(epoch from clock_timestamp()) * 1000)::bigint",
            &[],
        );
        let now: i64 = rows
            .first()
            .and_then(|row| row.try_get(0).ok())
            .unwrap_or_else(|| panic!("no clock"));
        u64::try_from(now).unwrap_or(0)
    }
}

journal_contract!(postgres());

#[test]
fn refuses_settings_that_would_reach_the_database_over_the_network_without_tls() {
    for settings in [
        "host=127.0.0.1 user=uwu_ops sslmode=disable",
        "host=db.example.com user=uwu_ops sslmode=prefer",
        "hostaddr=127.0.0.1 user=uwu_ops",
        "host=/tmp hostaddr=127.0.0.1 user=uwu_ops sslmode=disable",
        "user=uwu_ops",
    ] {
        let answer = PostgresJournal::connect(settings, NoTls).map(|_| ());
        assert!(
            matches!(answer, Err(JournalFault::Refused(_))),
            "{settings}: {answer:?}"
        );
    }
}

#[test]
fn lets_settings_that_require_tls_try_the_network() {
    let answer = PostgresJournal::connect("host=127.0.0.1 port=1 user=uwu_ops sslmode=require", NoTls).map(|_| ());
    assert_eq!(answer, Err(JournalFault::Unavailable));
}

#[test]
fn gives_up_on_a_database_that_never_answers() {
    let silent = TcpListener::bind("127.0.0.1:0").unwrap_or_else(|e| panic!("listen: {e}"));
    let port = silent
        .local_addr()
        .map(|a| a.port())
        .unwrap_or_else(|e| panic!("port: {e}"));
    let started = Instant::now();
    let answer = PostgresJournal::connect(
        &format!("host=127.0.0.1 port={port} user=uwu_ops sslmode=require"),
        NoTls,
    )
    .map(|_| ());
    assert_eq!(answer, Err(JournalFault::Unavailable));
    assert!(started.elapsed() < Duration::from_secs(20), "{:?}", started.elapsed());
}

#[test]
fn refuses_a_call_from_a_thread_running_an_async_runtime() {
    let mut journal = journal("ops-inside");
    let runtime = Builder::new_current_thread()
        .build()
        .unwrap_or_else(|e| panic!("runtime: {e}"));
    let answer = runtime.block_on(async { journal.read(&AllocationId("8f9c3a52-1f7e-4c5b-9a0d-0b6c2e4d7a11".into())) });
    assert!(matches!(answer, Err(JournalFault::Refused(_))), "{answer:?}");
}

#[test]
fn refuses_settings_that_do_not_parse() {
    let answer = PostgresJournal::connect("host=/tmp port=not-a-port", NoTls).map(|_| ());
    assert!(matches!(answer, Err(JournalFault::Refused(_))), "{answer:?}");
}

#[test]
fn knows_no_server_it_does_not_hold_and_refuses_a_name_that_is_not_a_servers_id() {
    let mut journal = journal("ops-unknown");
    let stranger = AllocationId("8f9c3a52-1f7e-4c5b-9a0d-0b6c2e4d7a11".into());
    assert_eq!(journal.read(&stranger), Ok(None));
    assert_eq!(journal.adopt(&stranger), Ok(None));
    assert!(matches!(
        journal.read(&AllocationId("server-1".into())),
        Err(JournalFault::Refused(_))
    ));
}

#[test]
fn refuses_a_role_that_may_not_use_the_doors() {
    let admin = Admin::connect();
    admin.run(
        "do $$ begin
           if not exists (select 1 from pg_catalog.pg_roles where rolname = 'ops_stranger') then
             create role ops_stranger login;
           end if;
         end $$",
        &[],
    );
    let settings = format!("{} user=ops_stranger", database());
    let mut stranger = PostgresJournal::connect(&settings, NoTls).unwrap_or_else(|fault| panic!("connect: {fault:?}"));
    let answer = stranger.adopt(&admin.server());
    assert!(matches!(answer, Err(JournalFault::Refused(_))), "{answer:?}");
}

#[test]
fn connects_again_after_its_connection_drops() {
    let admin = Admin::connect();
    let server = admin.server();
    let mut journal = journal("ops-dropped");
    assert_eq!(journal.adopt(&server), Ok(Some(Generation(1))));
    admin.run(
        "select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'ops-dropped'",
        &[],
    );
    let first = journal.read(&server);
    assert!(
        matches!(first, Ok(Some(_)) | Err(JournalFault::Unavailable)),
        "{first:?}"
    );
    let second = journal.read(&server);
    assert!(matches!(second, Ok(Some(_))), "{first:?}, then {second:?}");
}

#[test]
fn answers_unavailable_while_another_session_holds_the_server() {
    let admin = Admin::connect();
    let server = admin.server();
    let mut journal = journal("ops-blocked");
    assert_eq!(journal.adopt(&server), Ok(Some(Generation(1))));
    admin.run("begin", &[]);
    admin.run(
        "select 1 from public.ops_allocations where server_id = $1::text::uuid for update",
        &[&server.0],
    );
    let wanted = Intent {
        allocation: server.clone(),
        generation: Generation(1),
        kind: CommandKind::Create,
        attempt: 1,
    };
    let started = Instant::now();
    let blocked = journal.reserve(&wanted, &Holder("ops-a".into()), LEASE);
    assert_eq!(blocked, Err(JournalFault::Unavailable));
    // the lock's own limit, before the statement's (5 seconds) or the call's (15)
    assert!(started.elapsed() < Duration::from_secs(4), "{:?}", started.elapsed());
    admin.run("commit", &[]);
    assert!(matches!(
        journal.reserve(&wanted, &Holder("ops-a".into()), LEASE),
        Ok(Reservation::Reserved(_))
    ));
}

#[test]
fn reserves_an_intent_for_one_of_eight_controllers_at_once() {
    let admin = Admin::connect();
    let server = admin.server();
    assert_eq!(journal("ops-race").adopt(&server), Ok(Some(Generation(1))));
    let wanted = Intent {
        allocation: server,
        generation: Generation(1),
        kind: CommandKind::Create,
        attempt: 1,
    };
    let answers: Vec<_> = std::thread::scope(|scope| {
        let racers: Vec<_> = (0..8)
            .map(|n| {
                let wanted = &wanted;
                scope.spawn(move || journal("ops-race").reserve(wanted, &Holder(format!("ops-{n}")), LEASE))
            })
            .collect();
        racers
            .into_iter()
            .map(|racer| racer.join().unwrap_or_else(|_| panic!("a racer panicked")))
            .collect()
    });
    let reserved = answers
        .iter()
        .filter(|a| matches!(a, Ok(Reservation::Reserved(_))))
        .count();
    let taken = answers.iter().filter(|a| **a == Ok(Reservation::Taken)).count();
    assert_eq!((reserved, taken), (1, 7), "{answers:?}");
}
