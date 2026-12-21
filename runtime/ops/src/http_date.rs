//! The moment an HTTP answer's `Date` names, in RFC 9110's preferred form (section 5.6.7, IMF-fixdate):
//! `Sun, 06 Nov 1994 08:49:37 GMT`. The door is the product's Worker behind Cloudflare, which writes that form (read on
//! its answer of 2026-12-21); a date in RFC 850's or asctime's form, or any byte out of place, names no moment here.

/// `Sun, 06 Nov 1994 08:49:37 GMT`.
const LENGTH: usize = 29;
/// 1970-01-01, day 0, was a Thursday.
const DAY_NAMES: [&str; 7] = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"];
const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const DAY_MS: u64 = 86_400_000;
/// Days from 0000-03-01 to 1970-01-01 in the proleptic Gregorian calendar.
const EPOCH_DAYS: u64 = 719_468;
/// Days in 400 Gregorian years.
const ERA_DAYS: u64 = 146_097;

/// Milliseconds since 1970 at the start of the second `text` names, or none when it is not an IMF-fixdate of 1970 or
/// later naming a day that exists, on the weekday it was.
pub(crate) fn parse(text: &str) -> Option<u64> {
    if text.len() != LENGTH || !text.is_ascii() {
        return None;
    }
    let at = |from: usize, to: usize| &text[from..to];
    let fixed = [
        (3, ", "),
        (7, " "),
        (11, " "),
        (16, " "),
        (19, ":"),
        (22, ":"),
        (25, " GMT"),
    ];
    if !fixed.iter().all(|&(from, word)| at(from, from + word.len()) == word) {
        return None;
    }
    let month = 1 + MONTHS.iter().position(|month| *month == at(8, 11))?;
    let (year, day) = (digits(at(12, 16))?, digits(at(5, 7))?);
    let (hour, minute, second) = (digits(at(17, 19))?, digits(at(20, 22))?, digits(at(23, 25))?);
    if year < 1970 || !(1..=days_in(year, month)).contains(&day) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    let days = days_since_epoch(year, month, day);
    if DAY_NAMES[usize::try_from(days % 7).ok()?] != at(0, 3) {
        return None;
    }
    Some(days * DAY_MS + ((hour * 60 + minute) * 60 + second) * 1_000)
}

/// A field of ASCII digits only: `str::parse` would also take a sign.
pub(crate) fn digits(text: &str) -> Option<u64> {
    if text.bytes().all(|byte| byte.is_ascii_digit()) {
        text.parse().ok()
    } else {
        None
    }
}

/// The days of a month, 1 to 12, in the Gregorian calendar.
pub(crate) fn days_in(year: u64, month: usize) -> u64 {
    match month {
        2 if year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400)) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/// Days from 1970-01-01 to the date, for a year of 1970 or later: Howard Hinnant's `days_from_civil`, its years
/// counted from March so that a leap day ends the year.
fn days_since_epoch(year: u64, month: usize, day: u64) -> u64 {
    let year = if month <= 2 { year - 1 } else { year };
    let (era, year_of_era) = (year / 400, year % 400);
    let from_march = (month as u64 + 9) % 12;
    let day_of_year = (153 * from_march + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * ERA_DAYS + day_of_era - EPOCH_DAYS
}

#[cfg(test)]
mod tests {
    use super::{parse, DAY_MS, DAY_NAMES, MONTHS};
    use crate::fake::SplitMix64;

    /// The date of `ms`, found by walking the calendar a year and a month at a time: slow, and nothing like the
    /// arithmetic it checks.
    fn walked(ms: u64) -> String {
        let days = ms / DAY_MS;
        let mut left = days;
        let mut year = 1970;
        loop {
            let length = if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) {
                366
            } else {
                365
            };
            if left < length {
                break;
            }
            left -= length;
            year += 1;
        }
        let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
        let lengths = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        let mut month = 0;
        while left >= lengths[month] {
            left -= lengths[month];
            month += 1;
        }
        let second = ms % DAY_MS / 1_000;
        format!(
            "{}, {:02} {} {year} {:02}:{:02}:{:02} GMT",
            DAY_NAMES[(days % 7) as usize],
            left + 1,
            MONTHS[month],
            second / 3_600,
            second / 60 % 60,
            second % 60
        )
    }

    #[test]
    fn reads_rfc_9110s_own_example_and_the_doors_answer() {
        assert_eq!(parse("Sun, 06 Nov 1994 08:49:37 GMT"), Some(784_111_777_000));
        // the dashboard's answer, measured 2026-12-21
        assert_eq!(parse("Mon, 21 Dec 2026 03:59:39 GMT"), Some(1_797_825_579_000));
        assert_eq!(parse("Thu, 01 Jan 1970 00:00:00 GMT"), Some(0));
        assert_eq!(parse("Fri, 31 Dec 9999 23:59:59 GMT"), Some(253_402_300_799_000));
    }

    #[test]
    fn reads_every_moment_as_the_calendar_names_it() {
        let mut rng = SplitMix64::new(0x0da7e);
        for _ in 0..2_000 {
            // 1970 to 9999, whole seconds
            let ms = rng.below(253_402_300_800) * 1_000;
            let text = walked(ms);
            assert_eq!(parse(&text), Some(ms), "{text}");
        }
    }

    #[test]
    fn reads_a_leap_day_only_in_a_leap_year() {
        assert_eq!(parse("Tue, 29 Feb 2028 00:00:00 GMT"), Some(1_835_395_200_000));
        assert_eq!(parse("Tue, 29 Feb 2000 00:00:00 GMT"), Some(951_782_400_000));
        assert_eq!(parse("Mon, 01 Mar 2100 00:00:00 GMT"), Some(4_107_542_400_000));
        // each on the weekday of the 1st of March it would run into, so that only the leap rule refuses it
        for text in ["Mon, 29 Feb 2027 00:00:00 GMT", "Mon, 29 Feb 2100 00:00:00 GMT"] {
            assert_eq!(parse(text), None, "{text}");
        }
    }

    #[test]
    fn reads_nothing_from_a_date_in_another_form_or_out_of_place() {
        for text in [
            // RFC 850 and asctime, which RFC 9110 asks recipients to read and the door does not send
            "Sunday, 06-Nov-94 08:49:37 GMT",
            "Sun Nov  6 08:49:37 1994",
            // the weekday of another day
            "Mon, 06 Nov 1994 08:49:37 GMT",
            "sun, 06 Nov 1994 08:49:37 GMT",
            "Sun, 06 nov 1994 08:49:37 GMT",
            "Sun, 06 Nov 1994 08:49:37 UTC",
            "Sun, 06 Nov 1994 08:49:37 GMT ",
            " Sun, 06 Nov 1994 08:49:37 GMT",
            "Sun,  6 Nov 1994 08:49:37 GMT",
            "Sun, 06 Nov 1994 8:49:37 GMT ",
            "Sun, +6 Nov 1994 08:49:37 GMT",
            // on the weekdays of the 1st of December and the 31st of October, so that only the day's range refuses them
            "Thu, 31 Nov 1994 08:49:37 GMT",
            "Mon, 00 Nov 1994 08:49:37 GMT",
            "Sun, 06 Nov 1994 24:00:00 GMT",
            "Sun, 06 Nov 1994 08:60:37 GMT",
            "Sun, 06 Nov 1994 08:49:61 GMT",
            "Wed, 31 Dec 1969 23:59:59 GMT",
            "Sun, 06 Nov 1994 08:49:37 GMT\u{0}",
            "Sun, 06 Nov 1994 08:49:3\u{e9}GMT",
            "",
        ] {
            assert_eq!(parse(text), None, "{text:?}");
        }
    }

    #[test]
    fn reads_a_leap_second_as_the_next_minutes_first() {
        assert_eq!(
            parse("Sat, 31 Dec 2016 23:59:60 GMT"),
            parse("Sun, 01 Jan 2017 00:00:00 GMT")
        );
    }
}
