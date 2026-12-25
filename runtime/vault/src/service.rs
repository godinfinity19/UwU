//! The inner door: what a flow calls. `GET /healthz` is open and says only that the program is up; everything else
//! asks for the key. Three routes, and none of them installs, restarts or changes anything.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use serde_json::{json, Value};

use crate::answer::{Answer, Why};
use crate::company::{Clock, Company};
use crate::functions::{Context, Function, Placement, FUNCTIONS};
use crate::http::{Request, Response};
use crate::log::{Line, Log};
use crate::secret::InnerKey;

pub const KEY_HEADER: &str = "x-uwu-vault-key";
/// Calls at work at once; a call may wait out the company for minutes.
const MOST_CALLS: usize = 8;
/// Commas and opening brackets a body may hold outside its strings. The longest caption list the functions take (20000
/// lines of four members) holds about 100000.
const MOST_MARKS: usize = 120_000;

pub struct Service {
    key: InnerKey,
    company: Company,
    clock: Arc<dyn Clock>,
    log: Log,
    at_work: AtomicUsize,
}

struct Call {
    request_id: String,
    function: String,
    version: u64,
    input: Value,
}

impl Service {
    pub fn new(key: InnerKey, company: Company, clock: Arc<dyn Clock>, log: Log) -> Self {
        Service {
            key,
            company,
            clock,
            log,
            at_work: AtomicUsize::new(0),
        }
    }

    pub fn route(&self, request: &Request) -> Response {
        let path = request.path.split('?').next().unwrap_or("");
        if path == "/healthz" && request.method == "GET" {
            return ok(json!({ "ok": true }));
        }
        if !request.header(KEY_HEADER).is_some_and(|shown| self.key.opens(shown)) {
            return Response::of(&Answer::no(Why::Unauthorized));
        }
        match (request.method.as_str(), path) {
            ("GET", "/v1/functions") => ok(self.functions()),
            ("POST", "/v1/calls") => self.call(&request.body),
            (_, "/healthz" | "/v1/functions" | "/v1/calls") => not_here(405),
            _ => not_here(404),
        }
    }

    fn functions(&self) -> Value {
        let closed = self.company.closed();
        let list: Vec<Value> = FUNCTIONS
            .iter()
            .map(|function| {
                let shut = closed.filter(|_| function.placement != Placement::Local);
                let mut one = json!({
                    "id": function.id,
                    "version": function.version,
                    "placement": function.placement.as_str(),
                    "available": shut.is_none(),
                });
                if let (Some(object), Some(why)) = (one.as_object_mut(), shut) {
                    object.insert("reason".to_owned(), why.as_str().into());
                }
                one
            })
            .collect();
        json!({ "functions": list })
    }

    fn call(&self, body: &[u8]) -> Response {
        let started = self.clock.now_ms();
        if self.at_work.fetch_add(1, Ordering::SeqCst) >= MOST_CALLS {
            self.at_work.fetch_sub(1, Ordering::SeqCst);
            return Response::of(&Answer::no(Why::Busy));
        }
        let _seat = Seat(&self.at_work);
        let (function, answer, tries) = self.answered(body);
        self.log.write(&Line::Call {
            function: function.map_or("unknown", |f| f.id),
            version: function.map_or(0, |f| f.version),
            outcome: answer.outcome(),
            ms: self.clock.now_ms().saturating_sub(started),
            tries,
        });
        Response::of(&answer)
    }

    fn answered(&self, body: &[u8]) -> (Option<&'static Function>, Answer, u32) {
        let Some(call) = read_call(body) else {
            return (None, Answer::no(Why::Malformed), 0);
        };
        let found = FUNCTIONS
            .iter()
            .find(|f| f.id == call.function && f.version == call.version);
        let Some(function) = found else {
            return (None, Answer::no(Why::UnknownFunction), 0);
        };
        let context = Context {
            company: &self.company,
            request_id: &call.request_id,
        };
        let (answer, tries) = (function.run)(&context, &call.input);
        (Some(function), answer, tries)
    }
}

struct Seat<'a>(&'a AtomicUsize);

impl Drop for Seat<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

fn ok(body: Value) -> Response {
    Response {
        status: 200,
        body: body.to_string(),
    }
}

fn not_here(status: u16) -> Response {
    Response {
        status,
        body: r#"{"ok":false,"why":"malformed","again":"no"}"#.to_owned(),
    }
}

/// Exactly the four members of a call, as the company's door takes them.
fn read_call(body: &[u8]) -> Option<Call> {
    if !is_sparse(body) {
        return None;
    }
    let Ok(Value::Object(mut object)) = serde_json::from_slice(body) else {
        return None;
    };
    if object.len() != 4 {
        return None;
    }
    let text = |value: Value| match value {
        Value::String(text) => Some(text),
        _ => None,
    };
    let request_id = text(object.remove("requestId")?).filter(|id| is_request_id(id))?;
    let function = text(object.remove("fn")?).filter(|id| (1..=64).contains(&id.len()))?;
    let version = object.remove("version")?.as_u64().filter(|v| *v > 0)?;
    let input = object.remove("input")?;
    Some(Call {
        request_id,
        function,
        version,
        input,
    })
}

/// Whether the body is safe to parse: each tiny object costs the parser hundreds of bytes, so a body of the allowed size
/// but full of them would take more memory than the whole program has.
fn is_sparse(body: &[u8]) -> bool {
    let (mut marks, mut in_string, mut escaped) = (0, false, false);
    for byte in body {
        match byte {
            _ if escaped => escaped = false,
            b'\\' if in_string => escaped = true,
            b'"' => in_string = !in_string,
            b',' | b'{' | b'[' if !in_string => marks += 1,
            _ => {}
        }
    }
    marks <= MOST_MARKS
}

/// `^[A-Za-z0-9_-]{8,64}$`
fn is_request_id(id: &str) -> bool {
    (8..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}
