//! The `Date` of an answer, in RFC 9110's preferred form (section 5.6.7): `Sun, 06 Nov 1994 08:49:37 GMT`. A server
//! with a clock says its time (section 6.6.1), which is how a caller whose signed requests are held to a moment learns
//! that the two clocks differ.

use std::time::{SystemTime, UNIX_EPOCH};

/// 1970-01-01, day 0, was a Thursday.
const DAY_NAMES: [&str; 7] = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"];
const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const DAY: u64 = 86_400;
/// Days from 0000-03-01 to 1970-01-01 in the proleptic Gregorian calendar.
const EPOCH_DAYS: u64 = 719_468;
/// Days in 400 Gregorian years.
const ERA_DAYS: u64 = 146_097;

/// `at` as an IMF-fixdate; none when the clock stands before 1970.
pub fn fixdate(at: SystemTime) -> Option<String> {
    let seconds = at.duration_since(UNIX_EPOCH).ok()?.as_secs();
    let (days, second) = (seconds / DAY, seconds % DAY);
    let (year, month, day) = civil(days);
    let name = DAY_NAMES.get(usize::try_from(days % 7).ok()?)?;
    let month = MONTHS.get(month)?;
    let (hour, minute, second) = (second / 3_600, second / 60 % 60, second % 60);
    Some(format!(
        "{name}, {day:02} {month} {year:04} {hour:02}:{minute:02}:{second:02} GMT"
    ))
}

/// The day `at` falls on in UTC, as ISO 8601 writes it: `1994-11-06`. None when the clock stands before 1970.
pub fn day(at: SystemTime) -> Option<String> {
    let (year, month, day) = civil(at.duration_since(UNIX_EPOCH).ok()?.as_secs() / DAY);
    Some(format!("{year:04}-{:02}-{day:02}", month + 1))
}

/// The year, the month counted from 0 and the day of a day counted from 1970-01-01: Howard Hinnant's
/// `civil_from_days`, its years counted from March so that a leap day ends the year.
fn civil(days: u64) -> (u64, usize, u64) {
    let shifted = days + EPOCH_DAYS;
    let (era, of_era) = (shifted / ERA_DAYS, shifted % ERA_DAYS);
    let year_of_era = (of_era - of_era / 1_460 + of_era / 36_524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let from_march = (5 * of_year + 2) / 153;
    let day = of_year - (153 * from_march + 2) / 5 + 1;
    let (month, turned) = if from_march < 10 {
        (from_march + 2, 0)
    } else {
        (from_march - 10, 1)
    };
    // twelve months: the conversion holds, and a month past them would name none
    (
        era * 400 + year_of_era + turned,
        usize::try_from(month).unwrap_or(usize::MAX),
        day,
    )
}

#[cfg(test)]
mod tests {
    use super::fixdate;
    use std::time::{Duration, UNIX_EPOCH};

    /// Moments and their dates from outside this code: RFC 9110's own example, and `date -u -d @<seconds>`.
    #[test]
    fn writes_the_moments_other_clocks_wrote() {
        for (seconds, text) in [
            (0, "Thu, 01 Jan 1970 00:00:00 GMT"),
            (784_111_777, "Sun, 06 Nov 1994 08:49:37 GMT"),
            (951_782_400, "Tue, 29 Feb 2000 00:00:00 GMT"),
            (951_868_799, "Tue, 29 Feb 2000 23:59:59 GMT"),
            (1_798_761_599, "Thu, 31 Dec 2026 23:59:59 GMT"),
            (1_798_761_600, "Fri, 01 Jan 2027 00:00:00 GMT"),
            (4_107_542_400, "Mon, 01 Mar 2100 00:00:00 GMT"),
        ] {
            assert_eq!(
                fixdate(UNIX_EPOCH + Duration::from_secs(seconds)).as_deref(),
                Some(text)
            );
        }
        assert_eq!(fixdate(UNIX_EPOCH - Duration::from_secs(1)), None);
    }
}
