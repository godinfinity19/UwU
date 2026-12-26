//! The program's log: one JSON line for each thing it learns, `at` this host's clock. No line holds the token, the key
//! or an address: what the disk and the service manager answer is written as it came, and neither was ever told one.

use std::io::{self, Write};

use serde::Serialize;

use crate::ask::Ended;
use crate::product::Unheard;
use crate::release::{Component, Generation, Sequence, ServerId};
use crate::updates::Settled;

/// One JSON object a line, written whole and flushed.
pub struct Log<W> {
    out: W,
}

#[derive(Serialize)]
#[serde(tag = "event", rename_all = "snake_case")]
enum Line<'a> {
    Started {
        at: u64,
        version: &'static str,
        server: &'a str,
    },
    /// Something handed to the program that it will not run with, and what it should hold, never its value.
    Refused {
        at: u64,
        what: &'static str,
        why: &'static str,
    },
    /// The host's disk did not do what was asked of it, and what it answered.
    Unavailable { at: u64, what: &'static str, why: String },
    /// Docker did not bring the images of this component, whose own lines say why.
    NoImages { at: u64, component: &'static str },
    /// Docker started this component on none of the images it was told of, whose own lines say why: it runs by those of
    /// before.
    NotStarted { at: u64, component: &'static str },
    /// The product says the host is in, under this generation.
    Held { at: u64, generation: u64 },
    /// The host was brought no release signer's key at its first boot: it stays in and applies nothing.
    NoSigner { at: u64 },
    /// The images of a release are on the host: it is asked for once more, and begun when it is offered again.
    ReleaseBrought { at: u64, release: u64 },
    /// How a release ended here, one this host does not apply included, and then why; with what the service manager or
    /// the disk answered to the last way back, where that is what ended it.
    Release {
        at: u64,
        release: u64,
        #[serde(flatten)]
        ended: Ended,
        #[serde(skip_serializing_if = "Option::is_none")]
        answer: Option<&'a str>,
    },
    /// A release left half applied that this host does not go on with, and where it was taken back to: `healthy_release`,
    /// `nothing` (there was none before it) or `stuck` (going back failed too). Why is a `Reason`, or the `disk` that did
    /// not give back what the release came as, and then what the disk answered.
    ReleaseTakenBack {
        at: u64,
        release: u64,
        to: &'static str,
        why: &'static str,
        #[serde(skip_serializing_if = "Option::is_none")]
        answer: Option<&'a str>,
    },
    /// A release that stopped before it ended, on its images, a step or the disk, with what the service manager or the
    /// disk answered; or that was begun and is not one this host goes on with now (a `Reason`). It is tried again.
    ReleaseHalted {
        at: u64,
        why: &'static str,
        #[serde(skip_serializing_if = "Option::is_none")]
        answer: Option<&'a str>,
    },
    /// The product says not yet.
    Later { at: u64 },
    /// The product says no, for good: the program ends.
    TurnedAway { at: u64 },
    /// An ask brought no answer, and why.
    Unheard {
        at: u64,
        why: &'static str,
        #[serde(skip_serializing_if = "Option::is_none")]
        status: Option<u16>,
    },
}

impl<W: Write> Log<W> {
    pub fn new(out: W) -> Self {
        Log { out }
    }

    pub fn started(&mut self, at: u64, server: &ServerId) -> io::Result<()> {
        self.line(&Line::Started {
            at,
            version: env!("CARGO_PKG_VERSION"),
            server: server.as_str(),
        })
    }

    pub fn refused(&mut self, at: u64, what: &'static str, why: &'static str) -> io::Result<()> {
        self.line(&Line::Refused { at, what, why })
    }

    pub fn unavailable(&mut self, at: u64, error: &io::Error) -> io::Result<()> {
        self.line(&Line::Unavailable {
            at,
            what: "disk",
            why: error.to_string(),
        })
    }

    pub fn no_images(&mut self, at: u64, component: Component) -> io::Result<()> {
        self.line(&Line::NoImages {
            at,
            component: component.name(),
        })
    }

    pub fn not_started(&mut self, at: u64, component: Component) -> io::Result<()> {
        self.line(&Line::NotStarted {
            at,
            component: component.name(),
        })
    }

    pub(crate) fn held(&mut self, at: u64, Generation(generation): Generation) -> io::Result<()> {
        self.line(&Line::Held { at, generation })
    }

    pub(crate) fn no_signer(&mut self, at: u64) -> io::Result<()> {
        self.line(&Line::NoSigner { at })
    }

    pub(crate) fn settled(&mut self, at: u64, settled: &Settled) -> io::Result<()> {
        self.line(&match *settled {
            Settled::Nothing => return Ok(()),
            Settled::Brought(Sequence(release)) => Line::ReleaseBrought { at, release },
            Settled::Ended {
                release: Sequence(release),
                ended,
                ref answer,
            } => Line::Release {
                at,
                release,
                ended,
                answer: answer.as_deref(),
            },
            Settled::TakenBack {
                release: Sequence(release),
                to,
                why,
                ref answer,
            } => Line::ReleaseTakenBack {
                at,
                release,
                to,
                why,
                answer: answer.as_deref(),
            },
            Settled::Halted { why, ref answer } => Line::ReleaseHalted {
                at,
                why,
                answer: answer.as_deref(),
            },
        })
    }

    pub(crate) fn later(&mut self, at: u64) -> io::Result<()> {
        self.line(&Line::Later { at })
    }

    pub(crate) fn turned_away(&mut self, at: u64) -> io::Result<()> {
        self.line(&Line::TurnedAway { at })
    }

    pub(crate) fn unheard(&mut self, at: u64, why: Unheard) -> io::Result<()> {
        let (why, status) = match why {
            Unheard::Unsent => ("unsent", None),
            Unheard::Status(status) => ("status", Some(status)),
            Unheard::Unread => ("unread", None),
            Unheard::Silent => ("silent", None),
        };
        self.line(&Line::Unheard { at, why, status })
    }

    fn line(&mut self, line: &Line<'_>) -> io::Result<()> {
        let mut bytes = serde_json::to_vec(line)?;
        bytes.push(b'\n');
        self.out.write_all(&bytes)?;
        self.out.flush()
    }
}
