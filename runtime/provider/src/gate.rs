//! The steps each command is taken through before anything is asked of the provider that costs or destroys (ADR-249).
//!
//! The database is asked first, for the command's receipt, which it gives once. What it answers is then checked again
//! against three things no database holds: the limits file, which Root alone writes; the gateway's own record; and the
//! provider itself, which says whose a server is. Nothing leaves before the record says it does.
//!
//! What cannot be known is said to be unknown, and never made up: Rust Ops asks again, and a person settles it in the
//! end. A refusal says that nothing happened, for certain.

mod cancel;
mod count;
mod create;
mod lookup;
mod outcome;
mod reinstall;

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, UNIX_EPOCH};

use crate::first_boot::Reader;
use crate::journal::{Dispatch, Fault, Journal, On, Settled};
use crate::ledger::{Entry, Ledger};
use crate::limits::Limits;
use crate::log::{hidden, Line, Log};
use crate::servers::{Provider, Trouble};
use crate::wire::{Allocation, Answer, Command, Kind, Order, Refusal, Seen};
use crate::Day;

pub use reinstall::request_name;

/// The most of a provider's words that a line of the log takes.
const WORDS_MAX: usize = 300;

/// What a command was answered.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Said {
    Answer(Answer),
    Seen(Seen),
    /// What was asked could not be read, which is no answer to it: "nothing there" would have one more server ordered.
    Unread,
}

impl Said {
    fn word(&self) -> &'static str {
        match self {
            Said::Answer(Answer::Accepted(_)) => "accepted",
            Said::Answer(Answer::Refused(why)) => why.word(),
            Said::Answer(Answer::Unknown) => "unknown",
            Said::Seen(Seen::Nothing) => "none",
            Said::Seen(Seen::Gone) => "gone",
            Said::Seen(Seen::Several) => "several",
            Said::Seen(Seen::Server { .. }) => "server",
            Said::Unread => "unread",
        }
    }
}

/// Milliseconds since 1970.
pub type Clock = Box<dyn Fn() -> u64 + Send + Sync>;

/// What the gate is built of.
pub struct Parts<J, P> {
    pub limits: Limits,
    pub reader: Option<Reader>,
    pub journal: J,
    pub ledger: Ledger,
    pub provider: P,
    pub log: Arc<Log>,
    pub clock: Clock,
}

pub struct Gate<J, P> {
    limits: Limits,
    reader: Option<Reader>,
    provider: P,
    log: Arc<Log>,
    clock: Clock,
    journal: Mutex<J>,
    /// Held by a command from before it asks for its receipt until it is answered, so commands are taken one at a time
    /// and each counts the ones before it.
    ledger: Mutex<Ledger>,
}

impl<J: Journal, P: Provider> Gate<J, P> {
    pub fn new(parts: Parts<J, P>) -> Self {
        Gate {
            limits: parts.limits,
            reader: parts.reader,
            provider: parts.provider,
            log: parts.log,
            clock: parts.clock,
            journal: Mutex::new(parts.journal),
            ledger: Mutex::new(parts.ledger),
        }
    }

    /// Does what `command` asks, as far as it may, and says what became of it.
    pub fn take(&self, command: &Command) -> Said {
        let began = Instant::now();
        let said = match command {
            Command::Lookup(allocation) => self.lookup(allocation),
            Command::Send(order) => Said::Answer(self.send(order)),
            Command::Outcome(order) => Said::Answer(self.outcome(order)),
        };
        self.tell(command, &said, began.elapsed());
        said
    }

    /// Whether the record could not be written, after which no command is sent until the program is started again.
    pub fn is_stopped(&self) -> bool {
        self.ledger.lock().map_or(true, |ledger| ledger.is_stopped())
    }

    fn send(&self, order: &Order) -> Answer {
        let Ok(ledger) = self.ledger.lock() else {
            return Answer::Refused(Refusal::Unrecorded);
        };
        if ledger.is_stopped() {
            return Answer::Refused(Refusal::Unrecorded);
        }
        // whatever the database says: one that was restored gives a receipt twice
        if ledger.book().sent(order).is_some() {
            return Answer::Unknown;
        }
        let (receipt, provider, on) = match self.asked(|journal| journal.dispatch(order)) {
            Ok(Dispatch::Leave { receipt, provider, on }) => (receipt, provider, on),
            Ok(Dispatch::Repeat) => return Answer::Unknown,
            Ok(Dispatch::No(why)) => return Answer::Refused(why),
            Err(fault) => return self.unread(&order.allocation, &fault),
        };
        let mut turn = Turn {
            gate: self,
            ledger,
            order,
            receipt,
        };
        if provider != self.limits.provider {
            return turn.turned_down(Refusal::Terms);
        }
        match (order.kind, on) {
            (Kind::Create, On::Terms(terms)) => turn.create(&terms),
            (Kind::Cancel, On::Server(server)) => turn.cancel(&server),
            (Kind::Reinstall, On::Server(server)) => turn.reinstall(&server),
            _ => turn.turned_down(Refusal::Unwanted),
        }
    }

    /// Makes one call of the database, and has let go of it before the answer is looked at: a command that goes by one
    /// answer makes the next call. Nothing is left half done by a call that failed, so a lock left by one is taken.
    fn asked<R>(&self, call: impl FnOnce(&mut J) -> R) -> R {
        call(&mut self.journal.lock().unwrap_or_else(PoisonError::into_inner))
    }

    fn today(&self) -> Option<Day> {
        Day::at(UNIX_EPOCH + Duration::from_millis((self.clock)()))
    }

    /// A call the database did not answer may have done its work.
    fn unread(&self, allocation: &Allocation, fault: &Fault) -> Answer {
        self.trouble("journal", allocation, &format!("{fault:?}"));
        Answer::Unknown
    }

    fn trouble(&self, at: &str, allocation: &Allocation, words: &str) {
        let shown: String = hidden(words).chars().take(WORDS_MAX).collect();
        let allocation = allocation.as_str();
        self.log.write(&Line::Trouble {
            at,
            allocation,
            why: &shown,
        });
    }

    fn tell(&self, command: &Command, said: &Said, took: Duration) {
        let (word, allocation, order) = match command {
            Command::Lookup(allocation) => ("lookup", allocation, None),
            Command::Send(order) => (order.kind.word(), &order.allocation, Some(order)),
            Command::Outcome(order) => ("outcome", &order.allocation, Some(order)),
        };
        self.log.write(&Line::Command {
            command: word,
            allocation: allocation.as_str(),
            generation: order.map(|order| order.generation),
            attempt: order.map(|order| order.attempt),
            answer: said.word(),
            ms: u64::try_from(took.as_millis()).unwrap_or(u64::MAX),
        });
    }
}

/// A command whose turn it is: it holds the record until it is answered.
struct Turn<'a, J, P> {
    gate: &'a Gate<J, P>,
    ledger: MutexGuard<'a, Ledger>,
    order: &'a Order,
    receipt: i64,
}

impl<J: Journal, P: Provider> Turn<'_, J, P> {
    /// Nothing was sent and nothing will be, which is said only once the receipt says so too.
    fn turned_down(&self, why: Refusal) -> Answer {
        self.settled(&Settled::Refused, Answer::Refused(why))
    }

    /// Closes the receipt, then answers `answer`: one the database could not keep is unknown.
    fn settled(&self, settled: &Settled, answer: Answer) -> Answer {
        match self.gate.asked(|journal| journal.settle(self.receipt, settled)) {
            Ok(true) => answer,
            Ok(false) => {
                let words = "the receipt was closed with another answer";
                self.gate.trouble("journal", &self.order.allocation, words);
                Answer::Unknown
            }
            Err(fault) => self.gate.unread(&self.order.allocation, &fault),
        }
    }

    fn accepted(&self, server: &str, ends_on: Option<Day>) -> Answer {
        let settled = Settled::Accepted {
            server: server.to_owned(),
            ends_on,
        };
        self.settled(&settled, Answer::Accepted(server.to_owned()))
    }

    /// What the provider said no to, or left without an answer, after the record said it left.
    fn failed(&mut self, trouble: &Trouble) -> Answer {
        self.gate.trouble("provider", &self.order.allocation, trouble.words());
        let order = self.order.clone();
        let why: String = hidden(trouble.words()).chars().take(WORDS_MAX).collect();
        match trouble {
            Trouble::Refused(_) => match self.write(Entry::Refused { order, why }) {
                Ok(()) => self.turned_down(Refusal::ProviderRefused),
                Err(_) => Answer::Unknown,
            },
            Trouble::Lost(_) => {
                // the order counts whether or not this line is kept
                let _ = self.write(Entry::Unanswered { order, why });
                Answer::Unknown
            }
        }
    }

    /// The provider could not be asked first, so nothing was sent.
    fn unreachable(&self, trouble: &Trouble) -> Refusal {
        self.gate.trouble("provider", &self.order.allocation, trouble.words());
        Refusal::ProviderUnreachable
    }

    fn write(&mut self, entry: Entry) -> Result<(), Refusal> {
        self.ledger.write((self.gate.clock)(), entry).map_err(|_| {
            self.gate
                .trouble("record", &self.order.allocation, "a line could not be kept");
            Refusal::Unrecorded
        })
    }

    /// Whether another command of this kind may leave today.
    fn has_room_today(&self, most: u32) -> bool {
        let sent = self.ledger.book().sent_in_a_day(self.order.kind, (self.gate.clock)());
        u32::try_from(sent).is_ok_and(|sent| sent < most)
    }
}
