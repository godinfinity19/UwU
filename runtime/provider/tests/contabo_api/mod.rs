//! A stand-in for Contabo on this machine: its sign-in, and answers a test writes for each address. It keeps what it
//! heard, in order.

use std::collections::HashMap;
use std::net::TcpListener;
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;

use serde_json::{json, Value};
use uwu_listener::{serve, Manners, Request, Response};
use uwu_provider::contabo::{Account, Accounts, Contabo, Places};

/// Where it signs its users in: one path of its own among the others.
const SIGN_IN: &str = "/sign-in";

/// One request as it arrived.
#[derive(Clone, Debug)]
pub struct Heard {
    /// The method and the address with its query.
    pub what: String,
    /// The account that was signed in, by its bearer.
    pub who: String,
    pub request_id: String,
    pub body: String,
}

/// What it will answer and what it has heard.
#[derive(Default)]
struct Kept {
    answers: HashMap<String, (u16, String)>,
    heard: Vec<Heard>,
}

/// The stand-in, and the adapter that speaks to it.
pub struct Api {
    pub contabo: Contabo,
    kept: Arc<Mutex<Kept>>,
}

impl Api {
    /// With all three users.
    pub fn new() -> Api {
        Api::of(Accounts {
            reader: account("reader"),
            orderer: Some(account("orderer")),
            wiper: Some(account("wiper")),
        })
    }

    /// With these users alone.
    pub fn of(accounts: Accounts) -> Api {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let kept = Arc::new(Mutex::new(Kept::default()));
        let manners = Manners {
            most_body: 64 * 1024,
            refused: |_| answer(400, String::new()),
            busy: || answer(503, String::new()),
            failed: || answer(500, String::new()),
        };
        let route = {
            let kept = Arc::clone(&kept);
            move |request: &Request| kept.lock().unwrap().answer(request)
        };
        thread::spawn(move || serve(listener, manners, route));
        let places = Places {
            sign_in: format!("{origin}{SIGN_IN}"),
            api: origin,
        };
        Api {
            contabo: Contabo::at(places, accounts, None),
            kept,
        }
    }

    /// What `what` is answered with from now on: a method and an address, with its query where it has one.
    pub fn says(&self, what: &str, status: u16, body: &Value) -> &Self {
        self.lock().answers.insert(what.to_owned(), (status, body.to_string()));
        self
    }

    /// The same with a body that need not be JSON.
    pub fn says_text(&self, what: &str, status: u16, body: &str) -> &Self {
        self.lock().answers.insert(what.to_owned(), (status, body.to_owned()));
        self
    }

    /// What it heard beside sign-ins.
    pub fn heard(&self) -> Vec<Heard> {
        let kept = self.lock();
        kept.heard
            .iter()
            .filter(|heard| !heard.what.contains(SIGN_IN))
            .cloned()
            .collect()
    }

    /// The forms it was signed in with, in order.
    pub fn sign_ins(&self) -> Vec<String> {
        let kept = self.lock();
        let sign_ins = kept.heard.iter().filter(|heard| heard.what.contains(SIGN_IN));
        sign_ins.map(|heard| heard.body.clone()).collect()
    }

    /// What it holds, for the test or for a request.
    fn lock(&self) -> MutexGuard<'_, Kept> {
        self.kept.lock().unwrap()
    }
}

impl Kept {
    /// The answer a test wrote, or a sign-in for whoever asks for one, or that nothing is there.
    fn answer(&mut self, request: &Request) -> Response {
        let what = format!("{} {}", request.method, request.path);
        let header = |name| request.header(name).unwrap_or_default().to_owned();
        let body = String::from_utf8(request.body.clone()).unwrap();
        self.heard.push(Heard {
            what: what.clone(),
            who: header("authorization").replace("Bearer token-of-", ""),
            request_id: header("x-request-id"),
            body: body.clone(),
        });
        if let Some((status, body)) = self.answers.get(&what) {
            return answer(*status, body.clone());
        }
        if what == format!("POST {SIGN_IN}") {
            let user = body.split('&').find_map(|pair| pair.strip_prefix("username=")).unwrap();
            return answer(200, json!({ "access_token": format!("token-of-{user}") }).to_string());
        }
        answer(404, json!({ "statusCode": 404, "message": "nothing here" }).to_string())
    }
}

/// A whole answer from its two halves.
fn answer(status: u16, body: String) -> Response {
    Response { status, body }
}

/// A user's sign-in, with letters in it that a form has to write another way.
pub fn account(user: &str) -> Account {
    let file = json!({ "clientId": "INT-1", "clientSecret": "a+b&c", "user": user, "password": "p ä%s" });
    Account::parse(file.to_string().as_bytes()).unwrap()
}

/// `data` as the API wraps it, counted as `total`.
pub fn list(total: usize, data: &[Value]) -> Value {
    json!({
        "_pagination": { "size": 10, "totalElements": total, "totalPages": 1, "page": 1 },
        "data": data,
        "_links": { "self": "/" },
    })
}

/// One server as the API lists it.
pub fn instance(id: u64, name: &str) -> Value {
    json!({
        "tenantId": "INT", "customerId": "1", "instanceId": id, "name": format!("vmi{id}"), "displayName": name,
        "region": "EU", "productId": "V153", "imageId": "image-1", "status": "running", "addOns": [],
        "ipConfig": { "v4": { "ip": "192.0.2.7", "gateway": "192.0.2.1" }, "v6": {} },
        "cancelDate": null, "createdDate": "2026-12-30T00:00:00.000Z",
    })
}
