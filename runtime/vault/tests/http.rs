//! Vault Runtime behind its listener: a call that fails, callers past the bound, and a body no reading may choke on.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod support;

use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc;
use std::thread;
use std::time::Duration;
use support::{answer_of, StandIn, Vault};

use uwu_vault::http::{serve, Request, Response, MOST_BODY};

fn server() -> (String, mpsc::Sender<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap().to_string();
    let (release, held) = mpsc::channel::<()>();
    let held = std::sync::Mutex::new(held);
    thread::spawn(move || {
        serve(listener, move |request: &Request| match request.path.as_str() {
            "/panic" => panic!("one call's own failure"),
            "/hold" => {
                let _ = held.lock().unwrap().recv_timeout(Duration::from_secs(10));
                Response {
                    status: 200,
                    body: "{}".to_owned(),
                }
            }
            _ => Response {
                status: 200,
                body: "{}".to_owned(),
            },
        })
    });
    (address, release)
}

fn ask(address: &str, path: &str) -> String {
    let mut stream = TcpStream::connect(address).unwrap();
    write!(stream, "GET {path} HTTP/1.0\r\n\r\n").unwrap();
    support::drain(&mut stream)
}

#[test]
fn a_call_past_the_largest_it_takes_is_refused_by_its_length_alone() {
    let (address, _release) = server();
    let answered = |length: usize, body: &str| {
        let mut stream = TcpStream::connect(&address).unwrap();
        write!(stream, "POST /x HTTP/1.1\r\ncontent-length: {length}\r\n\r\n{body}").unwrap();
        support::drain(&mut stream)
    };
    assert!(answered(MOST_BODY + 1, "").starts_with("HTTP/1.1 413"));
    assert!(answered(MOST_BODY, &"x".repeat(MOST_BODY)).starts_with("HTTP/1.1 200"));
}

#[test]
fn a_panic_is_that_calls_failure_and_the_program_goes_on() {
    let (address, _release) = server();
    assert!(ask(&address, "/panic").starts_with("HTTP/1.1 500"));
    assert!(ask(&address, "/x").starts_with("HTTP/1.1 200"));
}

#[test]
fn past_the_bound_of_callers_it_answers_busy() {
    let (address, release) = server();
    let held: Vec<TcpStream> = (0..32)
        .map(|_| {
            let mut stream = TcpStream::connect(&address).unwrap();
            write!(stream, "GET /hold HTTP/1.1\r\n\r\n").unwrap();
            stream
        })
        .collect();
    thread::sleep(Duration::from_millis(300));
    let said = ask(&address, "/x");
    assert!(
        said.starts_with("HTTP/1.1 429") && said.contains(r#""why":"busy""#),
        "{said}"
    );
    for _ in 0..32 {
        release.send(()).unwrap();
    }
    drop(held);
    thread::sleep(Duration::from_millis(300));
    assert!(ask(&address, "/x").starts_with("HTTP/1.1 200"));
}

// A small body can ask the parser for hundreds of times its own size: many tiny objects are.
#[test]
fn a_body_of_very_many_values_is_refused_before_it_is_parsed() {
    let vault = Vault::at(None);
    let many = Value::Array(vec![json!({"": 0}); 60_000]);
    let (status, answer) = vault.call("many-values-01", "vault://captions/lines", many);
    assert_eq!((status, answer["why"].as_str()), (400, Some("malformed")));
    assert_eq!(answer["detail"], Value::Null);

    // marks inside a string are words, not values: an escaped quote does not end it
    let words = format!("1\n00:00:01,000 --> 00:00:02,000\n\"{}\n", ",[{\\".repeat(50_000));
    let (status, answer) = vault.call("many-commas-01", "vault://captions/lines", json!({ "captions": words }));
    assert_eq!((status, answer["ok"].as_bool()), (200, Some(true)), "{answer}");
}

#[test]
fn past_eight_calls_at_work_the_next_is_told_busy() {
    let (release, held) = mpsc::channel::<()>();
    let held = std::sync::Mutex::new(held);
    let (arrived, arrivals) = mpsc::channel::<()>();
    let door = StandIn::start(Box::new(move |_| {
        arrived.send(()).unwrap();
        let _ = held.lock().unwrap().recv_timeout(Duration::from_secs(5));
        Some(answer_of("quota"))
    }));
    // the stand-in door answers one at a time, so the other seven wait on it: all eight seats are taken
    let vault = Vault::at(Some(&door.endpoint));
    thread::scope(|scope| {
        for n in 0..8 {
            let vault = &vault;
            scope.spawn(move || vault.analyze(&format!("held-call-{n:02}")));
        }
        arrivals.recv_timeout(Duration::from_secs(5)).unwrap();
        thread::sleep(Duration::from_millis(300));
        let (status, body) = vault.analyze("one-too-many");
        for _ in 0..8 {
            release.send(()).unwrap();
        }
        assert_eq!((status, body["why"].as_str()), (429, Some("busy")));
    });
}

#[test]
fn a_request_sent_a_byte_at_a_time_is_given_fifteen_seconds_in_all() {
    let (address, _release) = server();
    let mut stream = TcpStream::connect(address).unwrap();
    let started = std::time::Instant::now();
    // never silent for the five seconds that would end it sooner, never whole
    while started.elapsed() < Duration::from_secs(25) && stream.write_all(b"a").is_ok() {
        stream.set_read_timeout(Some(Duration::from_millis(500))).unwrap();
        let mut answer = [0; 12];
        if stream.read(&mut answer).is_ok() {
            break;
        }
    }
    assert!(started.elapsed() < Duration::from_secs(20), "{:?}", started.elapsed());
}
