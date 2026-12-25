//! A small HTTP/1.1 listener of our own: one request a connection, a body by `Content-Length` alone, bounds on every
//! part and on the time a slow caller may take, and a bounded number of callers at once.

mod read;
mod server;

pub use read::{read_request, Refused, Request, MOST_BODY, MOST_HEAD};
pub use server::{serve, Response};
