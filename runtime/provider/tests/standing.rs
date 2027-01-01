//! What a new record begins with, and what the daily look finds that a record does not explain.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod world;

use std::convert::Infallible;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use uwu_provider::ledger::{Entry, Ledger};
use uwu_provider::limits::{Limits, Terms};
use uwu_provider::servers::{Named, NewServer, Ordered, Provider, Server, Trouble, Wipe};
use uwu_provider::standing::{compare, opening, Difference, Look, Unfinished, Unpriced};
use uwu_provider::wire::{Allocation, Kind, Order, Status};
use uwu_provider::Day;

/// Two allocations, by their last figure.
const FIRST: &str = "6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13";
const SECOND: &str = "6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f14";
/// 2026-12-21, in milliseconds since 1970.
const NOW: u64 = 1_766_300_000_000 + 365 * 86_400_000;

/// The limits of a trial, as the gate's tests have them.
fn limits() -> Limits {
    Limits::parse(world::limits(|_| {}).as_bytes()).unwrap()
}

/// An allocation from its words.
fn allocation(text: &str) -> Allocation {
    Allocation::parse(text).unwrap()
}

/// A day from its words.
fn day(text: &str) -> Day {
    Day::parse(text).unwrap()
}

/// What the servers of these tests were asked for.
fn terms() -> Terms {
    Terms {
        product: "V153".to_owned(),
        region: "EU".to_owned(),
        monthly_cents: 550,
    }
}

/// A server of any name, on the terms above and with no end date.
fn server(id: &str, name: &str) -> Server {
    Server {
        id: id.to_owned(),
        name: name.to_owned(),
        status: Status::Running,
        ipv4: None,
        ends_on: None,
        product: Some("V153".to_owned()),
        region: Some("EU".to_owned()),
        has_add_ons: false,
    }
}

/// A server named as the gateway names one it ordered.
fn ours(id: &str, of: &str) -> Server {
    server(id, &format!("uwu-prod-{of}"))
}

/// The record's line for a server it holds.
fn found(id: &str, of: &str) -> Entry {
    Entry::Found {
        allocation: allocation(of),
        server: id.to_owned(),
        terms: terms(),
        as_asked: true,
    }
}

/// The record's line for a server that will end.
fn ends(id: &str, on: &str) -> Entry {
    Entry::Ends {
        server: id.to_owned(),
        on: day(on),
    }
}

/// The readings of a comparison, in the order they are made.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Reading {
    List,
    OneServer,
    System,
    Search,
}

/// A provider that is only read.
#[derive(Default)]
struct List {
    servers: Vec<Server>,
    /// Shown by their id alone: a list may be behind.
    unlisted: Vec<Server>,
    /// The one reading it says no to.
    refuses: Option<Reading>,
    lacks_the_system: bool,
    /// Its search by name brings more than it was asked for.
    is_wide: bool,
}

impl List {
    /// Stops a reading that this provider refuses.
    fn read(&self, reading: Reading) -> Result<(), Trouble> {
        match self.refuses == Some(reading) {
            true => Err(Trouble::Refused("HTTP 403".to_owned())),
            false => Ok(()),
        }
    }
}

/// It panics on anything but reading, which is all a comparison may do.
impl Provider for List {
    type Orderer = Infallible;
    type Ender = Infallible;
    type Wiper = Infallible;

    fn orderer(&self) -> Result<Infallible, Trouble> {
        unreachable!()
    }

    fn ender(&self) -> Result<Infallible, Trouble> {
        unreachable!()
    }

    fn wiper(&self) -> Result<Infallible, Trouble> {
        unreachable!()
    }

    fn servers(&self) -> Result<Vec<Server>, Trouble> {
        self.read(Reading::List)?;
        Ok(self.servers.clone())
    }

    fn server(&self, id: &str) -> Result<Option<Server>, Trouble> {
        self.read(Reading::OneServer)?;
        let mut all = self.servers.iter().chain(&self.unlisted);
        Ok(all.find(|server| server.id == id).cloned())
    }

    fn named(&self, name: &str) -> Result<Named, Trouble> {
        assert!(!name.starts_with("uwu-prod-"), "a name that may be a server's");
        self.read(Reading::Search)?;
        Ok(if self.is_wide { Named::Several } else { Named::Nothing })
    }

    fn has_system(&self) -> Result<bool, Trouble> {
        self.read(Reading::System)?;
        Ok(!self.lacks_the_system)
    }

    fn order(&self, _: Infallible, _: &NewServer<'_>) -> Result<Ordered, Trouble> {
        unreachable!()
    }

    fn cancel(&self, _: Infallible, _: &str) -> Result<Day, Trouble> {
        unreachable!()
    }

    fn wipe(&self, _: Infallible, _: &Wipe<'_>) -> Result<(), Trouble> {
        unreachable!()
    }

    fn was_wiped(&self, _: &str, _: &str) -> Result<bool, Trouble> {
        unreachable!()
    }
}

/// A record on the disk, gone when its test ends.
struct Record(PathBuf);

impl Record {
    /// Opened with the servers in `stands`.
    fn of(name: &str, stands: Vec<Entry>) -> Self {
        let path = std::env::temp_dir().join(format!("uwu-standing-{}-{name}", std::process::id()));
        drop(Ledger::create(&path, NOW, stands).unwrap());
        Record(path)
    }

    /// The record beside a provider that lists these servers.
    fn holds(&self, servers: Vec<Server>) -> Vec<Difference> {
        let list = List {
            servers,
            ..List::default()
        };
        self.against(&list)
    }

    /// The record beside `list`, looked through to the end.
    fn against(&self, list: &List) -> Vec<Difference> {
        let look = self.looked_at_beside(list);
        assert!(look.stopped.is_none(), "{look:?}");
        look.found
    }

    /// The record beside `list`, however far the look gets.
    fn looked_at_beside(&self, list: &List) -> Look {
        compare(&limits(), list, &self.0, at(NOW))
    }
}

/// Takes the file away, a failed test's too.
impl Drop for Record {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// The clock's time, from milliseconds since 1970.
fn at(ms: u64) -> SystemTime {
    UNIX_EPOCH + Duration::from_millis(ms)
}

/// What a new record begins with when the provider shows `servers`.
fn opens_with(servers: &[Server]) -> Result<Vec<Entry>, Unpriced> {
    opening(&limits(), servers, &day("2026-12-21"))
}

#[test]
fn a_new_record_begins_with_every_server_of_this_environment_that_has_not_ended() {
    let mut ending = ours("43", SECOND);
    ending.ends_on = Some(day("2026-12-21"));
    let mut ended = ours("44", FIRST);
    ended.ends_on = Some(day("2026-12-20"));
    let of_another = server("45", &format!("uwu-dev-{FIRST}"));
    let servers = [ours("42", FIRST), ending, ended, of_another, server("46", "mail")];
    let begins = [found("42", FIRST), found("43", SECOND), ends("43", "2026-12-21")];
    assert_eq!(opens_with(&servers), Ok(begins.to_vec()));
    assert_eq!(opens_with(&[]), Ok(vec![]));
}

#[test]
fn a_record_is_not_opened_on_a_server_whose_cost_the_limits_do_not_tell() {
    let changes: [fn(&mut Server); 5] = [
        |server| server.product = Some("V158".to_owned()),
        |server| server.product = None,
        |server| server.region = Some("US-east".to_owned()),
        |server| server.region = None,
        |server| server.has_add_ons = true,
    ];
    for change in changes {
        let mut unpriced = ours("42", FIRST);
        change(&mut unpriced);
        assert_eq!(opens_with(&[unpriced]), Err(Unpriced("42".to_owned())));
    }
}

#[test]
fn finds_nothing_where_the_provider_has_what_the_record_holds() {
    let record = Record::of("same", vec![found("42", FIRST), ends("42", "2027-01-20")]);
    let mut ending = ours("42", FIRST);
    ending.ends_on = Some(day("2027-01-20"));
    // 777 is one the limits say to leave alone
    assert_eq!(record.holds(vec![ending, server("777", "our own")]), []);
}

#[test]
fn finds_a_server_nobody_ordered_here_under_any_name() {
    let record = Record::of("strangers", vec![found("42", FIRST)]);
    let names = [
        "miner".to_owned(),
        format!("uwu-prod-{FIRST}"),
        format!("uwu-dev-{SECOND}"),
    ];
    for name in names {
        let stranger = Difference::Stranger {
            server: "99".to_owned(),
            name: name.clone(),
        };
        assert_eq!(record.holds(vec![ours("42", FIRST), server("99", &name)]), [stranger]);
    }
}

#[test]
fn takes_the_server_of_an_order_on_its_way_for_no_stranger() {
    let order = Order {
        kind: Kind::Create,
        allocation: allocation(FIRST),
        generation: 1,
        attempt: 1,
    };
    let sent = Entry::Sent {
        order,
        server: None,
        terms: Some(terms()),
    };
    let record = Record::of("on-its-way", vec![sent]);
    assert_eq!(record.holds(vec![ours("42", FIRST)]), []);
    assert_eq!(record.holds(vec![ours("42", SECOND)]).len(), 1);
    // nor does it miss a server that was never answered
    assert_eq!(record.holds(vec![]), []);
}

#[test]
fn finds_a_server_that_is_not_what_the_record_counts() {
    let record = Record::of("altered", vec![found("42", FIRST)]);
    let changes: [fn(&mut Server); 3] = [
        |server| server.product = Some("V158".to_owned()),
        |server| server.region = Some("US-east".to_owned()),
        |server| server.has_add_ons = true,
    ];
    for change in changes {
        let mut altered = ours("42", FIRST);
        change(&mut altered);
        let server = "42".to_owned();
        assert_eq!(record.holds(vec![altered]), [Difference::Altered { server }]);
    }
}

#[test]
fn finds_an_end_that_nobody_asked_for_here_and_one_that_was_taken_back() {
    let on = |text: &str| Some(day(text));
    let cases = [
        (None, on("2027-01-20")),
        (on("2027-01-20"), None),
        (on("2027-01-20"), on("2027-02-20")),
    ];
    for (nth, (recorded, shown)) in cases.into_iter().enumerate() {
        let mut stands = vec![found("42", FIRST)];
        stands.extend(recorded.as_ref().map(|on| ends("42", on.as_str())));
        let record = Record::of(&format!("ends-{nth}"), stands);
        let mut ending = ours("42", FIRST);
        ending.ends_on = shown.clone();
        let server = "42".to_owned();
        let ends = Difference::Ends {
            server,
            recorded,
            shown,
        };
        assert_eq!(record.holds(vec![ending]), [ends]);
    }
}

#[test]
fn finds_a_server_that_still_stands_well_after_its_last_day() {
    for (last, is_overdue) in [("2026-12-17", true), ("2026-12-18", false), ("2026-12-20", false)] {
        let record = Record::of(last, vec![found("42", FIRST), ends("42", last)]);
        let mut ended = ours("42", FIRST);
        ended.ends_on = Some(day(last));
        let overdue = Difference::Overdue {
            server: "42".to_owned(),
            on: day(last),
        };
        assert_eq!(
            record.holds(vec![ended]),
            if is_overdue { vec![overdue] } else { vec![] }
        );
    }
}

#[test]
fn finds_a_server_that_is_gone_once_the_provider_says_so_of_it() {
    let record = Record::of("missing", vec![found("42", FIRST)]);
    let server = "42".to_owned();
    assert_eq!(record.holds(vec![]), [Difference::Missing { server }]);
    let behind = List {
        unlisted: vec![ours("42", FIRST)],
        ..List::default()
    };
    assert_eq!(record.against(&behind), []);
    // on its last day it may be gone already, and after it is nobody's
    for on in ["2026-12-21", "2026-12-20"] {
        let past = Record::of("past", vec![found("42", FIRST), ends("42", on)]);
        assert_eq!(past.holds(vec![]), []);
    }
    let early = Record::of("early", vec![found("42", FIRST), ends("42", "2026-12-22")]);
    let server = "42".to_owned();
    assert_eq!(early.holds(vec![]), [Difference::Missing { server }]);
}

#[test]
fn finds_what_would_stop_the_next_order_before_there_is_one() {
    let record = Record::of("next-order", vec![]);
    let lacking = List {
        lacks_the_system: true,
        ..List::default()
    };
    assert_eq!(record.against(&lacking), [Difference::NoSystem]);
    let wide = List {
        is_wide: true,
        ..List::default()
    };
    assert_eq!(record.against(&wide), [Difference::WideSearch]);
}

#[test]
fn a_look_that_is_stopped_keeps_what_it_had_found() {
    let record = Record::of("stopped", vec![found("42", FIRST)]);
    let stranger = Difference::Stranger {
        server: "99".to_owned(),
        name: "miner".to_owned(),
    };
    let missing = Difference::Missing {
        server: "42".to_owned(),
    };
    let cases = [
        (Reading::List, vec![]),
        (Reading::OneServer, vec![stranger.clone()]),
        (Reading::System, vec![stranger.clone(), missing.clone()]),
        (Reading::Search, vec![stranger, missing, Difference::NoSystem]),
    ];
    for (refused, until_then) in cases {
        let look = record.looked_at_beside(&List {
            servers: vec![server("99", "miner")],
            lacks_the_system: true,
            refuses: Some(refused),
            ..List::default()
        });
        assert_eq!(look.found, until_then, "{refused:?}");
        assert!(matches!(look.stopped, Some(Unfinished::Provider(_))), "{refused:?}");
    }
}

#[test]
fn a_look_beside_no_record_says_that_it_was_stopped() {
    let record = Record::of("nowhere", vec![]);
    let look = compare(&limits(), &List::default(), &record.0.with_extension("none"), at(NOW));
    assert!(matches!(look.stopped, Some(Unfinished::Record(_))), "{look:?}");
}

#[test]
fn says_all_is_well_only_after_a_look_that_got_to_its_end() {
    let record = Record::of("words", vec![]);
    let said = |servers: &[Server], refuses| {
        let servers = servers.to_vec();
        let look = record.looked_at_beside(&List {
            servers,
            refuses,
            ..List::default()
        });
        look.to_string()
    };
    let stranger = "server 99, named \"miner\", was not ordered by the gateway\n";
    let stopped = "The look was not finished: there may be more than is said here.\n";
    let nobodys = [server("99", "miner")];
    assert_eq!(
        said(&[], None),
        "Everything at the provider is as the record holds it.\n"
    );
    assert_eq!(said(&nobodys, None), stranger);
    assert_eq!(said(&[], Some(Reading::System)), stopped);
    assert_eq!(said(&nobodys, Some(Reading::System)), format!("{stranger}{stopped}"));
}

#[test]
fn looks_at_a_record_without_touching_a_line_that_is_being_written() {
    let record = Record::of("being-written", vec![found("42", FIRST)]);
    let mut bytes = std::fs::read(&record.0).unwrap();
    bytes.extend_from_slice(b"{\"n\":3,\"at\":17");
    std::fs::write(&record.0, &bytes).unwrap();
    assert_eq!(record.holds(vec![ours("42", FIRST)]), []);
    assert_eq!(std::fs::read(&record.0).unwrap(), bytes);
}
