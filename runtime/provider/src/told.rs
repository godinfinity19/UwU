//! The gateway's record in words, for the person who is told of every order, end and wipe by mail (ADR-249). The mail
//! leaves by a way no program of the product owns, so a server that was bought is known of even where the product was
//! broken into.

use crate::ledger::{Entry, Line, Mark};
use crate::limits::Terms;
use crate::wire::{Kind, Order};

/// A minute, in the unit the lines carry.
const A_MINUTE_MS: u64 = 60_000;

/// The lines after `mark`, each a sentence, and the mark that stands after them. A record that was opened anew is told
/// from its beginning, and so is one that does not hold a line that was told, after a sentence that says so.
pub fn untold(lines: &[Line], mark: Option<&Mark>) -> (Vec<String>, Mark) {
    let all = || lines.iter().map(sentence);
    match mark.filter(|mark| !mark.is_of_one_before(lines)) {
        None => (all().collect(), Mark::after(lines, false)),
        Some(mark) if mark.holds(lines) => {
            let told = lines.iter().filter(|line| line.n > mark.line()).map(sentence);
            (told.collect(), Mark::after(lines, mark.went_back()))
        }
        Some(mark) => {
            let told = std::iter::once(went_back(mark)).chain(all());
            (told.collect(), Mark::after(lines, true))
        }
    }
}

/// The warning a mail begins with when a line that was told before is no longer in the record.
fn went_back(mark: &Mark) -> String {
    format!(
        "THE RECORD WENT BACK: line {} was told and is not in it. The gateway starts on it no more. All it holds now:",
        mark.line()
    )
}

/// One line of the record as a person reads it: when, and what.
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

/// What happened, in words. What a person must not read past is in capitals.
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
        Entry::Lost { allocation } => format!("Nothing came of the order for {allocation}."),
    }
}

/// What was sent off: the terms for an order, the server for an end or a wipe.
fn sent(order: &Order, server: Option<&str>, terms: Option<&Terms>) -> String {
    let what = match (terms, server) {
        (Some(terms), _) => on(terms),
        (None, Some(server)) => format!("server {server}"),
        (None, None) => "nothing it names".to_owned(),
    };
    format!("{} was sent: {what}.", named(order))
}

/// Which command it was, with the numbers by which it is found in the database.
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

/// What a server is and what a month of it costs. The price is the one written in our limits: the provider says none when
/// it takes an order, so the mail says whose number it is.
fn on(terms: &Terms) -> String {
    let Terms {
        product,
        region,
        monthly_cents,
    } = terms;
    format!(
        "{product} in {region}, {}.{:02} euro a month by our limits",
        monthly_cents / 100,
        monthly_cents % 100
    )
}
