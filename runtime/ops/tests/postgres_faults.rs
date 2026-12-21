//! Why the journal did not answer, on Postgres (`W-219` items 3 and 4): a statement past its limit, a call past its own
//! limit on a path to the database that stalls, a connection that breaks during a call, and an error outside the
//! journal's rules, each named in the fault; and the connection kept or dropped as the cause requires.
//!
//! `scripts/sql-race/ops-journal.sh` runs them beside the journal's contract (`tests/postgres_journal.rs`).
#![cfg(feature = "postgres")]

mod cluster;

use std::io::{Read, Write};
use std::net::Shutdown;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use cluster::{database, Admin};
use tokio_postgres::NoTls;
use uwu_ops::{
    AllocationId, Authorities, Authority, AuthorityMoved, Event, Generation, Journal, JournalFault, PostgresJournal,
    Stage, Unanswered,
};

/// The tests run one at a time. Two of them put a trigger on the journal's own table and take it off again, and a `drop
/// trigger` that waits behind another test's update queues every later read of the table behind it (Postgres grants
/// locks in order): a read meets the journal's two-second lock limit, a fault none of them is about. Four cores ran all
/// four together and the broken connection's next read ended that way every time (ME-294).
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

fn alone() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner)
}

fn journal(settings: &str) -> PostgresJournal<NoTls> {
    PostgresJournal::connect_local(settings, None).unwrap_or_else(|fault| panic!("connect: {fault:?}"))
}

fn as_ops(application: &str) -> String {
    format!("{} user=uwu_ops application_name={application}", database())
}

/// The backends serving an application's connections, by their process ids.
fn backends(admin: &Admin, application: &str) -> String {
    admin.text(
        "select coalesce(string_agg(pid::text, ',' order by pid), '') from pg_stat_activity where application_name = $1",
        &[&application],
    )
}

/// A trigger on one server's row that runs `body` before the row is updated, as a move of who holds it is: what no door
/// can be made to do on its own, a statement that takes long or an error the journal's rules do not name.
struct Before<'a> {
    admin: &'a Admin,
    name: String,
}

impl<'a> Before<'a> {
    fn update(admin: &'a Admin, server: &AllocationId, body: &str) -> Before<'a> {
        let name = format!("ops_test_{}", server.0.replace('-', ""));
        admin.run(
            &format!(
                "create function public.{name}() returns trigger language plpgsql as $$ begin {body}; return new; end $$"
            ),
            &[],
        );
        admin.run(
            &format!(
                "create trigger {name} before update on public.ops_allocations for each row
                 when (new.server_id = '{}'::uuid) execute function public.{name}()",
                server.0
            ),
            &[],
        );
        Before { admin, name }
    }

    fn remove(self) {
        let name = &self.name;
        self.admin
            .run(&format!("drop trigger {name} on public.ops_allocations"), &[]);
        self.admin.run(&format!("drop function public.{name}()"), &[]);
    }
}

#[test]
fn gives_up_on_a_statement_past_its_limit_and_keeps_its_connection() {
    let _alone = alone();
    let admin = Admin::connect();
    let server = admin.server();
    let mut journal = journal(&as_ops("ops-statement-limit"));
    assert_eq!(journal.adopt(&server), Ok(Some(Generation(1))));
    let backend = backends(&admin, "ops-statement-limit");
    let slow = Before::update(&admin, &server, "perform pg_catalog.pg_sleep(8)");
    let started = Instant::now();
    let answer = journal.move_authority(&server, 0, Event::RequestHandover);
    let took = started.elapsed();
    slow.remove();
    assert_eq!(answer, Err(JournalFault::Unavailable(Unanswered::StatementLimit)));
    // the statement's limit, 5 seconds: before the sleep's end and the call's own limit (15)
    assert!(
        took >= Duration::from_millis(4_500) && took < Duration::from_secs(8),
        "{took:?}"
    );
    let requested = Authority {
        stage: Stage::HandoverRequested,
        generation: Generation(1),
        revision: 1,
    };
    assert_eq!(
        journal.move_authority(&server, 0, Event::RequestHandover),
        Ok(AuthorityMoved::Moved(requested))
    );
    assert_eq!(
        backends(&admin, "ops-statement-limit"),
        backend,
        "a statement the database cancelled leaves its connection open"
    );
}

#[test]
fn names_an_error_outside_its_rules_by_the_databases_code() {
    let _alone = alone();
    let admin = Admin::connect();
    let server = admin.server();
    let mut journal = journal(&as_ops("ops-database-code"));
    assert_eq!(journal.adopt(&server), Ok(Some(Generation(1))));
    let failing = Before::update(
        &admin,
        &server,
        "raise exception 'held for a test' using errcode = '40001'",
    );
    let answer = journal.move_authority(&server, 0, Event::RequestHandover);
    failing.remove();
    match answer {
        Err(JournalFault::Unavailable(Unanswered::Database(code))) => assert_eq!(code.as_str(), "40001"),
        other => panic!("{other:?}"),
    }
}

/// A Unix socket in front of the cluster's that passes every byte both ways, and holds what the journal sends while it
/// is held: a path to the database that stalls without closing, which no limit of the database's own can end, and
/// that can be cut.
struct Stall {
    settings: String,
    held: Arc<AtomicBool>,
    holding: Arc<AtomicBool>,
    accepted: Arc<AtomicUsize>,
    closed: Arc<AtomicUsize>,
    journal_ends: Arc<Mutex<Vec<UnixStream>>>,
}

impl Stall {
    fn start(application: &str) -> Stall {
        let cluster = database();
        let field = |name: &str| {
            cluster
                .split_whitespace()
                .find_map(|pair| pair.strip_prefix(name))
                .map(str::to_owned)
                .unwrap_or_else(|| panic!("no {name} in {cluster}"))
        };
        let (folder, port, dbname) = (field("host="), field("port="), field("dbname="));
        let upstream = Path::new(&folder).join(format!(".s.PGSQL.{port}"));
        let ours = std::env::temp_dir().join(format!("uwu-ops-{}-{application}", std::process::id()));
        std::fs::create_dir_all(&ours).unwrap_or_else(|e| panic!("{}: {e}", ours.display()));
        let socket = ours.join(format!(".s.PGSQL.{port}"));
        let _ = std::fs::remove_file(&socket);
        let listener = UnixListener::bind(&socket).unwrap_or_else(|e| panic!("{}: {e}", socket.display()));
        let stall = Stall {
            settings: format!(
                "host={} port={port} dbname={dbname} user=uwu_ops application_name={application}",
                ours.display()
            ),
            held: Arc::new(AtomicBool::new(false)),
            holding: Arc::new(AtomicBool::new(false)),
            accepted: Arc::new(AtomicUsize::new(0)),
            closed: Arc::new(AtomicUsize::new(0)),
            journal_ends: Arc::new(Mutex::new(Vec::new())),
        };
        let proxy = Proxy {
            held: stall.held.clone(),
            holding: stall.holding.clone(),
            accepted: stall.accepted.clone(),
            closed: stall.closed.clone(),
            journal_ends: stall.journal_ends.clone(),
        };
        thread::spawn(move || proxy.serve(&listener, &upstream));
        stall
    }

    fn hold(&self) {
        self.held.store(true, Ordering::SeqCst);
    }

    fn release(&self) {
        self.held.store(false, Ordering::SeqCst);
    }

    fn accepted(&self) -> usize {
        self.accepted.load(Ordering::SeqCst)
    }

    /// Cuts every connection on the journal's side, from another thread, once the proxy holds what the journal sent.
    fn cut_once_held(&self) -> thread::JoinHandle<()> {
        let (holding, ends) = (self.holding.clone(), self.journal_ends.clone());
        thread::spawn(move || {
            let started = Instant::now();
            while !holding.load(Ordering::SeqCst) {
                assert!(started.elapsed() < Duration::from_secs(5), "nothing was held");
                thread::sleep(Duration::from_millis(10));
            }
            for end in ends.lock().unwrap_or_else(|e| panic!("{e}")).iter() {
                let _ = end.shutdown(Shutdown::Both);
            }
        })
    }

    /// True once `count` connections were closed by the journal's side, within `within`.
    fn closed_within(&self, count: usize, within: Duration) -> bool {
        let started = Instant::now();
        while started.elapsed() < within {
            if self.closed.load(Ordering::SeqCst) >= count {
                return true;
            }
            thread::sleep(Duration::from_millis(20));
        }
        false
    }
}

/// The proxy's side of a `Stall`.
struct Proxy {
    held: Arc<AtomicBool>,
    holding: Arc<AtomicBool>,
    accepted: Arc<AtomicUsize>,
    closed: Arc<AtomicUsize>,
    journal_ends: Arc<Mutex<Vec<UnixStream>>>,
}

impl Proxy {
    fn serve(self, listener: &UnixListener, upstream: &PathBuf) {
        let proxy = Arc::new(self);
        for client in listener.incoming() {
            let Ok(client) = client else { return };
            proxy.accepted.fetch_add(1, Ordering::SeqCst);
            let Ok(server) = UnixStream::connect(upstream) else {
                return;
            };
            let (Ok(client_out), Ok(server_out), Ok(end)) =
                (client.try_clone(), server.try_clone(), client.try_clone())
            else {
                return;
            };
            proxy.journal_ends.lock().unwrap_or_else(|e| panic!("{e}")).push(end);
            let journal_side = proxy.clone();
            thread::spawn(move || journal_side.pass(client, server_out));
            thread::spawn(move || copy(server, client_out));
        }
    }

    /// Copies what the journal sends to the database, each read held back while the stall is held; counts the end.
    fn pass(&self, mut from: UnixStream, mut to: UnixStream) {
        let mut buffer = [0_u8; 8192];
        loop {
            let read = match from.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(read) => read,
            };
            while self.held.load(Ordering::SeqCst) {
                self.holding.store(true, Ordering::SeqCst);
                thread::sleep(Duration::from_millis(10));
            }
            if to.write_all(&buffer[..read]).is_err() {
                break;
            }
        }
        self.closed.fetch_add(1, Ordering::SeqCst);
        let _ = to.shutdown(Shutdown::Write);
    }
}

/// Copies what the database answers to the journal until either side ends.
fn copy(mut from: UnixStream, mut to: UnixStream) {
    let _ = std::io::copy(&mut from, &mut to);
    let _ = to.shutdown(Shutdown::Write);
}

#[test]
fn drops_a_connection_whose_call_ran_past_its_limit() {
    let _alone = alone();
    let admin = Admin::connect();
    let server = admin.server();
    let stall = Stall::start("ops-call-limit");
    let mut journal = journal(&stall.settings);
    assert_eq!(journal.adopt(&server), Ok(Some(Generation(1))));
    stall.hold();
    let started = Instant::now();
    let answer = journal.read(&server);
    let took = started.elapsed();
    assert_eq!(answer, Err(JournalFault::Unavailable(Unanswered::CallLimit)));
    // the call's own limit, 15 seconds: nothing of the database's ends a statement it never received
    assert!(took >= Duration::from_secs(14), "{took:?}");
    stall.release();
    assert!(matches!(journal.read(&server), Ok(Some(_))));
    assert_eq!(
        stall.accepted(),
        2,
        "the call after it went on a new connection: the old one may still run its statement"
    );
    assert!(
        stall.closed_within(1, Duration::from_secs(5)),
        "the old connection was closed"
    );
}

#[test]
fn says_a_connection_that_broke_during_a_call_was_lost() {
    let _alone = alone();
    let admin = Admin::connect();
    let server = admin.server();
    let stall = Stall::start("ops-lost");
    let mut journal = journal(&stall.settings);
    assert_eq!(journal.adopt(&server), Ok(Some(Generation(1))));
    stall.hold();
    let cut = stall.cut_once_held();
    let started = Instant::now();
    let answer = journal.read(&server);
    let took = started.elapsed();
    cut.join().unwrap_or_else(|_| panic!("the cut panicked"));
    stall.release();
    assert_eq!(answer, Err(JournalFault::Unavailable(Unanswered::Lost)));
    // told when the connection broke, not at the call's limit
    assert!(took < Duration::from_secs(5), "{took:?}");
    assert!(
        matches!(journal.read(&server), Ok(Some(_))),
        "the next call makes another connection"
    );
    assert_eq!(stall.accepted(), 2);
}
