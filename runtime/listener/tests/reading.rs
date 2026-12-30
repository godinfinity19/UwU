//! A request is read whole or refused for its reason, and no bytes make the reading panic.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::io::{self, Cursor, Read};

use uwu_listener::{read_request, Refused, Request, MOST_HEAD};

const MOST_BODY: usize = 64;

fn read(bytes: &[u8]) -> Result<Request, Refused> {
    read_request(&mut Cursor::new(bytes), MOST_BODY, &|| false)
}

const GOOD: &str = "POST /v1/calls HTTP/1.1\r\nHost: x\r\nContent-Length: 2\r\n\r\n{}";

#[test]
fn a_whole_request_is_read() {
    let request = read(GOOD.as_bytes()).unwrap();
    assert_eq!(
        (request.method.as_str(), request.path.as_str(), request.body.as_slice()),
        ("POST", "/v1/calls", &b"{}"[..])
    );
    assert_eq!(request.header("host"), Some("x"));
    assert!(read(b"GET /healthz HTTP/1.0\r\nHost: localhost\r\n\r\n").is_ok());
}

#[test]
fn what_is_not_taken_is_refused_for_its_reason() {
    let post = |headers: &str| format!("POST / HTTP/1.1\r\n{headers}\r\n");
    let huge = format!("GET / HTTP/1.1\r\na: {}\r\n\r\n", "x".repeat(MOST_HEAD));
    let long_line = format!("GET /{} HTTP/1.1\r\n\r\n", "x".repeat(9000));
    let cases: [(String, Refused); 13] = [
        (post(""), Refused::Length),
        (post("transfer-encoding: chunked\r\n"), Refused::Encoding),
        (
            post("transfer-encoding: chunked\r\ncontent-length: 1\r\n"),
            Refused::Malformed,
        ),
        (post("content-length: 1\r\ncontent-length: 1\r\n"), Refused::Malformed),
        (post("content-length: -1\r\n"), Refused::Malformed),
        (post("content-length: +1\r\n"), Refused::Malformed),
        (
            post(&format!("content-length: {}\r\n", MOST_BODY + 1)),
            Refused::TooLarge,
        ),
        (
            post("content-length: 99999999999999999999999999\r\n"),
            Refused::TooLarge,
        ),
        (post("content-length : 1\r\n"), Refused::Malformed),
        (post(" folded\r\n"), Refused::Malformed),
        (huge, Refused::HeadTooLarge),
        (long_line, Refused::HeadTooLarge),
        ("GET http://other/ HTTP/1.1\r\n\r\n".to_owned(), Refused::Malformed),
    ];
    for (text, why) in cases {
        assert_eq!(read(text.as_bytes()), Err(why), "{:.60}", text);
    }
}

struct Dripping(usize);

impl Read for Dripping {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        self.0 += 1;
        out[0] = b'G';
        Ok(1)
    }
}

#[test]
fn a_caller_past_its_time_is_refused_as_slow() {
    let calls = std::cell::Cell::new(0);
    let late = || {
        calls.set(calls.get() + 1);
        calls.get() > 100
    };
    assert_eq!(read_request(&mut Dripping(0), MOST_BODY, &late), Err(Refused::Slow));
}

#[test]
fn no_bytes_make_it_panic() {
    let pieces: [&[u8]; 14] = [
        b"GET ",
        b"POST ",
        b"/",
        b" HTTP/1.1",
        b"\r\n",
        b"\r",
        b"\n",
        b":",
        b"content-length",
        b" ",
        b"7",
        b"transfer-encoding",
        b"\0",
        b"\xff",
    ];
    let mut seed = 0x9e37_79b9_7f4a_7c15_u64;
    let mut next = move || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed
    };
    for _ in 0..30_000 {
        let mut bytes = Vec::new();
        if next() % 2 == 0 {
            bytes.extend_from_slice(GOOD.as_bytes());
            let cut = (next() as usize) % bytes.len();
            bytes.truncate(cut);
        }
        for _ in 0..(next() % 30) {
            bytes.extend_from_slice(pieces[(next() % pieces.len() as u64) as usize]);
        }
        let _ = read(&bytes);
    }
}
