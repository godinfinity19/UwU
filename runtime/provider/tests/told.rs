//! The record in the words a person is told it in.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use uwu_provider::ledger::{look, Entry, Ledger, Line, Mark};
use uwu_provider::limits::Terms;
use uwu_provider::told::untold;
use uwu_provider::wire::{Allocation, Kind, Order};
use uwu_provider::Day;

/// The one allocation these records speak of.
const OF: &str = "6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13";
/// 2025-12-21 06:53:20 UTC.
const NOW: u64 = 1_766_300_000_000;

/// It, as the record holds it.
fn allocation() -> Allocation {
    Allocation::parse(OF).unwrap()
}

/// Six euro and five cents a month, so that the cents show in the sentence.
fn terms() -> Terms {
    Terms {
        product: "V153".to_owned(),
        region: "EU".to_owned(),
        monthly_cents: 605,
    }
}

/// A second try, which is the one the sentences speak of.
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
        lost(),
    ];
    let expected = [
        format!("Server 42 of {OF} stood already: V153 in EU, 6.05 euro a month by our limits."),
        format!("Server 42 of {OF} was NOT ordered here: V153 in EU, 6.05 euro a month by our limits."),
        format!("ORDER of a server for {OF} (generation 1, attempt 2) was sent: V153 in EU, 6.05 euro a month by our limits."),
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

/// A line that says a lost order came to nothing.
fn lost() -> Entry {
    Entry::Lost {
        allocation: allocation(),
    }
}

/// That line as a person reads it.
const NOTHING_CAME: &str = "2025-12-21 06:54 UTC  Nothing came of the order for 6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13.";

#[test]
fn tells_each_line_once_and_a_new_record_from_its_beginning() {
    let record = lines("once", NOW, vec![lost(), lost()]);
    let (told, first) = untold(&record[..2], None);
    assert_eq!(told.len(), 2);
    let (told, second) = untold(&record, Some(&first));
    assert_eq!(told, [NOTHING_CAME]);
    let (told, third) = untold(&record, Some(&second));
    assert_eq!((told.len(), &third), (0, &second));

    let anew = lines("anew", NOW + 1, vec![lost(), lost(), lost()]);
    assert_eq!(untold(&anew, Some(&third)).0, untold(&anew, None).0);
}

/// Lines missing from its end, other lines in their place, and a record of an earlier day in its place.
#[test]
fn says_that_a_record_went_back_and_tells_all_it_holds_now() {
    let whole = lines("whole", NOW, vec![lost(), lost(), lost()]);
    let another = Entry::Ends {
        server: "42".to_owned(),
        on: Day::parse("2026-01-20").unwrap(),
    };
    let other = lines("other", NOW, vec![lost(), another, lost(), lost()]);
    let earlier = lines("earlier", NOW - 1, vec![lost(), lost(), lost(), lost()]);
    let (_, mark) = untold(&whole, None);
    for (what, record) in [("shorter", &whole[..2]), ("other lines", &other), ("earlier", &earlier)] {
        let (told, after) = untold(record, Some(&mark));
        let (all, _) = untold(record, None);
        assert_eq!(
            told[0],
            "THE RECORD WENT BACK: line 4 was told and is not in it. The gateway starts on it no more. All it holds now:",
            "{what}"
        );
        assert_eq!(told[1..], all, "{what}");
        // told once, and never taken for whole again, however far it grows
        assert_eq!(untold(record, Some(&after)), (Vec::new(), after.clone()), "{what}");
        assert!(!after.is_kept_by(record), "{what}");
    }

    let (_, after) = untold(&whole[..2], Some(&mark));
    let (told, later) = untold(&whole, Some(&after));
    assert_eq!(told, [NOTHING_CAME, NOTHING_CAME]);
    assert!(!later.is_kept_by(&whole));
}

#[test]
fn is_kept_by_the_record_it_was_written_of_and_by_one_opened_later() {
    let record = lines("kept", NOW, vec![lost(), lost()]);
    let (_, mark) = untold(&record[..2], None);
    assert!(mark.is_kept_by(&record));
    assert!(!mark.is_kept_by(&record[..1]));
    assert!(mark.is_kept_by(&lines("later", NOW + 1, Vec::new())));
    assert!(!mark.is_kept_by(&lines("sooner", NOW - 1, vec![lost(), lost()])));
}

#[test]
fn reads_only_a_mark_it_wrote() {
    let digest = "0f".repeat(32);
    for text in [format!("{NOW}-3-{digest}"), format!("{NOW}-3-{digest}-back")] {
        assert_eq!(Mark::parse(&text).unwrap().written(), text);
    }
    for text in [
        String::new(),
        format!("{NOW}-3"),
        format!("3-{digest}"),
        format!("{NOW}--{digest}"),
        format!("{NOW}-03-{digest}"),
        format!("{NOW}-3-{}", "0F".repeat(32)),
        format!("{NOW}-3-{}", "0f".repeat(31)),
        format!("{NOW}-3-{digest}-"),
        format!("{NOW}-3-{digest}-on"),
        format!("{NOW}-3-{digest}-back-back"),
        format!(" {NOW}-3-{digest}"),
        format!("{NOW}-3-{digest}\n"),
    ] {
        assert_eq!(Mark::parse(&text), None, "{text:?}");
    }
}
