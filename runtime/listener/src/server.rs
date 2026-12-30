//! Accepting callers: a thread each, up to a bound, and `busy` past it. A call that panics is that call's failure.

use std::io::{self, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use crate::date::fixdate;
use crate::read::{read_request, Refused, Request};

/// Callers being read or answered at once; the health check is among them.
const MOST_CALLERS: usize = 32;
/// The whole time a caller has to send its request.
const REQUEST_WITHIN: Duration = Duration::from_secs(15);
const SILENCE_WITHIN: Duration = Duration::from_secs(5);
const WRITE_WITHIN: Duration = Duration::from_secs(10);

#[derive(Debug, PartialEq, Eq)]
pub struct Response {
    pub status: u16,
    pub body: String,
}

/// The service's own manners: the largest body it takes, and its words where no route answers.
#[derive(Clone, Copy, Debug)]
pub struct Manners {
    pub most_body: usize,
    /// For a request that could not be read; one whose caller went away is answered by nobody.
    pub refused: fn(Refused) -> Response,
    /// For a caller past the bound on callers.
    pub busy: fn() -> Response,
    /// For a call that panicked.
    pub failed: fn() -> Response,
}

struct Seat(Arc<AtomicUsize>);

impl Drop for Seat {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Answers the callers of `listener` with `route` for as long as the process lives.
pub fn serve<F>(listener: TcpListener, manners: Manners, route: F) -> io::Result<()>
where
    F: Fn(&Request) -> Response + Send + Sync + 'static,
{
    let route = Arc::new(route);
    let callers = Arc::new(AtomicUsize::new(0));
    for stream in listener.incoming() {
        // a caller that left before it was accepted is nobody's failure
        let Ok(mut stream) = stream else { continue };
        let _ = stream.set_write_timeout(Some(WRITE_WITHIN));
        let seat = Seat(Arc::clone(&callers));
        if callers.fetch_add(1, Ordering::SeqCst) >= MOST_CALLERS {
            turn_away(&mut stream, manners);
            continue;
        }
        let route = Arc::clone(&route);
        // a thread that cannot be started drops the seat and the stream with it
        let _ = thread::Builder::new().spawn(move || {
            let _seat = seat;
            answer(&mut stream, manners, route.as_ref());
        });
    }
    Ok(())
}

fn turn_away(stream: &mut TcpStream, manners: Manners) {
    write(stream, &(manners.busy)());
    let _ = stream.shutdown(Shutdown::Write);
    // what the caller had sent is taken off the socket, so that closing it does not take the answer back
    let _ = stream.set_read_timeout(Some(Duration::from_millis(50)));
    let _ = stream.read(&mut [0; 4096]);
}

fn answer(stream: &mut TcpStream, manners: Manners, route: &dyn Fn(&Request) -> Response) {
    let _ = stream.set_read_timeout(Some(SILENCE_WITHIN));
    let started = Instant::now();
    let request = read_request(stream, manners.most_body, &|| started.elapsed() > REQUEST_WITHIN);
    let response = match request {
        Ok(request) => catch_unwind(AssertUnwindSafe(|| route(&request))).unwrap_or_else(|_| (manners.failed)()),
        Err(Refused::Closed) => return,
        Err(refused) => (manners.refused)(refused),
    };
    write(stream, &response);
}

fn write(stream: &mut TcpStream, response: &Response) {
    let date = fixdate(SystemTime::now()).map_or_else(String::new, |date| format!("date: {date}\r\n"));
    let head = format!(
        "HTTP/1.1 {} {}\r\n{date}content-type: application/json\r\ncontent-length: {}\r\ncache-control: no-store\r\nconnection: close\r\n\r\n",
        response.status,
        reason(response.status),
        response.body.len()
    );
    // a caller that went away does not want its answer
    let _ = stream
        .write_all(head.as_bytes())
        .and_then(|()| stream.write_all(response.body.as_bytes()))
        .and_then(|()| stream.flush());
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        404 => "Not Found",
        405 => "Method Not Allowed",
        408 => "Request Timeout",
        411 => "Length Required",
        413 => "Content Too Large",
        429 => "Too Many Requests",
        500 => "Internal Server Error",
        501 => "Not Implemented",
        503 => "Service Unavailable",
        _ => "Answer",
    }
}
