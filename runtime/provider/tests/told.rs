//! The record in the words a person is told it in.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use uwu_provider::ledger::{look, Entry, Ledger, Line};
use uwu_provider::limits::Terms;
use uwu_provider::told::{untold, Mark};
use uwu_provider::wire::{Allocation, Kind, Order};
use uwu_provider::Day;

const OF: &str = "6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13";
/// 2025-12-21 06:53:20 UTC.
const NOW: u64 = 1_766_300_000_000;

fn allocation() -> Allocation {
    Allocation::parse(OF).unwrap()
}

fn terms() -> Terms {
    Terms {
        product: "V153".to_owned(),
        region: "EU".to_owned(),
        monthly_cents: 605,
    }
}

fn order(kind: Kind) -> Order {
    Order {
        kind,
        allocation: allocation(),
        generation: 1,
        attempt: 2,
    }
}

/// The lines of a record opened at `opened_at` that then kept `entries`.
fn lines(name: &str, opened_at: u64, entries: Vec<Entry>) -> Vec<Line> {
    let path = std::env::temp_dir().join(format!("uwu-told-{}-{name}", std::process::id()));
    let mut ledger = Ledger::create(&path, opened_at, Vec::new()).unwrap();
    for entry in entries {
        ledger.write(opened_at + 60_000, entry).unwrap();
    }
    let (_, lines) = look(&path).unwrap();
    std::fs::remove_file(&path).unwrap();
    lines
}

#[test]
fn says_every_line_in_a_sentence() {
    let server = || "42".to_owned();
    let (order_of, end_of, wipe_of) = (order(Kind::Create), order(Kind::Cancel), order(Kind::Reinstall));
    let found = |as_asked| Entry::Found {
        allocation: allocation(),
        server: server(),
        terms: terms(),
        as_asked,
    };
    let sent = |order: &Order, server, terms| Entry::Sent {
        order: order.clone(),
        server,
        terms,
    };
    let accepted = |as_asked| Entry::Accepted {
        order: order_of.clone(),
        server: server(),
        as_asked,
    };
    let gone = |server| Entry::Gone {
        allocation: allocation(),
        server,
    };
    let why = || "403 Forbidden".to_owned();
    let entries = vec![
        found(true),
        found(false),
        sent(&order_of, None, Some(terms())),
        accepted(true),
        accepted(false),
        sent(&end_of, Some(server()), None),
        Entry::Ends {
            server: server(),
            on: Day::parse("2026-01-20").unwrap(),
        },
        sent(&wipe_of, Some(server()), None),
        Entry::Refused {
            order: end_of.clone(),
            why: why(),
        },
        Entry::Unanswered {
            order: wipe_of.clone(),
            why: why(),
        },
        gone(Some(server())),
        gone(None),
    ];
    let expected = [
        format!("Server 42 of {OF} stood already: V153 in EU, 6.05 a month."),
        format!("Server 42 of {OF} was NOT ordered here: V153 in EU, 6.05 a month."),
        format!("ORDER of a server for {OF} (generation 1, attempt 2) was sent: V153 in EU, 6.05 a month."),
        format!("ORDER of a server for {OF} (generation 1, attempt 2) was accepted: server 42."),
        format!(
            "ORDER of a server for {OF} (generation 1, attempt 2) was accepted: server 42, which is NOT what was asked \
             for."
        ),
        format!("END of a server for {OF} (generation 1, attempt 2) was sent: server 42."),
        "Server 42 ends on 2026-01-20.".to_owned(),
        format!("WIPE of a server for {OF} (generation 1, attempt 2) was sent: server 42."),
        format!("END of a server for {OF} (generation 1, attempt 2) was refused: 403 Forbidden."),
        format!(
            "WIPE of a server for {OF} (generation 1, attempt 2) got no answer and may have happened: 403 Forbidden."
        ),
        format!("Server 42 of {OF} is gone."),
        format!("Nothing came of the order for {OF}."),
    ];
    let (told, _) = untold(&lines("sentences", NOW, entries), None);
    assert_eq!(told[0], "2025-12-21 06:53 UTC  The record was opened.");
    let rest: Vec<String> = expected
        .iter()
        .map(|sentence| format!("2025-12-21 06:54 UTC  {sentence}"))
        .collect();
    assert_eq!(told[1..], rest);
}

#[test]
fn tells_each_line_once_and_a_new_record_from_its_beginning() {
    let ends = || Entry::Gone {
        allocation: allocation(),
        server: None,
    };
    let record = lines("once", NOW, vec![ends(), ends()]);
    let (told, first) = untold(&record[..2], None);
    assert_eq!((told.len(), first.written()), (2, format!("{NOW}-2")));
    let (told, second) = untold(&record, Some(first));
    assert_eq!((told.len(), second.written()), (1, format!("{NOW}-3")));
    let (told, third) = untold(&record, Some(second));
    assert_eq!((told.len(), third), (0, second));

    let anew = lines("anew", NOW + 1, vec![ends(), ends(), ends()]);
    let (told, mark) = untold(&anew, Some(third));
    assert_eq!((told.len(), mark.written()), (4, format!("{}-4", NOW + 1)));
}

#[test]
fn reads_only_a_mark_it_wrote() {
    assert_eq!(Mark::parse("1766300000000-3").unwrap().written(), "1766300000000-3");
    for text in [
        "",
        "3",
        "-3",
        "1766300000000-",
        "1766300000000-03",
        "1766300000000--3",
        " 1-1",
        "1-1\n",
    ] {
        assert_eq!(Mark::parse(text), None, "{text:?}");
    }
}
