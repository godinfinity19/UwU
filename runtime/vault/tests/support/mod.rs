//! A stand-in for the company's door on this machine, a clock that passes time by being asked to sleep, and a whole
//! program assembled around them.

#![allow(dead_code, clippy::unwrap_used, clippy::expect_used)]

use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener};
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime};

use serde_json::{json, Value};
use uwu_listener::read_request;
use uwu_protocol::Endpoint;
use uwu_vault::company::{Clock, Company, Door, HttpDoor};
use uwu_vault::http::{Request, MOST_BODY};
use uwu_vault::log::Log;
use uwu_vault::secret::{InnerKey, TokenFile};
use uwu_vault::service::{Service, KEY_HEADER};

pub const DOOR: &str = include_str!("../contract/door.json");
pub const KEY: &str = "inner-key-for-the-tests-of-this-program-0001";
pub const TOKEN: &str = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

pub fn door_json() -> Value {
    serde_json::from_str(DOOR).unwrap()
}

/// The status and body of the door's answer of this name.
pub fn answer_of(name: &str) -> (u16, String) {
    let door = door_json();
    let answers = door["answers"].as_array().unwrap();
    let one = answers.iter().find(|a| a["name"] == name).unwrap();
    (
        u16::try_from(one["status"].as_u64().unwrap()).unwrap(),
        one["body"].to_string(),
    )
}

#[derive(Clone, Debug)]
pub struct Seen {
    pub authorization: String,
    pub body: Value,
}

impl Seen {
    pub fn id(&self) -> &str {
        self.body["requestId"].as_str().unwrap()
    }
}

/// `None` closes the connection with no answer.
pub type Script = Box<dyn FnMut(&Seen) -> Option<(u16, String)> + Send>;

pub struct StandIn {
    pub endpoint: Endpoint,
    pub seen: Arc<Mutex<Vec<Seen>>>,
}

impl StandIn {
    pub fn start(mut script: Script) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address: SocketAddr = listener.local_addr().unwrap();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let kept = Arc::clone(&seen);
        thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let Ok(request) = read_request(&mut stream, MOST_BODY, &|| false) else {
                    continue;
                };
                assert_eq!(
                    (request.method.as_str(), request.path.as_str()),
                    ("POST", "/api/vault/calls")
                );
                let one = Seen {
                    authorization: request.header("authorization").unwrap_or("").to_owned(),
                    body: serde_json::from_slice(&request.body).unwrap(),
                };
                kept.lock().unwrap().push(one.clone());
                if let Some((status, body)) = script(&one) {
                    let _ = write!(
                        stream,
                        "HTTP/1.1 {status} X\r\ncontent-length: {}\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = stream.flush();
                }
            }
        });
        StandIn {
            endpoint: Endpoint::parse(&format!("http://127.0.0.1:{}", address.port())).unwrap(),
            seen,
        }
    }

    /// Always the answer of this name.
    pub fn always(name: &str) -> Self {
        let answer = answer_of(name);
        StandIn::start(Box::new(move |_| Some(answer.clone())))
    }

    pub fn ids(&self) -> Vec<String> {
        self.seen.lock().unwrap().iter().map(|s| s.id().to_owned()).collect()
    }

    pub fn count(&self) -> usize {
        self.seen.lock().unwrap().len()
    }
}

/// An address nothing listens on.
pub fn shut_door() -> Endpoint {
    let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    Endpoint::parse(&format!("http://127.0.0.1:{port}")).unwrap()
}

#[derive(Default)]
pub struct FakeClock {
    now: AtomicU64,
    pub slept: Mutex<Vec<u64>>,
}

impl FakeClock {
    pub fn pass(&self, seconds: u64) {
        self.now.fetch_add(seconds * 1000, Ordering::SeqCst);
    }
}

impl Clock for FakeClock {
    fn now_ms(&self) -> u64 {
        self.now.load(Ordering::SeqCst)
    }

    fn sleep(&self, time: Duration) {
        self.slept.lock().unwrap().push(time.as_secs());
        self.pass(time.as_secs());
    }
}

#[derive(Clone, Default)]
pub struct Written(pub Arc<Mutex<Vec<u8>>>);

impl Write for Written {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

impl Written {
    pub fn text(&self) -> String {
        String::from_utf8(self.0.lock().unwrap().clone()).unwrap()
    }
}

pub struct Dir(pub PathBuf);

impl Dir {
    pub fn new() -> Self {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let nanos = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let number = NEXT.fetch_add(1, Ordering::SeqCst);
        let path = std::env::temp_dir().join(format!("uwu-vault-test-{}-{nanos}-{number}", std::process::id()));
        fs::create_dir_all(&path).unwrap();
        Dir(path)
    }

    pub fn file(&self, name: &str, content: &str, mode: u32) -> PathBuf {
        let path = self.0.join(name);
        let _ = fs::remove_file(&path);
        fs::write(&path, content).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(mode)).unwrap();
        path
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

pub struct Vault {
    pub service: Service,
    pub clock: Arc<FakeClock>,
    pub log: Written,
    pub dir: Dir,
    pub token_path: PathBuf,
}

impl Vault {
    /// A program with a token, knocking at `door`.
    pub fn at(door: Option<&Endpoint>) -> Self {
        Vault::with_token(door, Some(TOKEN))
    }

    pub fn with_token(door: Option<&Endpoint>, token: Option<&str>) -> Self {
        let dir = Dir::new();
        let token_path = dir.0.join("token");
        if let Some(token) = token {
            dir.file("token", &format!("{token}\n"), 0o600);
        }
        let clock = Arc::new(FakeClock::default());
        let log = Written::default();
        let door = door.map(|at| Box::new(HttpDoor::new(at)) as Box<dyn Door>);
        let company = Company::new(door, TokenFile::new(Some(token_path.clone())), clock.clone());
        let service = Service::new(
            InnerKey::of(KEY).unwrap(),
            company,
            clock.clone(),
            Log::new(log.clone()),
        );
        Vault {
            service,
            clock,
            log,
            dir,
            token_path,
        }
    }

    pub fn request(&self, method: &str, path: &str, key: Option<&str>, body: &[u8]) -> (u16, Value) {
        let headers = key
            .map(|k| vec![(KEY_HEADER.to_owned(), k.to_owned())])
            .unwrap_or_default();
        let response = self.service.route(&Request {
            method: method.to_owned(),
            path: path.to_owned(),
            headers,
            body: body.to_vec(),
        });
        (response.status, serde_json::from_str(&response.body).unwrap())
    }

    pub fn call(&self, id: &str, function: &str, input: Value) -> (u16, Value) {
        let body = json!({ "requestId": id, "fn": function, "version": 1, "input": input });
        self.request("POST", "/v1/calls", Some(KEY), body.to_string().as_bytes())
    }

    pub fn analyze(&self, id: &str) -> (u16, Value) {
        self.call(id, "vault://media/analyze", excerpt())
    }
}

pub fn excerpt() -> Value {
    door_json()["call"]["input"].clone()
}

pub fn drain(stream: &mut impl Read) -> String {
    let mut text = String::new();
    let _ = stream.read_to_string(&mut text);
    text
}
