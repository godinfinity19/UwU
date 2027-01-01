//! The way out of the machine: a tunnel to the provider's two hosts, and to nothing else.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod world;

use std::io::{Read, Write};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use uwu_protocol::Proxy;
use uwu_provider::contabo::{Account, Accounts, Contabo, Places};
use uwu_provider::exit::{serve, IDLE, PLACES};
use uwu_provider::log::Log;
use uwu_provider::servers::{Provider, Trouble};
use world::Paper;

/// What a caller reads once its tunnel stands.
const OPENED: &str = "HTTP/1.1 200 Connection established\r\n\r\n";

/// A way out whose every place is one listener of the test's.
struct Out {
    at: SocketAddr,
    provider: TcpListener,
    reached: Arc<Mutex<Vec<String>>>,
    paper: Paper,
}

impl Out {
    /// Which waits on a silent tunnel as long as the real one does.
    fn new() -> Self {
        Out::idle_for(IDLE)
    }

    /// Which closes a tunnel that was silent for `idle`.
    fn idle_for(idle: Duration) -> Self {
        let provider = TcpListener::bind("127.0.0.1:0").unwrap();
        let to = provider.local_addr().unwrap();
        let reached = Arc::new(Mutex::new(Vec::new()));
        let kept = Arc::clone(&reached);
        let (at, paper) = way_out(idle, move |place| {
            kept.lock().unwrap().push(place.to_owned());
            TcpStream::connect(to).ok()
        });
        Out {
            at,
            provider,
            reached,
            paper,
        }
    }

    /// A tunnel, its two ends.
    fn tunnel(&self) -> (TcpStream, TcpStream) {
        let mut caller = asked(self.at, &format!("CONNECT {} HTTP/1.1\r\n\r\n", PLACES[0]));
        assert_eq!(read(&mut caller, OPENED.len()), OPENED);
        (caller, self.provider.accept().unwrap().0)
    }
}

/// The program's own loop on a free port, reaching out through `reach`.
fn way_out(idle: Duration, reach: impl Fn(&str) -> Option<TcpStream> + Send + Sync + 'static) -> (SocketAddr, Paper) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let (at, paper) = (listener.local_addr().unwrap(), Paper::default());
    let log = Arc::new(Log::new(paper.clone()));
    thread::spawn(move || serve(listener, idle, log, reach));
    (at, paper)
}

/// A caller that has just said `words`.
fn asked(at: SocketAddr, words: &str) -> TcpStream {
    let mut caller = TcpStream::connect(at).unwrap();
    caller.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
    caller.write_all(words.as_bytes()).unwrap();
    caller
}

/// Exactly so many letters.
fn read(stream: &mut TcpStream, length: usize) -> String {
    let mut bytes = vec![0; length];
    stream.read_exact(&mut bytes).unwrap();
    String::from_utf8(bytes).unwrap()
}

/// All there is until the other side closes.
fn read_all(stream: &mut TcpStream) -> String {
    let mut text = String::new();
    stream.read_to_string(&mut text).unwrap();
    text
}

#[test]
fn opens_to_the_two_hosts_the_adapter_speaks_to() {
    let out = Out::new();
    let Places { sign_in, api } = Places::default();
    for (address, place) in [sign_in, api].iter().zip(PLACES) {
        let host = address.strip_prefix("https://").unwrap().split('/').next().unwrap();
        let head = format!("CONNECT {host}:443 HTTP/1.1\r\nHost: {host}:443\r\n\r\n");
        let mut caller = asked(out.at, &format!("{head}hello"));
        let mut provider = out.provider.accept().unwrap().0;
        assert_eq!(read(&mut provider, 5), "hello");
        provider.write_all(b"welcome").unwrap();
        assert_eq!(read(&mut caller, OPENED.len() + 7), format!("{OPENED}welcome"));
        assert_eq!(out.reached.lock().unwrap().pop().unwrap(), place);
    }
}

#[test]
fn lets_each_side_finish_after_the_other_has_ended() {
    let out = Out::new();
    let (mut caller, mut provider) = out.tunnel();
    caller.write_all(b"the question").unwrap();
    caller.shutdown(Shutdown::Write).unwrap();
    assert_eq!(read_all(&mut provider), "the question");
    provider.write_all(b"the answer").unwrap();
    drop(provider);
    assert_eq!(read_all(&mut caller), "the answer");
}

#[test]
fn opens_to_nothing_else_and_asks_nobody_where_it_is() {
    let out = Out::new();
    let elsewhere = [
        "example.com:443",
        "api.contabo.com:80",
        "api.contabo.com",
        "api.contabo.com.example.com:443",
        "example.com@api.contabo.com:443",
        "API.contabo.com:443",
        "127.0.0.1:5432",
        "",
    ];
    for place in elsewhere {
        let mut caller = asked(out.at, &format!("CONNECT {place} HTTP/1.1\r\n\r\n"));
        assert!(read_all(&mut caller).starts_with("HTTP/1.1 403 "), "{place}");
    }
    let api = PLACES[1];
    let others = [
        format!("GET https://{api}/v1/compute/instances HTTP/1.1\r\n\r\n"),
        format!("CONNECT {api} HTTP/1.0\r\n\r\n"),
        format!("CONNECT  {api}\r\n\r\n"),
        format!("CONNECT {api} HTTP/1.1\r\nx: {}\r\n\r\n", "x".repeat(4_096)),
    ];
    for words in &others {
        let mut caller = asked(out.at, words);
        let mut answer = [0; 13];
        caller.read_exact(&mut answer).unwrap();
        assert_eq!(&answer, b"HTTP/1.1 400 ", "{words}");
    }
    assert_eq!(*out.reached.lock().unwrap(), Vec::<String>::new());
    let log = out.paper.text();
    assert_eq!(log.lines().count(), elsewhere.len(), "{log}");
    assert!(log.contains("\"event\":\"shut\",\"to\":\"127.0.0.1:5432\""), "{log}");
}

#[test]
fn says_so_where_the_provider_does_not_answer() {
    let (at, paper) = way_out(IDLE, |_| None);
    let mut caller = asked(at, &format!("CONNECT {} HTTP/1.1\r\n\r\n", PLACES[0]));
    assert!(read_all(&mut caller).starts_with("HTTP/1.1 502 "));
    assert!(paper.text().contains("no answer"));
}

#[test]
fn closes_a_tunnel_nothing_passes_through() {
    let out = Out::idle_for(Duration::from_millis(100));
    let (mut caller, mut provider) = out.tunnel();
    assert_eq!(
        (read_all(&mut caller), read_all(&mut provider)),
        (String::new(), String::new())
    );
}

#[test]
fn holds_no_more_than_its_number_of_tunnels() {
    let out = Out::new();
    let mut held: Vec<_> = (0..64).map(|_| out.tunnel()).collect();
    let mut one_more = asked(out.at, "");
    let mut bytes = Vec::new();
    // closed with nothing said, or reset: either way it was not taken
    let _ = one_more.read_to_end(&mut bytes);
    assert_eq!(bytes, b"");
    held.pop();
    let is_let_in = || {
        let mut caller = asked(out.at, "");
        let _ = caller.write_all(format!("CONNECT {} HTTP/1.1\r\n\r\n", PLACES[0]).as_bytes());
        caller.read(&mut [0; 64]).is_ok_and(|length| length > 0)
    };
    // the place of the one that ended is free once both its ways have closed
    assert!((0..100).any(|_| {
        thread::sleep(Duration::from_millis(20));
        is_let_in()
    }));
}

#[test]
fn a_change_that_was_let_out_nowhere_was_not_sent() {
    let out = Out::new();
    let places = Places {
        sign_in: "https://sign-in.invalid/token".to_owned(),
        api: "https://api.invalid".to_owned(),
    };
    let account = || {
        let account = r#"{"clientId":"c","clientSecret":"s","user":"u@example.com","password":"p"}"#;
        Account::parse(account.as_bytes()).unwrap()
    };
    let accounts = Accounts {
        orderer: Some(account()),
        ..Accounts::only_reading(account())
    };
    let proxy = Proxy::new(&format!("http://{}", out.at)).unwrap();
    let contabo = Contabo::at(places, accounts, Some(proxy));
    assert!(matches!(contabo.ender(), Err(Trouble::Refused(_))));
    assert!(out.paper.text().contains("sign-in.invalid:443"));
}
