use super::Line;

/// How many characters a line's digest has.
const DIGEST: usize = 64;
const BACK: &str = "back";

/// How far a record was told: the record, by the moment it was opened, and the last line told of it, by its number and
/// its digest. It is kept where the gateway cannot write, so a record that lost lines is known for one: its chain alone
/// cannot say that lines are missing from its end.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Mark {
    opened_at: u64,
    line: u64,
    digest: String,
    /// Lines that were told are not in it. This stays so until a person opens a new record.
    went_back: bool,
}

impl Mark {
    /// `text` as `written` says it.
    pub fn parse(text: &str) -> Option<Self> {
        let mut parts = text.split('-');
        let mark = Mark {
            opened_at: parts.next()?.parse().ok()?,
            line: parts.next()?.parse().ok()?,
            digest: parts.next().filter(|digest| is_digest(digest))?.to_owned(),
            went_back: parts.next() == Some(BACK),
        };
        (mark.written() == text).then_some(mark)
    }

    pub fn written(&self) -> String {
        let Mark {
            opened_at,
            line,
            digest,
            went_back,
        } = self;
        let back = if *went_back { "-back" } else { "" };
        format!("{opened_at}-{line}-{digest}{back}")
    }

    /// Whether the record whose lines are `lines` still holds all that was told of it. One opened later than the record
    /// this is of owes it nothing: a person opened it.
    pub fn is_kept_by(&self, lines: &[Line]) -> bool {
        self.is_of_one_before(lines) || (!self.went_back && self.holds(lines))
    }

    /// The mark once every line of `lines` is told, `went_back` where a line told before is missing among them.
    pub(crate) fn after(lines: &[Line], went_back: bool) -> Self {
        Mark {
            opened_at: opened_at(lines),
            line: lines.last().map_or(0, |line| line.n),
            digest: lines.last().map(Line::digest).unwrap_or_default(),
            went_back,
        }
    }

    pub(crate) fn is_of_one_before(&self, lines: &[Line]) -> bool {
        self.opened_at < opened_at(lines)
    }

    /// Whether the last line told is in its place among `lines`, and so every line before it, which its digest covers.
    pub(crate) fn holds(&self, lines: &[Line]) -> bool {
        let mut lines = lines.iter();
        lines.any(|line| line.n == self.line && line.digest() == self.digest)
    }

    pub(crate) fn line(&self) -> u64 {
        self.line
    }

    pub(crate) fn went_back(&self) -> bool {
        self.went_back
    }
}

fn is_digest(text: &str) -> bool {
    text.len() == DIGEST && text.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

fn opened_at(lines: &[Line]) -> u64 {
    lines.first().map_or(0, |line| line.at)
}
