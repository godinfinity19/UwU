//! The gateway's one way out of the machine (ADR-249). The gateway may reach nothing but this machine; the program of
//! this module opens a tunnel for it to the provider's two hosts, by their names, and to nothing else. It holds no key,
//! and what passes through it is sealed by TLS already.

use std::io::{self, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream, ToSocketAddrs};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use crate::log::{Line, Log};

/// Where a tunnel may lead.
pub const PLACES: [&str; 2] = ["auth.contabo.com:443", "api.contabo.com:443"];
/// How long nothing may pass through a tunnel before it is closed: longer than the gateway waits for an answer.
pub const IDLE: Duration = Duration::from_secs(60);

/// How many tunnels may be open at once. A caller past that is hung up on, so a fault in the gateway cannot use up
/// the machine.
const MOST_TUNNELS: usize = 64;
/// How long a caller's first words may be. They are one line with an address in it.
const HEAD_MAX: usize = 4_096;
/// How long a caller may take to say them.
const HEAD_WITHIN: Duration = Duration::from_secs(5);
/// How long one address of the provider has to answer before the next is tried.
const OPENS_WITHIN: Duration = Duration::from_secs(5);
/// How much of a place that was refused is worth keeping.
const SHOWN: usize = 100;

/// Opens a connection to `place`, at the first of its addresses that answers.
pub fn reach(place: &str) -> Option<TcpStream> {
    let mut addresses = place.to_socket_addrs().ok()?;
    addresses.find_map(|address| TcpStream::connect_timeout(&address, OPENS_WITHIN).ok())
}

/// Opens tunnels for the callers of `listener` for as long as the process lives, each to one of `PLACES` by `reach`.
pub fn serve<F>(listener: TcpListener, idle: Duration, log: Arc<Log>, reach: F)
where
    F: Fn(&str) -> Option<TcpStream> + Send + Sync + 'static,
{
    let reach = Arc::new(reach);
    let seats = Arc::new(());
    for caller in listener.incoming() {
        // a caller that left before it was accepted is nobody's failure
        let Ok(caller) = caller else { continue };
        let seat = Arc::clone(&seats);
        if Arc::strong_count(&seats) > MOST_TUNNELS + 1 {
            continue;
        }
        let (reach, log) = (Arc::clone(&reach), Arc::clone(&log));
        // a thread that cannot be started drops the seat and the caller with it
        let _ = thread::Builder::new().spawn(move || {
            let _seat = seat;
            if let Some(provider) = opened(&caller, &log, reach.as_ref()) {
                join(&caller, &provider, idle);
            }
        });
    }
}

/// The connection `caller` asked for, once it was told that it has it.
fn opened(caller: &TcpStream, log: &Log, reach: &dyn Fn(&str) -> Option<TcpStream>) -> Option<TcpStream> {
    let turned = |status: &str| {
        // a caller that went away does not want its answer
        let _ = say(caller, &format!("HTTP/1.1 {status}\r\ncontent-length: 0\r\n\r\n"));
        None
    };
    let Some(asked) = head(caller).as_deref().and_then(destination) else {
        return turned("400 Bad Request");
    };
    let Some(place) = PLACES.into_iter().find(|place| *place == asked) else {
        let to: String = asked.chars().take(SHOWN).collect();
        log.write(&Line::Shut {
            to: &to,
            why: "not the provider",
        });
        return turned("403 Forbidden");
    };
    let Some(provider) = reach(place) else {
        log.write(&Line::Shut {
            to: place,
            why: "no answer",
        });
        return turned("502 Bad Gateway");
    };
    say(caller, "HTTP/1.1 200 Connection established\r\n\r\n").ok()?;
    Some(provider)
}

/// What `caller` sends up to its first empty line. Read a byte at a time, since what follows belongs to the tunnel.
fn head(mut caller: &TcpStream) -> Option<String> {
    let began = Instant::now();
    let mut head = Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        let left = HEAD_WITHIN
            .checked_sub(began.elapsed())
            .filter(|left| !left.is_zero())?;
        caller.set_read_timeout(Some(left)).ok()?;
        let mut byte = [0];
        caller.read_exact(&mut byte).ok()?;
        head.extend(byte);
        if head.len() > HEAD_MAX {
            return None;
        }
    }
    String::from_utf8(head).ok()
}

/// The place `CONNECT <place> HTTP/1.1` names.
fn destination(head: &str) -> Option<String> {
    let line = head.lines().next()?;
    let asked = line.strip_prefix("CONNECT ")?.strip_suffix(" HTTP/1.1")?;
    Some(asked.to_owned())
}

/// Answers the caller, and gives up on one that does not read.
fn say(mut caller: &TcpStream, words: &str) -> io::Result<()> {
    caller.set_write_timeout(Some(HEAD_WITHIN))?;
    caller.write_all(words.as_bytes())
}

/// Carries what each side sends to the other until both have ended, or nothing passed for `idle`.
fn join(caller: &TcpStream, provider: &TcpStream, idle: Duration) {
    let is_timed = [caller, provider]
        .iter()
        .all(|side| side.set_read_timeout(Some(idle)).is_ok() && side.set_write_timeout(Some(idle)).is_ok());
    if !is_timed {
        return;
    }
    thread::scope(|scope| {
        if thread::Builder::new()
            .spawn_scoped(scope, || pour(caller, provider))
            .is_ok()
        {
            pour(provider, caller);
        }
    });
}

/// Carries one direction of the tunnel until its side has no more to send.
fn pour(mut from: &TcpStream, mut to: &TcpStream) {
    let _ = io::copy(&mut from, &mut to);
    // the other side hears that this one has ended, and may still finish what it was saying
    let _ = to.shutdown(Shutdown::Write);
}
