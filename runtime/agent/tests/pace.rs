//! How often a host asks at its busiest, whatever goes wrong with its releases. The pace of one that has none, by what it
//! hears alone, is `program.rs`.

mod common;

use std::collections::BTreeMap;
use std::{fs, io};

use common::machine::Cut;
use common::server::Server;
use common::{door_limit, RESTART_AFTER};
use uwu_agent::Turn;

const MINUTE: u64 = 60_000;
/// How long a wait is, is drawn by the moment its answer came. By this one each of the first four is as short as it can
/// be: half of 5, 10, 20 and 40 seconds.
const DRAWS_THE_SHORTEST: u64 = 2_501 * 5_001 * 10_001 * 20_001 - 1;

const SERVERS: [fn() -> Server; 3] = [offered_its_first, with_an_ending_to_tell, with_one_half_applied];

/// What goes wrong under a start.
const WRONG: [fn(&Server); 11] = [
    |_| (),
    // then all goes well: every ask a start has, after waits that are its shortest
    |server| lose(server, "enroll", 1),
    |server| lose(server, "enroll", 2),
    |server| lose(server, "enroll", 3),
    |server| lose(server, "report", 99),
    |server| lose(server, "newest", 99),
    |server| server.office.borrow_mut().generation = 4,
    |server| server.office.borrow_mut().is_at_work = true,
    |server| server.machine.borrow_mut().fails = BTreeMap::from([("fetch engine", 99)]),
    |server| server.machine.borrow_mut().fails = BTreeMap::from([("install engine", 99)]),
    keeps_no_release,
];

fn offered_its_first() -> Server {
    let server = Server::new();
    server.issue(1, '1', None);
    server
}

/// Its first release ended and nobody heard how, and a second one waits.
fn with_an_ending_to_tell() -> Server {
    let mut server = offered_its_first();
    server.run(3);
    server.issue(2, '2', Some(1));
    server
}

fn with_one_half_applied() -> Server {
    let mut server = offered_its_first();
    // its images are two asks of the machine, and its first install the third
    server.machine.borrow_mut().cuts.push(Cut::After(3));
    assert!(!server.run(3));
    server.issue(2, '2', Some(1));
    server
}

fn lose(server: &Server, name: &'static str, times: usize) {
    server.office.borrow_mut().lost = vec![name; times];
}

fn keeps_no_release(server: &Server) {
    let releases = server.disk.home.join("releases");
    if releases.exists() {
        fs::remove_dir_all(&releases).unwrap_or_else(|e| panic!("{e}"));
    }
    fs::write(releases, "").unwrap_or_else(|e| panic!("{e}"));
}

/// When a start asks, in milliseconds since it began, for as long as its service manager waits before the next one.
fn asks_of_a_start(server: &Server) -> Vec<u64> {
    let mut program = server.program(io::sink());
    let mut asks = Vec::new();
    let mut now = 0;
    // one that never waits is not followed for ever
    while now <= RESTART_AFTER && asks.len() <= door_limit() {
        asks.push(now);
        match program.turn(|| DRAWS_THE_SHORTEST) {
            Ok(Turn::Again { wait_ms }) => now += wait_ms,
            other => panic!("{other:?}"),
        }
    }
    asks
}

/// The service manager starts a program that failed again after 30 seconds. So the busiest minute holds what one start
/// asks until it fails, and what the next asks in the half minute that is left of it: even then the door hears half of
/// what it takes from one address, or less.
#[test]
fn a_host_never_asks_more_than_half_of_what_the_door_takes_whatever_goes_wrong_with_a_release() {
    let unheard = offered_its_first();
    lose(&unheard, "enroll", 99);
    assert_eq!(asks_of_a_start(&unheard), [0, 2_500, 7_500, 17_500]);

    let mut starts = Vec::new();
    for server in SERVERS {
        for go_wrong in WRONG {
            let server = server();
            go_wrong(&server);
            starts.push(asks_of_a_start(&server));
        }
    }
    let within = |ms: u64| starts.iter().map(|asks| asks.partition_point(|at| *at <= ms)).max();
    for failed_at in (0..=RESTART_AFTER).step_by(500) {
        let left = MINUTE - RESTART_AFTER - failed_at;
        let asked = within(failed_at).unwrap_or_default() + within(left).unwrap_or_default();
        assert!(
            2 * asked <= door_limit(),
            "{asked} asks, by a start that failed after {failed_at} ms and the next"
        );
    }
}
