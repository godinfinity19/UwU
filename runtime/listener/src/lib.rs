//! A small HTTP/1.1 listener of our own: one request a connection, a body by `Content-Length` alone, bounds on every
//! part and on the time a slow caller may take, and a bounded number of callers at once. It speaks for nobody: how
//! large a body it takes, and what it says in place of an answer, are the service's (`Manners`).

mod date;
mod read;
mod server;

pub use date::day;
pub use read::{read_request, Refused, Request, MOST_HEAD};
pub use server::{serve, Manners, Response};
