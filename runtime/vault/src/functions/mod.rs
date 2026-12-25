//! The functions compiled into this program, one of each placement. A caller names a function, never a host, a model
//! or a provider: whatever its input holds is data.

mod analyze;
mod captions;
mod excerpt;
mod moments;

use serde_json::Value;

use crate::answer::Answer;
use crate::company::Company;

pub use captions::{parse_captions, Parsed};
pub use excerpt::{check_excerpt, BadExcerpt, Line, MOST_SECONDS};

/// Where a function's work happens, which is what leaves the server.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Placement {
    /// Here alone: nothing leaves, no token and no network.
    Local,
    /// Cut here, judged by the company: only the excerpt leaves.
    Hybrid,
    /// The company's: what is given is passed on.
    Private,
}

impl Placement {
    pub fn as_str(self) -> &'static str {
        match self {
            Placement::Local => "local",
            Placement::Hybrid => "hybrid",
            Placement::Private => "private",
        }
    }
}

pub struct Context<'a> {
    pub company: &'a Company,
    pub request_id: &'a str,
}

pub struct Function {
    pub id: &'static str,
    pub version: u64,
    pub placement: Placement,
    /// The answer, and how many requests went to the company.
    pub run: fn(&Context<'_>, &Value) -> (Answer, u32),
}

pub const FUNCTIONS: [Function; 3] = [captions::LINES, moments::MOMENTS, analyze::ANALYZE];
