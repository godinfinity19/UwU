//! The gateway's own record of what it sent: written before anything leaves, read whole at a start, and counted from.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fs;
use std::io;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, UNIX_EPOCH};

use uwu_provider::ledger::{look, Entry, Fate, Ledger, Page, Unreadable, Unwritten};
use uwu_provider::limits::Terms;
use uwu_provider::told::untold;
use uwu_provider::wire::{Allocation, Kind, Order};
use uwu_provider::Day;

/// 2026-12-30 at noon, UTC.
const NOON: u64 = 1_798_632_000_000;
/// In milliseconds.
const HOUR: u64 = 3_600_000;

/// A folder for one test's record, gone when the test ends.
struct Folder(PathBuf);

impl Folder {
    /// Under the build's own folder, and another for every call.
    fn new() -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let name = format!("ledger-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
        let folder = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(name);
        fs::create_dir_all(&folder).unwrap();
        Folder(folder)
    }

    /// Where the record lies in it.
    fn file(&self) -> PathBuf {
        self.0.join("ledger.jsonl")
    }
}

/// Takes the folder away, a failed test's too.
impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// An allocation that differs from the others in its last two figures.
fn allocation(last: u8) -> Allocation {
    Allocation::parse(&format!("3f0c1f0e-9b7a-4c55-8a53-0e4f0f6f2b{last:02x}")).unwrap()
}

/// The first try of a command.
fn order(kind: Kind, last: u8) -> Order {
    Order {
        kind,
        allocation: allocation(last),
        generation: 1,
        attempt: 1,
    }
}

/// One product in one region, at the price a test names.
fn terms(monthly_cents: u32) -> Terms {
    Terms {
        product: "V153".to_owned(),
        region: "EU".to_owned(),
        monthly_cents,
    }
}

/// The line kept before an order leaves.
fn created(last: u8, monthly_cents: u32) -> Entry {
    Entry::Sent {
        order: order(Kind::Create, last),
        server: None,
        terms: Some(terms(monthly_cents)),
    }
}

/// The line kept once the provider named the server.
fn accepted(last: u8, server: &str) -> Entry {
    Entry::Accepted {
        order: order(Kind::Create, last),
        server: server.to_owned(),
        as_asked: true,
    }
}

/// The line that lets go of the second allocation's order.
fn lost() -> Entry {
    Entry::Lost {
        allocation: allocation(2),
    }
}

/// A day from its words.
fn day(text: &str) -> Day {
    Day::parse(text).unwrap()
}

/// What stands on the 30th of December: how many servers, and what they cost.
fn standing(ledger: &Ledger) -> (usize, u32) {
    let today = Day::at(UNIX_EPOCH + Duration::from_millis(NOON)).unwrap();
    let standing: Vec<_> = ledger.book().standing(&today).collect();
    (
        standing.len(),
        standing.iter().map(|server| server.terms.monthly_cents).sum(),
    )
}

#[test]
fn is_opened_once_and_never_made_again_by_itself() {
    let folder = Folder::new();
    assert!(matches!(Ledger::open(&folder.file(), None), Err(Unreadable::Missing)));
    let ledger = Ledger::create(&folder.file(), NOON, Vec::new()).unwrap();
    assert_eq!(ledger.book().opened_at(), NOON);
    assert!(
        Ledger::create(&folder.file(), NOON, Vec::new()).is_err(),
        "the first ledger was written over"
    );
    assert_eq!(Ledger::open(&folder.file(), None).unwrap().book().opened_at(), NOON);
}

#[test]
fn counts_the_same_after_a_restart() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), NOON, Vec::new()).unwrap();
    ledger.write(NOON, created(1, 550)).unwrap();
    ledger.write(NOON, accepted(1, "9001")).unwrap();
    ledger.write(NOON, created(2, 700)).unwrap();
    drop(ledger);

    let mut ledger = Ledger::open(&folder.file(), None).unwrap();
    assert_eq!(standing(&ledger), (2, 1250));
    assert_eq!(ledger.book().left_in_a_day(Kind::Create, NOON), 2);
    ledger.write(NOON, created(3, 1)).unwrap();
    assert_eq!(standing(&Ledger::open(&folder.file(), None).unwrap()), (3, 1251));
}

#[test]
fn starts_from_the_servers_that_stand_already() {
    let folder = Folder::new();
    let found = Entry::Found {
        allocation: allocation(7),
        server: "9007".to_owned(),
        terms: terms(550),
        as_asked: true,
    };
    let ledger = Ledger::create(&folder.file(), NOON, vec![found]).unwrap();
    assert_eq!(standing(&ledger), (1, 550));
    assert_eq!(standing(&Ledger::open(&folder.file(), None).unwrap()), (1, 550));
}

#[test]
fn counts_a_days_commands_but_for_those_the_provider_refused() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), NOON, Vec::new()).unwrap();
    ledger.write(NOON, created(1, 550)).unwrap();
    let why = "no stock".to_owned();
    ledger
        .write(
            NOON,
            Entry::Refused {
                order: order(Kind::Create, 1),
                why,
            },
        )
        .unwrap();
    assert_eq!(ledger.book().left_in_a_day(Kind::Create, NOON + HOUR), 0);
    ledger.write(NOON, created(2, 550)).unwrap();
    ledger.write(NOON + HOUR, created(3, 550)).unwrap();
    let book = ledger.book();
    assert_eq!(book.left_in_a_day(Kind::Create, NOON + 2 * HOUR), 2);
    assert_eq!(book.left_in_a_day(Kind::Cancel, NOON + 2 * HOUR), 0);
    assert_eq!(
        book.left_in_a_day(Kind::Create, NOON + 24 * HOUR),
        1,
        "a day is twenty-four hours"
    );
}

#[test]
fn keeps_a_server_in_the_count_until_its_last_day_has_passed() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), NOON, Vec::new()).unwrap();
    let mut write = |entry| ledger.write(NOON, entry).unwrap();
    write(created(1, 550));
    write(accepted(1, "9001"));
    write(created(2, 550));
    write(Entry::Unanswered {
        order: order(Kind::Create, 2),
        why: "timeout".to_owned(),
    });
    write(created(3, 550));
    write(Entry::Refused {
        order: order(Kind::Create, 3),
        why: "no stock".to_owned(),
    });
    assert_eq!(
        standing(&ledger),
        (2, 1100),
        "an order without an answer may be a server"
    );

    ledger
        .write(
            NOON,
            Entry::Ends {
                server: "9001".to_owned(),
                on: day("2026-12-30"),
            },
        )
        .unwrap();
    assert_eq!(standing(&ledger).0, 2, "it is paid for until its last day has passed");
    ledger
        .write(
            NOON,
            Entry::Ends {
                server: "9001".to_owned(),
                on: day("2026-12-29"),
            },
        )
        .unwrap();
    assert_eq!(standing(&ledger).0, 1);

    ledger
        .write(
            NOON,
            Entry::Lost {
                allocation: allocation(2),
            },
        )
        .unwrap();
    assert_eq!(standing(&ledger).0, 0);
}

#[test]
fn takes_a_server_found_later_for_the_order_that_was_never_answered() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), NOON, Vec::new()).unwrap();
    ledger.write(NOON, created(1, 550)).unwrap();
    let found = |last, as_asked| Entry::Found {
        allocation: allocation(last),
        server: format!("900{last}"),
        terms: terms(550),
        as_asked,
    };
    ledger.write(NOON, found(1, true)).unwrap();
    ledger.write(NOON, found(1, true)).unwrap();
    assert_eq!(standing(&ledger).0, 1, "one server was counted twice");
    ledger.write(NOON, found(2, false)).unwrap();
    let today = day("2026-12-30");
    let not_as_asked: Vec<_> = ledger
        .book()
        .standing(&today)
        .filter(|server| !server.as_asked)
        .collect();
    assert_eq!(not_as_asked.len(), 1);
    assert_eq!(not_as_asked[0].server.as_deref(), Some("9002"));
}

#[test]
fn counts_a_server_found_standing_until_it_is_given_a_last_day_again() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), NOON, Vec::new()).unwrap();
    let ends = |on| Entry::Ends {
        server: "42".to_owned(),
        on: day(on),
    };
    for entry in [created(1, 550), accepted(1, "42"), ends("2026-12-29")] {
        ledger.write(NOON, entry).unwrap();
    }
    assert_eq!(standing(&ledger), (0, 0));
    let found = Entry::Found {
        allocation: allocation(1),
        server: "42".to_owned(),
        terms: terms(550),
        as_asked: false,
    };
    ledger.write(NOON, found).unwrap();
    assert_eq!(standing(&ledger), (1, 550));
    ledger.write(NOON, ends("2026-12-29")).unwrap();
    assert_eq!(standing(&ledger), (0, 0));
}

#[test]
fn keeps_that_what_came_of_an_order_is_not_what_was_asked_for() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), NOON, Vec::new()).unwrap();
    for last in [1, 2] {
        ledger.write(NOON, created(last, 550)).unwrap();
    }
    let found = Entry::Found {
        allocation: allocation(1),
        server: "9001".to_owned(),
        terms: terms(550),
        as_asked: false,
    };
    ledger.write(NOON, found).unwrap();
    let answered = Entry::Accepted {
        order: order(Kind::Create, 2),
        server: "9002".to_owned(),
        as_asked: false,
    };
    ledger.write(NOON, answered).unwrap();
    let today = day("2026-12-30");
    assert!(ledger.book().standing(&today).all(|server| !server.as_asked));
}

#[test]
fn knows_each_command_it_sent_and_what_became_of_it() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), 1_000, Vec::new()).unwrap();
    assert_eq!(ledger.book().sent(&order(Kind::Create, 1)), None);
    ledger.write(2_000, created(1, 450)).unwrap();
    let left = ledger.book().sent(&order(Kind::Create, 1)).unwrap();
    assert_eq!((&left.fate, &left.terms), (&Fate::Open, &Some(terms(450))));
    ledger.write(3_000, accepted(1, "42")).unwrap();

    let end = order(Kind::Cancel, 1);
    let ends = Entry::Sent {
        order: end.clone(),
        server: Some("42".to_owned()),
        terms: None,
    };
    ledger.write(4_000, ends).unwrap();
    assert_eq!(ledger.book().sent(&end).unwrap().server.as_deref(), Some("42"));
    let why = "no".to_owned();
    ledger
        .write(
            5_000,
            Entry::Refused {
                order: end.clone(),
                why,
            },
        )
        .unwrap();

    drop(ledger);
    let ledger = Ledger::open(&folder.file(), None).unwrap();
    let fate = |order: &Order| ledger.book().sent(order).map(|sent| sent.fate.clone());
    assert_eq!(fate(&order(Kind::Create, 1)), Some(Fate::Accepted("42".to_owned())));
    assert_eq!(fate(&end), Some(Fate::Refused));
    let second = Order {
        attempt: 2,
        ..order(Kind::Create, 1)
    };
    assert_eq!(fate(&second), None);
}

#[test]
fn a_lost_order_takes_no_server_of_the_same_allocation_with_it() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), 1_000, Vec::new()).unwrap();
    for entry in [created(1, 550), accepted(1, "42"), created(1, 450)] {
        ledger.write(2_000, entry).unwrap();
    }
    assert_eq!(standing(&ledger), (2, 1000));
    let nothing_came = Entry::Lost {
        allocation: allocation(1),
    };
    ledger.write(3_000, nothing_came).unwrap();
    assert_eq!(standing(&ledger), (1, 550));
}

#[test]
fn counts_a_server_again_whose_order_was_taken_for_lost() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), 1_000, Vec::new()).unwrap();
    ledger.write(2_000, created(1, 450)).unwrap();
    let nothing_came = Entry::Lost {
        allocation: allocation(1),
    };
    ledger.write(3_000, nothing_came).unwrap();
    assert_eq!(standing(&ledger), (0, 0));
    ledger.write(4_000, accepted(1, "42")).unwrap();
    assert_eq!(standing(&ledger), (1, 450));
    ledger.write(5_000, accepted(1, "42")).unwrap();
    assert_eq!(standing(&ledger), (1, 450));
}

#[test]
fn drops_a_last_line_that_was_never_whole() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), NOON, Vec::new()).unwrap();
    ledger.write(NOON, created(1, 550)).unwrap();
    let whole = fs::read(folder.file()).unwrap();
    ledger.write(NOON, created(2, 550)).unwrap();
    let longer = fs::read(folder.file()).unwrap();
    fs::write(folder.file(), &longer[..longer.len() - 1]).unwrap();

    let mut ledger = Ledger::open(&folder.file(), None).unwrap();
    assert_eq!(standing(&ledger).0, 1);
    assert_eq!(
        fs::read(folder.file()).unwrap(),
        whole,
        "the torn line is still in the file"
    );
    ledger.write(NOON, created(3, 550)).unwrap();
    assert_eq!(standing(&Ledger::open(&folder.file(), None).unwrap()).0, 2);
}

#[test]
fn refuses_a_record_that_was_changed() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), NOON, Vec::new()).unwrap();
    for last in 1..=3 {
        ledger.write(NOON, created(last, 550)).unwrap();
    }
    let text = fs::read_to_string(folder.file()).unwrap();
    let lines: Vec<&str> = text.lines().collect();
    let said = |lines: &[&str]| lines.iter().map(|line| format!("{line}\n")).collect::<String>();
    let cheaper = text.replacen("\"monthlyCents\":550", "\"monthlyCents\":1", 1);
    let cases = [
        ("a line taken out", said(&[lines[0], lines[1], lines[3]])),
        (
            "two lines the other way round",
            said(&[lines[0], lines[2], lines[1], lines[3]]),
        ),
        ("a price changed", cheaper),
        ("its opening taken off", said(&lines[1..])),
        ("a line said twice", said(&[lines[0], lines[1], lines[1]])),
        ("a line of another kind", format!("{text}{{}}\n")),
        ("nothing in it", String::new()),
    ];
    for (name, changed) in cases {
        fs::write(folder.file(), &changed).unwrap();
        assert!(
            matches!(Ledger::open(&folder.file(), None), Err(Unreadable::Changed(_))),
            "{name}"
        );
    }
}

#[test]
fn is_opened_by_its_first_line_and_no_other() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), NOON, Vec::new()).unwrap();
    ledger.write(NOON, Entry::Opened).unwrap();
    assert!(matches!(
        Ledger::open(&folder.file(), None),
        Err(Unreadable::Changed(2))
    ));
}

/// What the lines missing from its end said is not known, so nothing is ordered on it.
#[test]
fn opens_no_record_that_lost_a_line_a_person_was_told_of() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), NOON, Vec::new()).unwrap();
    let shorter = fs::read(folder.file()).unwrap();
    ledger.write(NOON, lost()).unwrap();
    let (_, told) = untold(&look(&folder.file()).unwrap().1, None);
    ledger.write(NOON, lost()).unwrap();
    assert_eq!(Ledger::open(&folder.file(), Some(&told)).unwrap().book().lines(), 3);

    fs::write(folder.file(), &shorter).unwrap();
    assert!(matches!(
        Ledger::open(&folder.file(), Some(&told)),
        Err(Unreadable::WentBack)
    ));
    let mut grown = Ledger::open(&folder.file(), None).unwrap();
    grown.write(NOON + 1, lost()).unwrap();
    grown.write(NOON + 1, lost()).unwrap();
    assert!(matches!(
        Ledger::open(&folder.file(), Some(&told)),
        Err(Unreadable::WentBack)
    ));

    fs::remove_file(folder.file()).unwrap();
    Ledger::create(&folder.file(), NOON + 1, Vec::new()).unwrap();
    assert!(Ledger::open(&folder.file(), Some(&told)).is_ok());
}

#[test]
fn stops_for_good_once_a_line_could_not_be_written() {
    /// A disk with no room from the start.
    struct Full;
    impl Page for Full {
        fn keep(&mut self, _line: &[u8]) -> io::Result<()> {
            Err(io::Error::from(io::ErrorKind::StorageFull))
        }
    }
    /// A disk that fails one line and takes the next.
    struct Once(bool);
    impl Page for Once {
        fn keep(&mut self, _line: &[u8]) -> io::Result<()> {
            if std::mem::replace(&mut self.0, true) {
                return Ok(());
            }
            Err(io::Error::from(io::ErrorKind::Other))
        }
    }
    let folder = Folder::new();
    drop(Ledger::create(&folder.file(), NOON, Vec::new()).unwrap());
    let bytes = fs::read(folder.file()).unwrap();

    let mut full = Ledger::over(Box::new(Full), &bytes).unwrap();
    assert_eq!(full.write(NOON, created(1, 550)), Err(Unwritten));
    assert_eq!(standing(&full).0, 0);
    // the page takes a line again, and what stands in the file after the failure is not known
    let mut once = Ledger::over(Box::new(Once(false)), &bytes).unwrap();
    assert_eq!(once.write(NOON, created(1, 550)), Err(Unwritten));
    assert_eq!(once.write(NOON, created(1, 550)), Err(Unwritten));
}

#[test]
fn never_goes_back_in_time() {
    let folder = Folder::new();
    let mut ledger = Ledger::create(&folder.file(), NOON, Vec::new()).unwrap();
    ledger.write(NOON, created(1, 550)).unwrap();
    // a clock set back a week would otherwise make yesterday's orders tomorrow's, and empty the day's count
    ledger.write(NOON - 168 * HOUR, created(2, 550)).unwrap();
    assert_eq!(ledger.book().now(NOON - 168 * HOUR), NOON);
    assert_eq!(ledger.book().left_in_a_day(Kind::Create, NOON), 2);
}
