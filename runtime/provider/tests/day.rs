//! A day of the calendar, which is how a provider says when a server ends.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::{Duration, UNIX_EPOCH};

use uwu_provider::Day;

#[test]
fn takes_only_a_day_the_calendar_has() {
    for day in ["2026-12-31", "2028-02-29", "2000-02-29"] {
        assert_eq!(Day::parse(day).unwrap().as_str(), day);
    }
    let refused = [
        "2026-02-29",
        "2100-02-29",
        "2026-13-01",
        "2026-00-10",
        "2026-04-31",
        "2026-04-00",
        "2026-4-1",
        "26-04-01",
        "2026-12-31T00:00:00Z",
        "+026-12-31",
        "2026/12/31",
        "",
    ];
    for text in refused {
        assert_eq!(Day::parse(text), None, "{text}");
    }
}

#[test]
fn reads_the_day_a_moment_begins_with() {
    assert_eq!(Day::beginning("2027-01-30T00:00:00.000Z"), Day::parse("2027-01-30"));
    assert_eq!(Day::beginning("2027-01-30"), Day::parse("2027-01-30"));
    for text in [
        "2027-01-30 00:00:00",
        "2027-02-30T00:00:00Z",
        "30.01.2027",
        "2027-01-3",
        "2027-01-30Z",
        "é027-01-30",
    ] {
        assert_eq!(Day::beginning(text), None, "{text}");
    }
}

#[test]
fn orders_days_as_the_calendar_does() {
    let day = |text| Day::parse(text).unwrap();
    assert!(day("2026-12-31") < day("2027-01-01") && day("2027-01-09") < day("2027-01-10"));
    assert_eq!(
        Day::at(UNIX_EPOCH + Duration::from_secs(1_798_761_599)),
        Some(day("2026-12-31"))
    );
    assert_eq!(
        Day::at(UNIX_EPOCH + Duration::from_secs(1_798_761_600)),
        Some(day("2027-01-01"))
    );
}
