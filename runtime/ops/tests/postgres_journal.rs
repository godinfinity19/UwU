//! The journal's contract (`tests/contract`) on Postgres with migration 0033 applied (ADR-188), as Rust Ops' own role,
//! through a Unix socket and again over TLS with the server's certificate checked, and what only a real database
//! shows: settings that would reach it over the network without a checked certificate, a connection that drops, a
//! lock another session holds, and controllers that reserve the same intent at once. The work list's contract
//! (`tests/desires`) runs on the same database with migration 0036 (ADR-191), and who holds each server
//! (`tests/authorities`) with migration 0039 (ADR-197), with controllers that move the same server at once, the reports a
//! move stands on with migration 0042 (ADR-198), and the new host a rebuild stands on with migration 0050 (ADR-220).
//!
//! `scripts/sql-race/ops-journal.sh` runs them: it boots a throwaway cluster and names its socket folder and database
//! in `UWU_OPS_TEST_DATABASE`; its TCP address, which takes TLS only, in `UWU_OPS_TEST_TLS_DATABASE`; the root that
//! signed the server's certificate (issued to `localhost`) in `UWU_OPS_TEST_ROOT`, and a root that did not in
//! `UWU_OPS_TEST_OTHER_ROOT`.

#[macro_use]
mod authorities;
mod cluster;
#[macro_use]
mod contract;
#[macro_use]
mod desires;
mod persons;
#[macro_use]
mod releases;
mod retire;

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::Barrier;
use std::time::{Duration, Instant};

use authorities::AuthoritiesBench;
use cluster::{database, environment, Admin};
use contract::{Bench, LEASE};
use desires::DesiresBench;
use persons::Persons;
use releases::ReleasesBench;
use tokio::runtime::Builder;
use uwu_database::{MakeTlsConnect, MakeTlsConnector, NoTls, Socket};
use uwu_ops::{
    apply, AllocationId, At, Authorities, AuthorityMoved, CommandKind, DesireWritten, DesiredState, Desires, Event,
    Export, Fact, Generation, Holder, HostSeen, Intent, Journal, JournalFault, JournalPassword, Offered, OnJournal,
    PostgresJournal, ProviderRef, Rebuilds, Refusal, ReleaseEnded, ReportWritten, Reservation, Settle, Ticket,
    Unanswered,
};

/// A root certificate whose key was thrown away when it was made (2026-12-21): it parses, and signs nothing.
const PARSE_ONLY_ROOT: &str = "-----BEGIN CERTIFICATE-----
MIIBtDCCAVmgAwIBAgIUA+i4o4jC7812cSjyXDUz7QXqBJAwCgYIKoZIzj0EAwIw
JzElMCMGA1UEAwwcdXd1LW9wcyBwYXJzZS1vbmx5IHRlc3Qgcm9vdDAeFw0yNjEy
MjEwMDA1MTlaFw0zNjEyMTgwMDA1MTlaMCcxJTAjBgNVBAMMHHV3dS1vcHMgcGFy
c2Utb25seSB0ZXN0IHJvb3QwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAATDQeIN
qfXdpYKGqxFGmfAdTcSXbad7l5u0/N92PUAnEB2Clgk8gAdJhESA+ODZ5l7p1pSM
5tejOhnt0fOxGGWfo2MwYTAdBgNVHQ4EFgQU6P2JrTGuEPd3sn/nc6bYegndDp8w
HwYDVR0jBBgwFoAU6P2JrTGuEPd3sn/nc6bYegndDp8wDwYDVR0TAQH/BAUwAwEB
/zAOBgNVHQ8BAf8EBAMCAQYwCgYIKoZIzj0EAwIDSQAwRgIhALMVDIkUaCJQBOjz
5Alx4ymibgsjFEkI9S+kVnSq8dQsAiEAvV5zS7rfFdxX3g021UtYKBn+QCFcmMEN
rZOR6gY5ObQ=
-----END CERTIFICATE-----
";

fn as_ops(application: &str) -> String {
    format!("{} user=uwu_ops application_name={application}", database())
}

fn journal(application: &str) -> PostgresJournal<NoTls> {
    PostgresJournal::connect_local(&as_ops(application), None).unwrap_or_else(|fault| panic!("connect: {fault:?}"))
}

/// The role's password over TCP, which the race script writes to a file of its run: the settings never carry it.
fn password() -> Option<JournalPassword> {
    let path = environment("UWU_OPS_TEST_PASSWORD");
    let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
    Some(JournalPassword::new(bytes).unwrap_or_else(|fault| panic!("password: {fault:?}")))
}

/// The cluster over TCP as Rust Ops, its host named `host`: what the TLS check compares with the certificate.
fn tls_as_ops(host: &str, application: &str) -> String {
    format!(
        "host={host} {} user=uwu_ops application_name={application}",
        environment("UWU_OPS_TEST_TLS_DATABASE")
    )
}

fn root(name: &str) -> Vec<u8> {
    let path = environment(name);
    std::fs::read(&path).unwrap_or_else(|e| panic!("{path}: {e}"))
}

fn verified(application: &str) -> PostgresJournal<MakeTlsConnector> {
    PostgresJournal::connect_verified(
        &tls_as_ops("localhost", application),
        password(),
        &root("UWU_OPS_TEST_ROOT"),
    )
    .unwrap_or_else(|fault| panic!("connect: {fault:?}"))
}

struct Pg<T> {
    journal: PostgresJournal<T>,
    admin: Admin,
    server: AllocationId,
}

fn bench<T>(mut journal: PostgresJournal<T>) -> Pg<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    let admin = Admin::connect();
    let server = admin.server();
    assert_eq!(journal.adopt(&server), Ok(Some(Generation(1))));
    Pg { journal, admin, server }
}

fn postgres() -> Pg<NoTls> {
    bench(journal("ops-contract"))
}

fn postgres_over_tls() -> Pg<MakeTlsConnector> {
    bench(verified("ops-contract-tls"))
}

impl<T> Bench for Pg<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    type Journal = PostgresJournal<T>;

    fn journal(&mut self) -> &mut PostgresJournal<T> {
        &mut self.journal
    }

    fn server(&self) -> AllocationId {
        self.server.clone()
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

    fn now(&mut self) -> At<OnJournal> {
        let rows = self.admin.run(
            "select floor(extract(epoch from clock_timestamp()) * 1000)::bigint",
            &[],
        );
        let now: i64 = rows
            .first()
            .and_then(|row| row.try_get(0).ok())
            .unwrap_or_else(|| panic!("no clock"));
        At::from_ms(u64::try_from(now).unwrap_or(0))
    }

    fn answered(&mut self, ticket: Ticket, taken_as: Option<&ProviderRef>) {
        self.admin.answered(ticket.intent_id, taken_as);
    }
}

impl<T> Persons for PostgresJournal<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    /// `ops_move_by`, the body behind `ops_ask` and `ops_resume`, as the tables' owner: who may call those is held by
    /// `app/src/test/sql/ops-asks.test.ts`.
    fn person_moves(&mut self, allocation: &AllocationId, seen: u64, event: Event) -> AuthorityMoved {
        let current = match self.authority(allocation) {
            Ok(Some(current)) => current,
            other => panic!("{allocation:?}: {other:?}"),
        };
        let (next, word) = match (apply(&current, seen, event), event.recorded_as()) {
            (Ok(next), Some(word)) => (next, word),
            (Err(Refusal::StaleRevision { .. }), _) => return AuthorityMoved::Stale,
            (Err(refusal), _) => return AuthorityMoved::Refused(refusal),
            (Ok(_), None) => panic!("{event:?} is nobody's move"),
        };
        let seen = i64::try_from(seen).unwrap_or(i64::MAX);
        let verdict = Admin::connect().text(
            "select public.ops_move_by($1::text::uuid, $2, $3, $4, gen_random_uuid())",
            &[&allocation.0, &seen, &word, &next.stage.as_str()],
        );
        match verdict.as_str() {
            "moved" => AuthorityMoved::Moved(next),
            "unsettled" => AuthorityMoved::Unsettled,
            "sent" => AuthorityMoved::ReinstallSent,
            other => panic!("{event:?} from {current:?} answered {other}"),
        }
    }
}

journal_contract!(postgres());

/// A command's receipt is written by whoever sent it, and a controller's word stands only beside it (migration 0061).
#[test]
fn settles_only_as_the_commands_receipt_says() {
    let mut pg = postgres();
    let wanted = Intent {
        allocation: pg.server(),
        generation: Generation(1),
        kind: CommandKind::Create,
        attempt: 1,
    };
    let Ok(Reservation::Reserved(ticket)) = pg.journal().reserve(&wanted, &Holder("ops-a".into()), LEASE) else {
        panic!("not reserved");
    };
    let reference = ProviderRef(format!("order-{}", wanted.allocation.0));
    let refused = |answer: Result<bool, JournalFault>| matches!(answer, Err(JournalFault::Refused(_)));

    let before_it_was_sent = pg.journal().settle(ticket, Settle::Accepted(reference.clone()));
    pg.answered(ticket, Some(&reference));
    let under_another = pg
        .journal()
        .settle(ticket, Settle::Accepted(ProviderRef("another".into())));
    let as_refused = pg.journal().settle(ticket, Settle::Refused);
    let as_never_sent = pg.journal().settle(ticket, Settle::TurnedDown);
    let as_it_says = pg.journal().settle(ticket, Settle::Accepted(reference));

    assert!(refused(before_it_was_sent), "accepted before it was sent");
    assert!(refused(under_another), "accepted under another reference");
    assert!(refused(as_refused), "refused though it was taken");
    assert!(refused(as_never_sent), "given back though it left");
    assert_eq!(as_it_says, Ok(true));
}

/// The work list on Postgres: Rust Ops lists it as `uwu_ops`, and a desired state is written through `ops_desire` as the
/// tables' owner, the door's one caller until the product's writer comes (W-236). Rust Ops moves who holds a server on
/// the same connection.
struct PgServers {
    journal: PostgresJournal<NoTls>,
    admin: Admin,
}

fn postgres_servers() -> PgServers {
    PgServers {
        journal: journal("ops-desires"),
        admin: Admin::connect(),
    }
}

impl DesiresBench for PgServers {
    type Store = PostgresJournal<NoTls>;

    fn store(&mut self) -> &mut PostgresJournal<NoTls> {
        &mut self.journal
    }

    fn adopt(&mut self) -> AllocationId {
        let server = self.admin.server();
        assert_eq!(self.journal.adopt(&server), Ok(Some(Generation(1))));
        server
    }

    fn stranger(&mut self) -> AllocationId {
        self.admin.server()
    }

    /// Under the server's own organization, as the product's writer will name it.
    fn desire(&mut self, allocation: &AllocationId, seen: Generation, state: DesiredState) -> DesireWritten {
        let seen = i64::try_from(seen.0).unwrap_or(i64::MAX);
        let word = match state {
            DesiredState::Running => "running",
            DesiredState::Ended => "ended",
        };
        match self.admin.wants(allocation, seen, word).as_str() {
            "written" => DesireWritten::Written,
            "stale" => DesireWritten::Stale,
            "unadopted" => DesireWritten::Unadopted,
            other => panic!("ops_desire answered {other}"),
        }
    }
}

desires_contract!(postgres_servers());

impl AuthoritiesBench for PgServers {
    type Store = PostgresJournal<NoTls>;

    fn store(&mut self) -> &mut PostgresJournal<NoTls> {
        &mut self.journal
    }

    fn adopt(&mut self) -> AllocationId {
        DesiresBench::adopt(self)
    }

    fn stranger(&mut self) -> AllocationId {
        DesiresBench::stranger(self)
    }

    fn report(&mut self, allocation: &AllocationId, seen: u64, fact: Fact) -> ReportWritten {
        match said(&self.admin, allocation, seen, fact)
            .as_deref()
            .map_err(String::as_str)
        {
            Ok("written") => ReportWritten::Written,
            Ok("stale") => ReportWritten::Stale,
            Ok("unadopted") => ReportWritten::Unadopted,
            Err("22023") => ReportWritten::Refused,
            other => panic!("{fact:?} answered {other:?}"),
        }
    }

    /// The product's server opens the admission a reinstall carries, and the host brings it with a key of its own; both
    /// as the tables' owner.
    fn host_asks(&mut self, allocation: &AllocationId) -> HostSeen {
        let verdict = self.admin.text(
            "with opened as (
               select o.token from public.ops_allocations a,
                 lateral public.ops_agent_open(a.server_id, a.generation, 60) o
                where a.server_id = $1::text::uuid)
             select e.verdict from opened, lateral public.ops_agent_enroll($1::text::uuid, opened.token,
               encode(sha256(uuid_send(gen_random_uuid())), 'hex')) e",
            &[&allocation.0],
        );
        match verdict.as_str() {
            "later" => HostSeen::Heard,
            "enrolled" => HostSeen::LetIn,
            other => panic!("the host of {allocation:?} was answered {other}"),
        }
    }

    fn answered(&mut self, ticket: Ticket, taken_as: Option<&ProviderRef>) {
        self.admin.answered(ticket.intent_id, taken_as);
    }
}

/// How long a server has stood where it does is the database's clock at both ends, and a move by hand begins it again,
/// though no kept move names it.
#[test]
fn reads_how_long_a_server_has_stood_from_its_last_move() {
    let mut servers = postgres_servers();
    let server = DesiresBench::adopt(&mut servers);
    let stood = |servers: &mut PgServers| match servers.journal.rebuild(&server) {
        Ok(Some(rebuild)) => rebuild.stood_ms,
        other => panic!("{other:?}"),
    };
    const HOUR: u64 = 3_600_000;

    // under the table's own trigger any update is a move of now, so the hours are written past it
    servers.admin.batch(&format!(
        "set session_replication_role = replica;
         update public.ops_allocations set moved_at = now() - interval '5 hours' where server_id = '{}';
         set session_replication_role = origin",
        server.0
    ));
    let after = stood(&mut servers);
    assert!((5 * HOUR..5 * HOUR + 60_000).contains(&after), "{after}");
    servers.admin.batch(&format!(
        "update public.ops_allocations set stage = 'handover_requested', revision = revision + 1 where server_id = '{}'",
        server.0
    ));
    let after = stood(&mut servers);
    assert!(after < 60_000, "{after}");
}

/// The product's report of `fact` at revision `seen`, which the journal must take.
fn product_reports(admin: &Admin, server: &AllocationId, seen: u64, fact: Fact) {
    let answer = said(admin, server, seen, fact);
    assert_eq!(answer.as_deref(), Ok("written"), "{fact:?} at revision {seen}");
}

/// The door's answer to `fact`, or the SQLSTATE it raised: the product's own report through `ops_report`, a person's
/// word through `ops_review` with no post let go of. Under the server's own organization, as the product names it, and
/// as the tables' owner.
fn said(admin: &Admin, server: &AllocationId, seen: u64, fact: Fact) -> Result<String, String> {
    let seen = i64::try_from(seen).unwrap_or(i64::MAX);
    match fact {
        Fact::IntakeFrozen => admin.answer(
            "select public.ops_report(s.id, s.org_id, $2, 'intake_frozen', null, null) from public.managed_servers s
              where s.id = $1::text::uuid",
            &[&server.0, &seen],
        ),
        Fact::Drained {
            unknown_effects,
            export,
        } => {
            let unknown = i32::try_from(unknown_effects).unwrap_or(i32::MAX);
            let export = match export {
                Export::Verified => "verified",
                Export::Waived => "waived",
                Export::Missing => "missing",
            };
            admin.answer(
                "select public.ops_report(s.id, s.org_id, $2, 'drained', $3, $4) from public.managed_servers s
                  where s.id = $1::text::uuid",
                &[&server.0, &seen, &unknown, &export],
            )
        }
        Fact::Reviewed => admin.answer(
            "select public.ops_review(s.id, s.org_id, $2, gen_random_uuid(), '{}') from public.managed_servers s
              where s.id = $1::text::uuid",
            &[&server.0, &seen],
        ),
    }
}

authorities_contract!(postgres_servers());

impl ReleasesBench for PgServers {
    /// The server's host is let in when none is yet, whatever the generation is by then, and says it through the product's
    /// door, as the product puts one off through its own, all as the tables' owner.
    fn release_ends(&mut self, allocation: &AllocationId, sequence: u64, ended: ReleaseEnded) {
        let is_in = self.admin.text(
            "select exists(select 1 from public.ops_agents
              where server_id = $1::text::uuid and ended_at is null and enrolled_at is not null)::text",
            &[&allocation.0],
        );
        if is_in != "true" {
            assert_eq!(self.host_asks(allocation), HostSeen::LetIn, "{allocation:?}");
        }
        let sequence = i64::try_from(sequence).unwrap_or(i64::MAX);
        let put_off = "select public.ops_release_put_off($1::text::uuid, $2)";
        let (door, word) = match ended {
            ReleaseEnded::CustomerBusy => {
                assert_eq!(self.admin.text(put_off, &[&allocation.0, &sequence]), "written");
                return;
            }
            ReleaseEnded::Healthy => ("ops_release_report", "healthy"),
            ReleaseEnded::RolledBack => ("ops_release_report", "rolled_back"),
            ReleaseEnded::Stuck => ("ops_release_report", "stuck"),
            ReleaseEnded::Refused => ("ops_release_refuse", "expired"),
            ReleaseEnded::NoWayBack => ("ops_release_refuse", "no_way_back"),
        };
        let verdict = self.admin.text(
            &format!(
                "select r.verdict from public.ops_agents g, lateral public.{door}(g.public_key, $2, $3) r
                  where g.server_id = $1::text::uuid and g.ended_at is null"
            ),
            &[&allocation.0, &sequence, &word],
        );
        assert_eq!(verdict, "written", "release {sequence} {word}");
    }

    fn offers(&mut self, allocation: &AllocationId, sequence: u64) -> Offered {
        let sequence = i64::try_from(sequence).unwrap_or(i64::MAX);
        let over_work = self.admin.text(
            "select over_work::text from public.ops_releases
              where server_id = $1::text::uuid and sequence = $2 and kept_at is not null",
            &[&allocation.0, &sequence],
        );
        match over_work.as_str() {
            "true" => Offered::OverWork,
            _ => Offered::OnceQuiet,
        }
    }
}

releases_contract!(postgres_servers());

/// The same rules with every call over TLS, the server's certificate checked against the root it was given.
mod over_tls {
    use super::*;

    journal_contract!(postgres_over_tls());
}

#[test]
fn reaches_through_a_unix_socket_only_when_no_certificate_is_checked() {
    for settings in [
        "host=127.0.0.1 user=uwu_ops sslmode=disable",
        "host=db.example.com user=uwu_ops sslmode=prefer",
        "host=db.example.com user=uwu_ops sslmode=require",
        "hostaddr=127.0.0.1 user=uwu_ops",
        "host=/tmp hostaddr=127.0.0.1 user=uwu_ops sslmode=disable",
        "user=uwu_ops",
    ] {
        let answer = PostgresJournal::connect_local(settings, None).map(|_| ());
        assert!(
            matches!(answer, Err(JournalFault::Refused(_))),
            "{settings}: {answer:?}"
        );
    }
}

#[test]
fn checks_a_certificate_only_against_a_host_it_can_name() {
    for settings in [
        "host=/tmp user=uwu_ops",
        "host=localhost,/tmp user=uwu_ops",
        "hostaddr=127.0.0.1 port=1 user=uwu_ops",
        "user=uwu_ops",
    ] {
        let answer = PostgresJournal::connect_verified(settings, None, PARSE_ONLY_ROOT.as_bytes()).map(|_| ());
        assert!(
            matches!(answer, Err(JournalFault::Refused(_))),
            "{settings}: {answer:?}"
        );
    }
}

#[test]
fn trusts_exactly_one_root_certificate() {
    let two = format!("{PARSE_ONLY_ROOT}{PARSE_ONLY_ROOT}");
    let broken = PARSE_ONLY_ROOT.replace("MIIBtDCC", "MIIBtD!!");
    for root in [&b""[..], b"not a certificate", two.as_bytes(), broken.as_bytes()] {
        let answer =
            PostgresJournal::connect_verified("host=localhost hostaddr=127.0.0.1 port=1 user=uwu_ops", None, root)
                .map(|_| ());
        assert!(
            matches!(answer, Err(JournalFault::Refused(_))),
            "{}: {answer:?}",
            String::from_utf8_lossy(root)
        );
    }
}

#[test]
fn lets_a_checked_connection_try_the_network() {
    let answer = PostgresJournal::connect_verified(
        "host=localhost hostaddr=127.0.0.1 port=1 user=uwu_ops",
        None,
        PARSE_ONLY_ROOT.as_bytes(),
    )
    .map(|_| ());
    assert_eq!(answer, Err(JournalFault::Unavailable(Unanswered::Connect)));
}

#[test]
fn never_speaks_without_tls_to_a_server_that_refuses_it() {
    let refusing = TcpListener::bind("127.0.0.1:0").unwrap_or_else(|e| panic!("listen: {e}"));
    let port = refusing
        .local_addr()
        .map(|a| a.port())
        .unwrap_or_else(|e| panic!("port: {e}"));
    let heard = std::thread::spawn(move || {
        let (mut stream, _) = refusing.accept().unwrap_or_else(|e| panic!("accept: {e}"));
        let mut request = [0_u8; 8];
        stream.read_exact(&mut request).unwrap_or_else(|e| panic!("read: {e}"));
        stream.write_all(b"N").unwrap_or_else(|e| panic!("write: {e}"));
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap_or_else(|e| panic!("timeout: {e}"));
        let mut after = Vec::new();
        // the bytes read before a time-out stay in `after`
        let _ = stream.read_to_end(&mut after);
        (request, after)
    });
    let answer = PostgresJournal::connect_verified(
        &format!("host=localhost hostaddr=127.0.0.1 port={port} user=uwu_ops sslmode=prefer"),
        None,
        PARSE_ONLY_ROOT.as_bytes(),
    )
    .map(|_| ());
    // tokio-postgres says a server that declines TLS in words of its own, not the TLS library's: a connection refused
    assert_eq!(answer, Err(JournalFault::Unavailable(Unanswered::Connect)));
    let (request, after) = heard.join().unwrap_or_else(|_| panic!("the listener panicked"));
    // SSLRequest: a length of 8, then the code 80877103
    assert_eq!(request, [0, 0, 0, 8, 0x04, 0xd2, 0x16, 0x2f]);
    assert!(after.is_empty(), "the journal went on without TLS: {after:?}");
}

#[test]
fn gives_up_on_a_database_that_never_answers() {
    let silent = TcpListener::bind("127.0.0.1:0").unwrap_or_else(|e| panic!("listen: {e}"));
    let port = silent
        .local_addr()
        .map(|a| a.port())
        .unwrap_or_else(|e| panic!("port: {e}"));
    let started = Instant::now();
    let answer = PostgresJournal::connect_verified(
        &format!("host=localhost hostaddr=127.0.0.1 port={port} user=uwu_ops"),
        None,
        PARSE_ONLY_ROOT.as_bytes(),
    )
    .map(|_| ());
    assert_eq!(answer, Err(JournalFault::Unavailable(Unanswered::CallLimit)));
    assert!(started.elapsed() < Duration::from_secs(20), "{:?}", started.elapsed());
}

#[test]
fn reaches_over_tls_whatever_the_settings_say_of_sslmode() {
    let admin = Admin::connect();
    for mode in ["disable", "prefer", "require"] {
        let application = format!("ops-sslmode-{mode}");
        let settings = format!("{} sslmode={mode}", tls_as_ops("localhost", &application));
        let mut journal = PostgresJournal::connect_verified(&settings, password(), &root("UWU_OPS_TEST_ROOT"))
            .unwrap_or_else(|fault| panic!("{mode}: {fault:?}"));
        assert_eq!(journal.read(&admin.server()), Ok(None), "{mode}");
        let encrypted = admin.text(
            "select string_agg(s.ssl::text, ',') from pg_stat_ssl s
               join pg_stat_activity a using (pid) where a.application_name = $1",
            &[&application],
        );
        assert_eq!(encrypted, "true", "{mode}");
    }
}

#[test]
fn refuses_a_certificate_another_root_signed() {
    let answer = PostgresJournal::connect_verified(
        &tls_as_ops("localhost", "ops-other-root"),
        password(),
        &root("UWU_OPS_TEST_OTHER_ROOT"),
    )
    .map(|_| ());
    assert_eq!(answer, Err(JournalFault::Unavailable(Unanswered::Tls)));
}

#[test]
fn refuses_a_certificate_issued_to_another_name() {
    let answer = PostgresJournal::connect_verified(
        &tls_as_ops("db.example.com", "ops-other-name"),
        password(),
        &root("UWU_OPS_TEST_ROOT"),
    )
    .map(|_| ());
    assert_eq!(answer, Err(JournalFault::Unavailable(Unanswered::Tls)));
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
fn says_what_to_write_for_the_sslmode_libpq_would_verify_with() {
    let answer =
        PostgresJournal::connect_verified("host=localhost sslmode=verify-full", None, PARSE_ONLY_ROOT.as_bytes())
            .map(|_| ());
    assert!(
        matches!(answer, Err(JournalFault::Refused(why)) if why.contains("sslmode=require")),
        "{answer:?}"
    );
}

#[test]
fn refuses_settings_that_do_not_parse() {
    for answer in [
        PostgresJournal::connect_local("host=/tmp port=not-a-port", None).map(|_| ()),
        PostgresJournal::connect_verified("host=localhost port=not-a-port", None, PARSE_ONLY_ROOT.as_bytes())
            .map(|_| ()),
        PostgresJournal::connect_verified("host=localhost sslmode=verify-full", None, PARSE_ONLY_ROOT.as_bytes())
            .map(|_| ()),
    ] {
        assert!(matches!(answer, Err(JournalFault::Refused(_))), "{answer:?}");
    }
}

#[test]
fn refuses_settings_that_carry_a_password() {
    let local = [
        "host=/tmp user=uwu_ops password=written-down",
        "postgresql://uwu_ops:written-down@%2Ftmp/race",
    ];
    let checked = [
        "host=localhost user=uwu_ops password=written-down",
        "postgresql://uwu_ops:written-down@localhost/race",
    ];
    let answers =
        local
            .iter()
            .map(|settings| PostgresJournal::connect_local(settings, None).map(|_| ()))
            .chain(checked.iter().map(|settings| {
                PostgresJournal::connect_verified(settings, None, PARSE_ONLY_ROOT.as_bytes()).map(|_| ())
            }));
    for answer in answers {
        assert!(
            matches!(answer, Err(JournalFault::Refused(why)) if why.contains("apart from the settings")),
            "{answer:?}"
        );
    }
}

#[test]
fn takes_a_password_of_1_to_1024_bytes_without_a_nul() {
    for refused in [Vec::new(), vec![0], b"pass\0word".to_vec(), vec![b'p'; 1025]] {
        let length = refused.len();
        assert!(
            matches!(JournalPassword::new(refused), Err(JournalFault::Refused(_))),
            "{length} bytes"
        );
    }
    for taken in [vec![b'p'], vec![b'p'; 1024], "كلمة سر".as_bytes().to_vec()] {
        let length = taken.len();
        assert!(JournalPassword::new(taken).is_ok(), "{length} bytes");
    }
}

#[test]
fn shows_nothing_of_a_password() {
    let password = JournalPassword::new(b"written-down".to_vec()).unwrap_or_else(|fault| panic!("{fault:?}"));
    assert_eq!(format!("{password:?}"), "Password(..)");
}

#[test]
fn signs_in_with_the_password_it_is_handed_and_with_no_other() {
    let admin = Admin::connect();
    let wrong = JournalPassword::new(b"not-the-password".to_vec()).unwrap_or_else(|fault| panic!("{fault:?}"));
    let refused = PostgresJournal::connect_verified(
        &tls_as_ops("localhost", "ops-wrong-password"),
        Some(wrong),
        &root("UWU_OPS_TEST_ROOT"),
    )
    .map(|_| ());
    assert!(
        matches!(refused, Err(JournalFault::Refused(why)) if why.contains("password")),
        "{refused:?}"
    );
    let unsigned = PostgresJournal::connect_verified(
        &tls_as_ops("localhost", "ops-no-password"),
        None,
        &root("UWU_OPS_TEST_ROOT"),
    )
    .map(|_| ());
    assert_eq!(unsigned, Err(JournalFault::Unavailable(Unanswered::Connect)));
    let mut journal = verified("ops-right-password");
    assert_eq!(journal.read(&admin.server()), Ok(None));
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
    assert!(matches!(
        journal.desires(Some(&AllocationId("server-1".into())), 10),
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
    let mut stranger =
        PostgresJournal::connect_local(&settings, None).unwrap_or_else(|fault| panic!("connect: {fault:?}"));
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
        matches!(first, Ok(Some(_)) | Err(JournalFault::Unavailable(_))),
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
    assert_eq!(blocked, Err(JournalFault::Unavailable(Unanswered::LockLimit)));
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

#[test]
fn moves_a_server_for_one_of_eight_controllers_at_once() {
    let admin = Admin::connect();
    let server = admin.frozen_server();
    let start = Barrier::new(8);
    let answers: Vec<_> = std::thread::scope(|scope| {
        let racers: Vec<_> = (0..8)
            .map(|_| {
                let (server, start) = (&server, &start);
                scope.spawn(move || {
                    let mut ops = journal("ops-authority-race");
                    start.wait();
                    ops.move_authority(server, 1, Event::IntakeFrozen)
                })
            })
            .collect();
        racers
            .into_iter()
            .map(|racer| racer.join().unwrap_or_else(|_| panic!("a racer panicked")))
            .collect()
    });
    let moved = answers
        .iter()
        .filter(|a| matches!(a, Ok(AuthorityMoved::Moved(_))))
        .count();
    let stale = answers.iter().filter(|a| **a == Ok(AuthorityMoved::Stale)).count();
    assert_eq!((moved, stale), (1, 7), "{answers:?}");
    let kept = admin.text(
        "select string_agg(event, ' ' order by revision) from public.ops_authority_moves where server_id = $1::text::uuid",
        &[&server.0],
    );
    assert_eq!(kept, "request_handover intake_frozen");
}

/// Until a session of `application` waits on a row lock, for at most a second and a half: the door's own wait is two.
fn until_it_waits_on_a_lock(watcher: &Admin, application: &str) {
    let started = Instant::now();
    while started.elapsed() < Duration::from_millis(1_500) {
        let waiting = watcher.text(
            "select count(*)::text from pg_stat_activity where application_name = $1 and wait_event_type = 'Lock'",
            &[&application],
        );
        if waiting == "1" {
            return;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    panic!("{application} never waited on the lock");
}

#[test]
fn answers_stale_when_the_server_moves_between_its_read_and_its_door() {
    let admin = Admin::connect();
    let watcher = Admin::connect();
    let server = admin.frozen_server();
    let mut ops = journal("ops-authority-late");
    // connected before the lock, so its door waits on the lock alone
    assert!(matches!(ops.authority(&server), Ok(Some(_))));
    admin.run("begin", &[]);
    admin.run(
        "select 1 from public.ops_allocations where server_id = $1::text::uuid for update",
        &[&server.0],
    );
    let answer = std::thread::scope(|scope| {
        // its read of revision 1 does not wait on the lock; its door does
        let late = scope.spawn(|| ops.move_authority(&server, 1, Event::IntakeFrozen));
        until_it_waits_on_a_lock(&watcher, "ops-authority-late");
        // its owner calls the handover off meanwhile
        admin.run(
            "select public.ops_move_by($1::text::uuid, 1, 'cancel', 'managed', gen_random_uuid())",
            &[&server.0],
        );
        admin.run("commit", &[]);
        late.join().unwrap_or_else(|_| panic!("the late mover panicked"))
    });
    assert_eq!(answer, Ok(AuthorityMoved::Stale));
}

#[test]
fn answers_unadopted_when_the_server_leaves_the_journal_between_its_read_and_its_door() {
    let admin = Admin::connect();
    let watcher = Admin::connect();
    let server = admin.frozen_server();
    let mut ops = journal("ops-authority-gone");
    // connected before the lock, so its door waits on the lock alone
    assert!(matches!(ops.authority(&server), Ok(Some(_))));
    admin.run("begin", &[]);
    admin.run(
        "select 1 from public.ops_allocations where server_id = $1::text::uuid for update",
        &[&server.0],
    );
    let answer = std::thread::scope(|scope| {
        let late = scope.spawn(|| ops.move_authority(&server, 1, Event::IntakeFrozen));
        until_it_waits_on_a_lock(&watcher, "ops-authority-gone");
        // only the tables' owner removes an allocation, by hand, and what was kept of it first: no role's door does
        for table in ["ops_reports", "ops_authority_moves", "ops_allocations"] {
            admin.run(
                &format!("delete from public.{table} where server_id = $1::text::uuid"),
                &[&server.0],
            );
        }
        admin.run("commit", &[]);
        late.join().unwrap_or_else(|_| panic!("the late mover panicked"))
    });
    assert_eq!(answer, Ok(AuthorityMoved::Unadopted));
}

#[test]
fn keeps_every_move_in_the_words_the_machine_names_it() {
    let admin = Admin::connect();
    let server = admin.server();
    let mut ops = journal("ops-authority-kept");
    assert_eq!(ops.adopt(&server), Ok(Some(Generation(1))));
    let mut seen = 0;
    for event in [Event::RequestHandover, Event::IntakeFrozen, Event::Cancel] {
        if event == Event::IntakeFrozen {
            product_reports(&admin, &server, seen, Fact::IntakeFrozen);
        }
        let Ok(AuthorityMoved::Moved(next)) = ops.moved_by_its_own(&server, seen, event) else {
            panic!("{event:?} from revision {seen} did not move");
        };
        seen = next.revision;
    }
    let kept: Vec<String> = admin
        .run(
            "select concat_ws(' ', revision, event, from_stage, to_stage, generation)
               from public.ops_authority_moves where server_id = $1::text::uuid order by revision",
            &[&server.0],
        )
        .iter()
        .map(|row| row.try_get(0).unwrap_or_else(|e| panic!("a kept move: {e}")))
        .collect();
    assert_eq!(
        kept,
        [
            "1 request_handover managed handover_requested 1",
            "2 intake_frozen handover_requested draining 2",
            "3 cancel draining managed 3",
        ]
    );
}
