//! The gateway's record in words, for the person who is told of every order, end and wipe by mail (ADR-249). The mail
//! leaves by a way no program of the product owns, so a server that was bought is known of even where the product was
//! broken into.

use crate::ledger::{Entry, Line};
use crate::limits::Terms;
use crate::wire::{Kind, Order};

const A_MINUTE_MS: u64 = 60_000;

/// How far a record was told: the record, by the moment it was opened, and the last line of it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Mark {
    opened_at: u64,
    line: u64,
}

impl Mark {
    /// `text` as `written` says it.
    pub fn parse(text: &str) -> Option<Self> {
        let (opened_at, line) = text.split_once('-')?;
        let mark = Mark {
            opened_at: opened_at.parse().ok()?,
            line: line.parse().ok()?,
        };
        (mark.written() == text).then_some(mark)
    }

    pub fn written(&self) -> String {
        format!("{}-{}", self.opened_at, self.line)
    }
}

/// The lines after `mark`, each a sentence, and the mark that stands after them. A record that was opened anew is told
/// from its beginning.
pub fn untold(lines: &[Line], mark: Option<Mark>) -> (Vec<String>, Mark) {
    let opened_at = lines.first().map_or(0, |line| line.at);
    let told = mark
        .filter(|mark| mark.opened_at == opened_at)
        .map_or(0, |mark| mark.line);
    let sentences = lines.iter().filter(|line| line.n > told).map(sentence).collect();
    let line = lines.last().map_or(0, |line| line.n).max(told);
    (sentences, Mark { opened_at, line })
}

fn sentence(line: &Line) -> String {
    format!("{}  {}", moment(line.at), said(&line.entry))
}

/// `2026-12-30 07:05 UTC`.
fn moment(at: u64) -> String {
    let day = std::time::UNIX_EPOCH
        .checked_add(std::time::Duration::from_millis(at))
        .and_then(uwu_listener::day)
        .unwrap_or_default();
    let minutes = at / A_MINUTE_MS % 1_440;
    format!("{day} {:02}:{:02} UTC", minutes / 60, minutes % 60)
}

fn said(entry: &Entry) -> String {
    match entry {
        Entry::Opened => "The record was opened.".to_owned(),
        Entry::Found {
            allocation,
            server,
            terms,
            as_asked,
        } => {
            let how = if *as_asked {
                "stood already"
            } else {
                "was NOT ordered here"
            };
            format!("Server {server} of {allocation} {how}: {}.", on(terms))
        }
        Entry::Sent { order, server, terms } => sent(order, server.as_deref(), terms.as_ref()),
        Entry::Accepted {
            order,
            server,
            as_asked,
        } => {
            let but = if *as_asked {
                ""
            } else {
                ", which is NOT what was asked for"
            };
            format!("{} was accepted: server {server}{but}.", named(order))
        }
        Entry::Refused { order, why } => format!("{} was refused: {why}.", named(order)),
        Entry::Unanswered { order, why } => format!("{} got no answer and may have happened: {why}.", named(order)),
        Entry::Ends { server, on } => format!("Server {server} ends on {}.", on.as_str()),
        Entry::Gone { allocation, server } => match server {
            Some(server) => format!("Server {server} of {allocation} is gone."),
            None => format!("Nothing came of the order for {allocation}."),
        },
    }
}

fn sent(order: &Order, server: Option<&str>, terms: Option<&Terms>) -> String {
    let what = match (terms, server) {
        (Some(terms), _) => on(terms),
        (None, Some(server)) => format!("server {server}"),
        (None, None) => "nothing it names".to_owned(),
    };
    format!("{} was sent: {what}.", named(order))
}

fn named(order: &Order) -> String {
    let kind = match order.kind {
        Kind::Create => "ORDER of a server",
        Kind::Cancel => "END of a server",
        Kind::Reinstall => "WIPE of a server",
    };
    let Order {
        allocation,
        generation,
        attempt,
        ..
    } = order;
    format!("{kind} for {allocation} (generation {generation}, attempt {attempt})")
}

fn on(terms: &Terms) -> String {
    let Terms {
        product,
        region,
        monthly_cents,
    } = terms;
    format!(
        "{product} in {region}, {}.{:02} a month",
        monthly_cents / 100,
        monthly_cents % 100
    )
}
