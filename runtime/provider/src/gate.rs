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
    /// The answer in one word for the log, so the day's commands can be read at a glance.
    fn word(&self) -> &'static str {
        match self {
            Said::Answer(Answer::Accepted(_)) => "accepted",
            Said::Answer(Answer::Refused) => "refused",
            Said::Answer(Answer::TurnedDown(why)) => why.word(),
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
    pub journal: J,
    pub ledger: Ledger,
    pub provider: P,
    pub log: Arc<Log>,
    pub clock: Clock,
}

/// The one place where it is decided whether a server is ordered, ended or wiped.
pub struct Gate<J, P> {
    limits: Limits,
    provider: P,
    log: Arc<Log>,
    clock: Clock,
    journal: Mutex<J>,
    /// Held by a command from before it asks for its receipt until it is answered, so commands are taken one at a time
    /// and each counts the ones before it.
    ledger: Mutex<Ledger>,
}

impl<J: Journal, P: Provider> Gate<J, P> {
    /// Puts the gate together from the limits, the database, the record and the provider it is handed.
    pub fn new(parts: Parts<J, P>) -> Self {
        Gate {
            limits: parts.limits,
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

    /// Takes a command that changes something. It asks for the database's receipt, which is given once, and then
    /// hands the command to the steps of its kind: order, end or wipe.
    fn send(&self, order: &Order) -> Answer {
        let Ok(ledger) = self.ledger.lock() else {
            return Answer::TurnedDown(Refusal::Unrecorded);
        };
        if ledger.is_stopped() {
            return Answer::TurnedDown(Refusal::Unrecorded);
        }
        // whatever the database says: one that was restored gives a receipt twice
        if ledger.book().sent(order).is_some() {
            return Answer::Unknown;
        }
        let (receipt, provider, on) = match self.asked(|journal| journal.dispatch(order)) {
            Ok(Dispatch::Leave { receipt, provider, on }) => (receipt, provider, on),
            Ok(Dispatch::Repeat) => return Answer::Unknown,
            Ok(Dispatch::No(why)) => return Answer::TurnedDown(why),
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

    /// Today in UTC, by the gateway's own clock.
    fn today(&self) -> Option<Day> {
        Day::at(UNIX_EPOCH + Duration::from_millis((self.clock)()))
    }

    /// A call the database did not answer may have done its work.
    fn unread(&self, allocation: &Allocation, fault: &Fault) -> Answer {
        self.trouble("journal", allocation, &format!("{fault:?}"));
        Answer::Unknown
    }

    /// Writes down what went wrong for one server, for the person who looks into it. Anything shaped like a key is
    /// hidden first.
    fn trouble(&self, at: &str, allocation: &Allocation, words: &str) {
        let shown: String = hidden(words).chars().take(WORDS_MAX).collect();
        let allocation = allocation.as_str();
        self.log.write(&Line::Trouble {
            at,
            allocation,
            why: &shown,
        });
    }

    /// One line for each command: what was asked, for which server, what it was answered and how long that took.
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
    /// Nothing was sent and nothing will be, which is said only once the receipt is handed back.
    fn turned_down(&self, why: Refusal) -> Answer {
        let handed_back = self.gate.asked(|journal| journal.hand_back(self.receipt));
        self.kept(handed_back, Answer::TurnedDown(why))
    }

    /// It did nothing, and its attempt is spent.
    fn refused(&self) -> Answer {
        self.settled(&Settled::Refused, Answer::Refused)
    }

    /// The line that says a command leaves could not be kept, so it did not leave. The line may be on the disk all the
    /// same, where the next start reads it as a command that left: this attempt is spent, and its number is used no more.
    fn unkept(&self) -> Answer {
        self.refused()
    }

    /// Closes the receipt, then answers `answer`.
    fn settled(&self, settled: &Settled, answer: Answer) -> Answer {
        let closed = self.gate.asked(|journal| journal.settle(self.receipt, settled));
        self.kept(closed, answer)
    }

    /// `answer` once the database kept it: until then nobody knows.
    fn kept(&self, by_the_database: Result<bool, Fault>, answer: Answer) -> Answer {
        match by_the_database {
            Ok(true) => answer,
            Ok(false) => {
                let words = "the receipt was closed with another answer";
                self.gate.trouble("journal", &self.order.allocation, words);
                Answer::Unknown
            }
            Err(fault) => self.gate.unread(&self.order.allocation, &fault),
        }
    }

    /// It happened. The database is told the server's id, and the day it ends where there is one.
    fn accepted(&self, server: &str, ends_on: Option<Day>) -> Answer {
        let settled = Settled::Accepted {
            server: server.to_owned(),
            ends_on,
        };
        self.settled(&settled, Answer::Accepted(server.to_owned()))
    }

    /// What the provider said no to, or left without an answer, after the record said it left.
    fn failed(&mut self, trouble: &Trouble) -> Answer {
        self.gate.trouble("provider", &self.order.allocation, &trouble.words());
        let order = self.order.clone();
        let why: String = trouble.words().chars().take(WORDS_MAX).collect();
        match trouble {
            Trouble::Refused(_) => match self.write(Entry::Refused { order, why }) {
                Ok(()) => self.refused(),
                Err(_) => Answer::Unknown,
            },
            Trouble::Lost(_) => {
                // the order counts whether or not this line is kept
                let _ = self.write(Entry::Unanswered { order, why });
                Answer::Unknown
            }
        }
    }

    /// The provider could not be asked, or signed in to, before the command: nothing was sent.
    fn unreachable(&self, trouble: &Trouble) -> Refusal {
        self.gate.trouble("provider", &self.order.allocation, &trouble.words());
        Refusal::ProviderUnreachable
    }

    /// Keeps one line in the gateway's own record. A line that cannot be kept stops the gateway, so the log says so.
    fn write(&mut self, entry: Entry) -> Result<(), Refusal> {
        self.ledger.write((self.gate.clock)(), entry).map_err(|_| {
            self.gate
                .trouble("record", &self.order.allocation, "a line could not be kept");
            Refusal::Unrecorded
        })
    }

    /// Whether another command of this kind may leave today.
    fn has_room_today(&self, most: u32) -> bool {
        let sent = self.ledger.book().left_in_a_day(self.order.kind, (self.gate.clock)());
        u32::try_from(sent).is_ok_and(|sent| sent < most)
    }
}
