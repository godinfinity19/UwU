//! A day of the Gregorian calendar as the provider and Rust Ops write it, `2027-01-31`: how a provider says when a
//! server ends.

use std::time::SystemTime;

use serde::{Deserialize, Serialize};

const LENGTH: usize = 10;

/// Written year first, so the text's order is the calendar's.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Day(String);

impl Day {
    /// The day `text` names, and nothing beside it.
    pub fn parse(text: &str) -> Option<Self> {
        is_day(text).then(|| Day(text.to_owned()))
    }

    /// The day a moment of ISO 8601 begins with: alone, or before a time.
    pub fn beginning(text: &str) -> Option<Self> {
        let (day, rest) = text.split_at_checked(LENGTH)?;
        if rest.is_empty() || rest.starts_with('T') {
            Day::parse(day)
        } else {
            None
        }
    }

    /// The day `at` falls on in UTC.
    pub fn at(at: SystemTime) -> Option<Self> {
        uwu_listener::day(at).map(Day)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for Day {
    type Error = &'static str;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        Day::parse(&text).ok_or("a day is written 2027-01-31")
    }
}

impl From<Day> for String {
    fn from(day: Day) -> Self {
        day.0
    }
}

fn is_day(text: &str) -> bool {
    let mut parts = text.split('-');
    let mut number = |digits: usize| {
        let part = parts.next().filter(|part| part.len() == digits)?;
        let plain = part.bytes().all(|byte| byte.is_ascii_digit());
        plain.then(|| part.parse::<u32>().ok()).flatten()
    };
    let (Some(year), Some(month), Some(day)) = (number(4), number(2), number(2)) else {
        return false;
    };
    text.len() == LENGTH && (1..=days_in(year, month)).contains(&day)
}

/// None for a month the year does not have.
fn days_in(year: u32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400)) => 29,
        2 => 28,
        _ => 0,
    }
}
