//! Vault Runtime's own manners on the shared listener (`uwu-listener`): the largest call it takes, and its words where
//! no function answers.

use std::io;
use std::net::TcpListener;

use uwu_listener::Manners;
pub use uwu_listener::{Request, Response};

use crate::answer::{Answer, Why};

pub const MOST_BODY: usize = 2 * 1024 * 1024;

const MANNERS: Manners = Manners {
    most_body: MOST_BODY,
    refused: |refused| Response {
        status: refused.status(),
        body: r#"{"ok":false,"why":"malformed","again":"no"}"#.to_owned(),
    },
    busy: || response(&Answer::no(Why::Busy)),
    failed: || Response {
        status: 500,
        body: Answer::no(Why::Failed).body().to_string(),
    },
};

/// An answer as its response.
pub fn response(answer: &Answer) -> Response {
    Response {
        status: answer.status(),
        body: answer.body().to_string(),
    }
}

/// Answers the callers of `listener` with `route` for as long as the process lives.
pub fn serve<F>(listener: TcpListener, route: F) -> io::Result<()>
where
    F: Fn(&Request) -> Response + Send + Sync + 'static,
{
    uwu_listener::serve(listener, MANNERS, route)
}
