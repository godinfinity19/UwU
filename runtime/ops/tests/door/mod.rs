//! A door on 127.0.0.1 for the hosting command's tests: it answers each connection as it is told and keeps what it saw.
#![allow(dead_code, reason = "each test binary that names this module uses a part of it")]

use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// What the door saw of one connection.
#[derive(Debug, Default)]
pub struct Seen {
    pub method: String,
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Seen {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(field, _)| field.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }
}

/// How the door answers one connection.
pub enum Reply {
    /// Reads the whole command, then answers this status and body.
    Answer(u16, String),
    /// Answers as `Answer` but keeps the connection open and silent, as a server that keeps connections alive does; a
    /// command sent on it again is never answered: the door closes the connection as soon as the command arrives.
    KeepOpen(u16, String),
    /// Reads the whole command, then sends it to the door again with a 307.
    RedirectHere,
    /// Reads the whole command, then closes without a word.
    HangUp,
    /// Answers TLS's first message in plain HTTP, then waits for the client to give up.
    NotTls,
    /// Reads the request, then answers this status with this `Date` and no body.
    Dated(u16, String),
    /// Reads the whole command, then says nothing and keeps the connection open until the client gives up and closes,
    /// or `WITHHOLD_MAX` passes.
    Withhold,
}

/// A door on 127.0.0.1 that answers one connection per reply, in order, and tells what it saw once it is finished.
pub struct Door {
    pub port: u16,
    done: Arc<AtomicBool>,
    thread: Option<JoinHandle<Vec<Seen>>>,
}

pub fn door(replies: Vec<Reply>) -> Door {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap_or_else(|error| panic!("bind: {error}"));
    let port = listener
        .local_addr()
        .unwrap_or_else(|error| panic!("address: {error}"))
        .port();
    listener
        .set_nonblocking(true)
        .unwrap_or_else(|error| panic!("nonblocking: {error}"));
    let done = Arc::new(AtomicBool::new(false));
    let stop = Arc::clone(&done);
    let thread = thread::spawn(move || serve(&listener, port, replies, &stop));
    Door {
        port,
        done,
        thread: Some(thread),
    }
}

/// A door on 127.0.0.1 that answers every connection by `reply`, from what it saw, until it is finished: the hosting
/// door as a whole, for a program that sends what it decides.
pub fn door_answering(mut reply: impl FnMut(&Seen) -> Reply + Send + 'static) -> Door {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap_or_else(|error| panic!("bind: {error}"));
    let port = listener
        .local_addr()
        .unwrap_or_else(|error| panic!("address: {error}"))
        .port();
    listener
        .set_nonblocking(true)
        .unwrap_or_else(|error| panic!("nonblocking: {error}"));
    let done = Arc::new(AtomicBool::new(false));
    let stop = Arc::clone(&done);
    let thread = thread::spawn(move || {
        let mut seen = Vec::new();
        while let Some(mut stream) = next_connection(&listener, &stop, &mut Vec::new()) {
            prepare(&mut stream);
            let request = read_request(&mut stream);
            respond(&mut stream, port, reply(&request));
            seen.push(request);
        }
        seen
    });
    Door {
        port,
        done,
        thread: Some(thread),
    }
}

impl Door {
    pub fn origin(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    /// Every connection the door answered.
    pub fn finish(mut self) -> Vec<Seen> {
        self.done.store(true, Ordering::SeqCst);
        self.thread
            .take()
            .map(|thread| thread.join().unwrap_or_else(|_| panic!("the door's thread panicked")))
            .unwrap_or_default()
    }
}

fn serve(listener: &TcpListener, port: u16, replies: Vec<Reply>, done: &AtomicBool) -> Vec<Seen> {
    let mut seen = Vec::new();
    let mut kept = Vec::new();
    for reply in replies {
        let Some(mut stream) = next_connection(listener, done, &mut kept) else {
            break;
        };
        let keep = matches!(reply, Reply::KeepOpen(..));
        seen.push(answer(&mut stream, port, reply));
        if keep {
            stream
                .set_nonblocking(true)
                .unwrap_or_else(|error| panic!("nonblocking: {error}"));
            kept.push(stream);
        }
    }
    seen
}

fn next_connection(listener: &TcpListener, done: &AtomicBool, kept: &mut Vec<TcpStream>) -> Option<TcpStream> {
    loop {
        match listener.accept() {
            Ok((stream, _)) => return Some(stream),
            Err(error) if error.kind() == ErrorKind::WouldBlock && !done.load(Ordering::SeqCst) => {
                // dropped, a kept connection a command arrived on is closed under it, so its client fails at once
                kept.retain(|stream| !spoke(stream));
                thread::sleep(Duration::from_millis(2));
            }
            Err(_) => return None,
        }
    }
}

/// Whether a command arrived on a connection the door kept open.
fn spoke(stream: &TcpStream) -> bool {
    let mut first = [0u8; 1];
    matches!(stream.peek(&mut first), Ok(read) if read > 0)
}

fn prepare(stream: &mut TcpStream) {
    stream
        .set_nonblocking(false)
        .unwrap_or_else(|error| panic!("blocking: {error}"));
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap_or_else(|error| panic!("timeout: {error}"));
}

fn answer(stream: &mut TcpStream, port: u16, reply: Reply) -> Seen {
    prepare(stream);
    if let Reply::NotTls = reply {
        let mut hello = [0u8; 4096];
        let read = stream.read(&mut hello).unwrap_or_else(|error| panic!("hello: {error}"));
        // a TLS record of the handshake opens with 22
        assert!(read > 0 && hello[0] == 0x16, "the client did not open TLS");
        write_answer(stream, 400, CLOSE, "");
        let mut rest = Vec::new();
        // until the client gives up and closes first, so its handshake fails on these words and not on a reset
        let _ = stream.read_to_end(&mut rest);
        return Seen::default();
    }
    let seen = read_request(stream);
    respond(stream, port, reply);
    seen
}

fn respond(stream: &mut TcpStream, port: u16, reply: Reply) {
    match reply {
        Reply::Answer(status, body) => write_answer(stream, status, CLOSE, &body),
        Reply::KeepOpen(status, body) => write_answer(stream, status, "", &body),
        Reply::RedirectHere => {
            let location = format!("{CLOSE}location: http://127.0.0.1:{port}/api/ops/hosting\r\n");
            write_answer(stream, 307, &location, "");
        }
        Reply::Dated(status, date) => write_answer(stream, status, &format!("{CLOSE}date: {date}\r\n"), ""),
        Reply::Withhold => {
            stream
                .set_read_timeout(Some(WITHHOLD_MAX))
                .unwrap_or_else(|error| panic!("timeout: {error}"));
            // until the client closes, which a client with no limit of its own never does
            let _ = stream.read_to_end(&mut Vec::new());
        }
        Reply::HangUp | Reply::NotTls => {}
    }
}

/// The longest a withheld answer keeps its connection: past a client's minute, so a client that waits longer shows.
const WITHHOLD_MAX: Duration = Duration::from_secs(180);

/// An answer's header that ends its connection; without it, HTTP/1.1 keeps the connection for the next request.
const CLOSE: &str = "connection: close\r\n";

fn write_answer(stream: &mut TcpStream, status: u16, more_headers: &str, body: &str) {
    let head = format!(
        "HTTP/1.1 {status} Door\r\ncontent-type: application/json\r\ncontent-length: {}\r\n{more_headers}\r\n",
        body.len()
    );
    stream
        .write_all(head.as_bytes())
        .and_then(|()| stream.write_all(body.as_bytes()))
        .unwrap_or_else(|error| panic!("write: {error}"));
}

fn read_request(stream: &mut TcpStream) -> Seen {
    let mut bytes = Vec::new();
    let mut chunk = [0u8; 1024];
    let head_end = loop {
        if let Some(at) = bytes.windows(4).position(|window| window == b"\r\n\r\n") {
            break at;
        }
        let read = stream.read(&mut chunk).unwrap_or_else(|error| panic!("read: {error}"));
        assert!(read > 0, "the connection closed inside the request's head");
        bytes.extend_from_slice(&chunk[..read]);
    };
    let head = String::from_utf8_lossy(&bytes[..head_end]).into_owned();
    let mut lines = head.split("\r\n");
    let mut start = lines.next().unwrap_or_default().split(' ');
    let mut seen = Seen {
        method: start.next().unwrap_or_default().to_owned(),
        path: start.next().unwrap_or_default().to_owned(),
        ..Seen::default()
    };
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            seen.headers.push((name.trim().to_owned(), value.trim().to_owned()));
        }
    }
    let length: usize = seen
        .header("content-length")
        .and_then(|value| value.parse().ok())
        .unwrap_or_default();
    let mut body = bytes[head_end + 4..].to_vec();
    while body.len() < length {
        let read = stream.read(&mut chunk).unwrap_or_else(|error| panic!("read: {error}"));
        assert!(read > 0, "the connection closed inside the request's body");
        body.extend_from_slice(&chunk[..read]);
    }
    seen.body = body;
    seen
}

/// A port on 127.0.0.1 whose listener never accepts and whose queue of waiting connections is full: the system drops a
/// connect to it unanswered, as a route that loses what it is sent does.
pub struct Unopened {
    pub port: u16,
    _listener: TcpListener,
    _waiting: Vec<TcpStream>,
}

impl Unopened {
    pub fn origin(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }
}

/// How long a connect is given to show the queue holds it back.
const PROBE: Duration = Duration::from_millis(200);
/// The most connections the queue is filled with: the standard library listens with a backlog of 128.
const QUEUE_MAX: usize = 8_192;

/// A port no connect to completes: its listener's queue filled with connections nobody accepts, until one is held back.
pub fn unopened() -> Unopened {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap_or_else(|error| panic!("bind: {error}"));
    let address = listener.local_addr().unwrap_or_else(|error| panic!("address: {error}"));
    let mut waiting = Vec::new();
    loop {
        match TcpStream::connect_timeout(&address, PROBE) {
            Ok(stream) => waiting.push(stream),
            Err(error) if error.kind() == ErrorKind::TimedOut => break,
            Err(error) => panic!("the full queue answered a connect instead of holding it back: {error}"),
        }
        assert!(
            waiting.len() < QUEUE_MAX,
            "the queue took {QUEUE_MAX} connections and still had room"
        );
    }
    Unopened {
        port: address.port(),
        _listener: listener,
        _waiting: waiting,
    }
}

/// The address of a port nothing listens on: bound, read and let go.
pub fn closed_origin() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap_or_else(|error| panic!("bind: {error}"));
    let port = listener
        .local_addr()
        .unwrap_or_else(|error| panic!("address: {error}"))
        .port();
    drop(listener);
    format!("http://127.0.0.1:{port}")
}
