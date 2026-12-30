//! What a service hands the listener is what its callers meet: its bound on a body, its words where no route answers,
//! and the moment every answer names. Vault Runtime's own tests hold the reading itself (`vault/tests/http.rs`).

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::thread;
use std::time::Duration;

use uwu_listener::{serve, Manners, Refused, Request, Response};

fn said(status: u16, body: &str) -> Response {
    Response {
        status,
        body: body.to_owned(),
    }
}

const MANNERS: Manners = Manners {
    most_body: 4,
    refused: |refused: Refused| said(refused.status(), "unread"),
    busy: || said(503, "full"),
    failed: || said(500, "broken"),
};

fn route(request: &Request) -> Response {
    assert_ne!(request.path, "/panic", "the call that fails");
    said(200, &String::from_utf8_lossy(&request.body))
}

fn listening() -> SocketAddr {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    thread::spawn(move || serve(listener, MANNERS, route));
    address
}

fn asked(address: SocketAddr, request: &str) -> String {
    let mut stream = TcpStream::connect(address).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
    stream.write_all(request.as_bytes()).unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).unwrap();
    answer
}

fn posted(address: SocketAddr, path: &str, body: &str) -> String {
    let head = format!(
        "POST {path} HTTP/1.1\r\nhost: x\r\ncontent-length: {}\r\n\r\n",
        body.len()
    );
    asked(address, &format!("{head}{body}"))
}

#[test]
fn a_body_is_taken_up_to_the_services_own_bound() {
    let address = listening();
    assert!(posted(address, "/", "four").ends_with("\r\n\r\nfour"));
    let past = posted(address, "/", "fives");
    assert!(
        past.starts_with("HTTP/1.1 413 ") && past.ends_with("\r\n\r\nunread"),
        "{past}"
    );
}

#[test]
fn a_call_that_panics_is_answered_in_the_services_words_and_the_next_one_is_answered() {
    let address = listening();
    let failed = posted(address, "/panic", "");
    assert!(
        failed.starts_with("HTTP/1.1 500 ") && failed.ends_with("\r\n\r\nbroken"),
        "{failed}"
    );
    assert!(posted(address, "/", "ok").ends_with("\r\n\r\nok"));
}

#[test]
fn callers_past_the_bound_are_told_so_and_a_seat_that_empties_is_taken_again() {
    let address = listening();
    let held: Vec<TcpStream> = (0..32).map(|_| TcpStream::connect(address).unwrap()).collect();
    let turned = asked(address, "");
    assert!(
        turned.starts_with("HTTP/1.1 503 ") && turned.ends_with("\r\n\r\nfull"),
        "{turned}"
    );
    drop(held);
    let answered = (0..50).any(|_| {
        thread::sleep(Duration::from_millis(20));
        posted(address, "/", "ok").ends_with("\r\n\r\nok")
    });
    assert!(answered, "a caller that left gives its seat back");
}

#[test]
fn every_answer_names_its_moment() {
    let address = listening();
    for request in [
        "GET / HTTP/1.1\r\nhost: x\r\n\r\n",
        "POST / HTTP/1.1\r\nhost: x\r\n\r\n",
        "GET /panic HTTP/1.1\r\n\r\n",
    ] {
        let answer = asked(address, request);
        let date = answer.lines().find_map(|line| line.strip_prefix("date: "));
        assert!(
            date.is_some_and(|date| date.len() == 29 && date.ends_with(" GMT")),
            "{answer}"
        );
    }
}
