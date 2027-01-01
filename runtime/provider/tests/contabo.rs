//! Contabo's API as the gateway speaks to it: what each request says, as which user, and what each answer means.

#![allow(clippy::unwrap_used, clippy::expect_used)]

mod contabo_api;

use std::io::{BufRead, BufReader, Write as _};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::thread;

use contabo_api::{account, instance, list, Api};
use serde_json::{json, Value};
use uwu_protocol::Proxy;
use uwu_provider::contabo::{Account, Accounts, Contabo, Places};
use uwu_provider::limits::Terms;
use uwu_provider::servers::{Named, NewServer, Ordered, Provider, Server, Trouble, Wipe};
use uwu_provider::wire::Status;
use uwu_provider::Day;

// What the adapter asks for, word by word: the method, the address and its query.
const IMAGES: &str = "GET /v1/compute/images?standardImage=true&name=ubuntu-24.04&page=1&size=100";
const ORDER: &str = "POST /v1/compute/instances";
const ALL: &str = "GET /v1/compute/instances?page=1&size=100";
const NAMED: &str = "GET /v1/compute/instances?displayName=uwu-prod-1&page=1&size=10";
const ONE: &str = "GET /v1/compute/instances/42";
const CANCEL: &str = "POST /v1/compute/instances/42/cancel";
const WIPE: &str = "PUT /v1/compute/instances/42";
// The id a wipe carries, so that it can be found again in the provider's history.
const REQUEST: &str = "5f3b0c1e-9a57-4d0e-8c55-2f6d9d0f1a11";

/// What the orders of these tests ask for.
fn terms() -> Terms {
    Terms {
        product: "V153".to_owned(),
        region: "EU".to_owned(),
        monthly_cents: 600,
    }
}

/// One image as the provider lists it, its own or one that the customer uploaded.
fn image(id: &str, name: &str, is_standard: bool) -> Value {
    json!({ "imageId": id, "name": name, "standardImage": is_standard })
}

/// An API that lists the system's one image.
fn api() -> Api {
    let api = Api::new();
    let others = [
        image("image-0", "ubuntu-24.04-plesk", true),
        image("image-2", "ubuntu-24.04", false),
    ];
    let [plesk, own] = others;
    api.says(
        IMAGES,
        200,
        &list(3, &[plesk, image("image-1", "ubuntu-24.04", true), own]),
    );
    api
}

/// One order, signed in first as the gate does it.
fn order(api: &Api) -> Result<Ordered, Trouble> {
    let new = NewServer {
        name: "uwu-prod-1",
        terms: &terms(),
        first_boot: "#cloud-config\n{}",
    };
    api.contabo.order(api.contabo.orderer().unwrap(), &new)
}

/// One end, signed in first as the gate does it.
fn cancel(api: &Api, id: &str) -> Result<Day, Trouble> {
    api.contabo.cancel(api.contabo.ender().unwrap(), id)
}

/// One wipe of server 42, signed in first as the gate does it.
fn wipe(api: &Api) -> Result<(), Trouble> {
    let wipe = Wipe {
        server: "42",
        request: REQUEST,
        first_boot: "#cloud-config\n{}",
    };
    api.contabo.wipe(api.contabo.wiper().unwrap(), &wipe)
}

/// The provider said no.
fn is_refused<T>(answer: &Result<T, Trouble>) -> bool {
    matches!(answer, Err(Trouble::Refused(_)))
}

/// Nobody can say what the provider did.
fn is_lost<T: std::fmt::Debug>(answer: &Result<T, Trouble>) -> bool {
    matches!(answer, Err(Trouble::Lost(_)))
}

/// The shape the provider asks of a request's id.
fn is_uuid_4(id: &str) -> bool {
    let is_part = |part: &str, length| part.len() == length && part.bytes().all(|b| b.is_ascii_hexdigit());
    let parts: Vec<&str> = id.split('-').collect();
    parts.len() == 5
        && [8, 4, 4, 4, 12]
            .iter()
            .zip(&parts)
            .all(|(length, part)| is_part(part, *length))
        && parts[2].starts_with('4')
        && parts[3].starts_with(['8', '9', 'a', 'b'])
}

#[test]
fn orders_one_month_of_a_server_with_the_standard_system_and_nothing_beside() {
    let api = api();
    api.says(ORDER, 201, &json!({ "data": [instance(42, "uwu-prod-1")] }));
    let taken = Ordered {
        server: "42".to_owned(),
        as_asked: true,
    };
    assert_eq!(order(&api), Ok(taken));

    let heard = api.heard();
    let said: Vec<(&str, &str)> = heard.iter().map(|h| (h.what.as_str(), h.who.as_str())).collect();
    assert_eq!(said, [(IMAGES, "reader"), (ORDER, "orderer")]);
    let body: Value = serde_json::from_str(&heard[1].body).unwrap();
    let asked = json!({
        "productId": "V153", "region": "EU", "period": 1, "displayName": "uwu-prod-1",
        "imageId": "image-1", "defaultUser": "admin", "userData": "#cloud-config\n{}",
    });
    assert_eq!(body, asked);
    assert!(heard.iter().all(|h| is_uuid_4(&h.request_id)));
    assert_ne!(heard[0].request_id, heard[1].request_id);
}

#[test]
fn signs_in_with_the_four_values_of_one_user_each_written_as_a_form_takes_it() {
    let api = api();
    api.says(ALL, 200, &list(0, &[]));
    assert_eq!(api.contabo.servers(), Ok(vec![]));
    let form = "grant_type=password&client_id=INT-1&client_secret=a%2Bb%26c&username=reader&password=p";
    let [sign_in] = &api.sign_ins()[..] else {
        panic!("{:?}", api.sign_ins());
    };
    assert!(sign_in.starts_with(form), "{sign_in}");
    assert!(sign_in.ends_with("%C3%A4%25s"), "{sign_in}");
}

#[test]
fn says_when_the_server_that_was_ordered_is_not_the_one_that_was_asked_for() {
    let another = [
        ("productId", json!("V154")),
        ("region", json!("US-east")),
        ("imageId", json!("image-9")),
        ("addOns", json!([{ "id": 1431, "quantity": 1 }])),
        ("productId", Value::Null),
        ("addOns", Value::Null),
    ];
    for (field, value) in another {
        let api = api();
        let mut created = instance(42, "uwu-prod-1");
        created[field] = value.clone();
        api.says(ORDER, 201, &json!({ "data": [created] }));
        let taken = Ordered {
            server: "42".to_owned(),
            as_asked: false,
        };
        assert_eq!(order(&api), Ok(taken), "{field} {value}");
    }
}

#[test]
fn calls_an_order_refused_only_where_the_provider_certainly_did_not_take_it() {
    for status in [400, 401, 403, 404] {
        let api = api();
        api.says(ORDER, status, &json!({ "statusCode": status, "message": "no" }));
        let answer = order(&api);
        assert!(is_refused(&answer), "{status}: {answer:?}");
        assert!(answer.unwrap_err().words().contains(&format!("HTTP {status}: no")));
    }
    for status in [302, 402, 408, 409, 422, 429, 500, 502, 503] {
        let api = api();
        api.says(ORDER, status, &json!({ "message": "no" }));
        let answer = order(&api);
        assert!(is_lost(&answer), "{status}: {answer:?}");
    }
    let unread = [
        "",
        "{}",
        r#"{"data":[]}"#,
        r#"{"data":[{"instanceId":"42"}]}"#,
        r#"{"data":[{"instanceId":42},{"instanceId":43}]}"#,
    ];
    for body in unread {
        let api = api();
        api.says_text(ORDER, 201, body);
        let answer = order(&api);
        assert!(is_lost(&answer), "{body}: {answer:?}");
    }
}

#[test]
fn is_ready_for_no_server_when_it_cannot_sign_in_or_does_not_know_the_system() {
    let own = || image("image-1", "ubuntu-24.04", true);
    let images = [
        list(0, &[]),
        list(2, &[own(), own()]),
        list(101, &[own()]),
        list(1, &[image("image-1", "ubuntu-24.04", false)]),
        list(1, &[image("image-1", "Ubuntu-24.04", true)]),
    ];
    for listed in images {
        let api = Api::new();
        api.says(IMAGES, 200, &listed);
        assert!(is_refused(&api.contabo.orderer()), "{listed}");
        assert!(is_refused(&api.contabo.wiper()), "{listed}");
        assert_eq!(api.heard().len(), 2);
    }
    let api = api();
    api.says(IMAGES, 500, &json!({}));
    assert!(is_refused(&api.contabo.orderer()) && is_refused(&api.contabo.wiper()));
    api.says("POST /sign-in", 400, &json!({ "error": "invalid_grant" }));
    assert!(is_refused(&api.contabo.orderer()) && is_refused(&api.contabo.wiper()));
    assert!(is_refused(&api.contabo.ender()));
    assert!(api.heard().iter().all(|heard| heard.what == IMAGES));
}

#[test]
fn finds_a_server_by_its_whole_name_only() {
    let ask = |answer: &Value| {
        let api = Api::new();
        api.says(NAMED, 200, answer);
        api.contabo.named("uwu-prod-1")
    };
    let longer = instance(41, "uwu-prod-11");
    let own = instance(42, "uwu-prod-1");
    assert_eq!(ask(&list(0, &[])), Ok(Named::Nothing));
    assert_eq!(ask(&list(1, std::slice::from_ref(&longer))), Ok(Named::Nothing));
    let found = ask(&list(2, &[longer, own.clone()]));
    assert!(
        matches!(&found, Ok(Named::One(server)) if server.id == "42"),
        "{found:?}"
    );
    assert_eq!(
        ask(&list(2, &[own.clone(), instance(43, "uwu-prod-1")])),
        Ok(Named::Several)
    );
    assert_eq!(ask(&list(11, &[own])), Ok(Named::Several));
    assert!(ask(&json!({ "data": [] })).is_err());
}

/// Contabo words a 404 as "no results were found", so a search may end in one and the whole list then decides.
#[test]
fn a_search_that_found_nothing_is_believed_once_the_whole_list_says_the_same() {
    let ask = |status: u16, servers: &Value| {
        let api = Api::new();
        api.says(
            NAMED,
            404,
            &json!({ "statusCode": 404, "message": "no results were found" }),
        );
        api.says("GET /v1/compute/instances?page=1&size=100", status, servers);
        api.contabo.named("uwu-prod-1")
    };
    let another = instance(41, "uwu-prod-11");
    assert_eq!(ask(200, &list(1, std::slice::from_ref(&another))), Ok(Named::Nothing));
    let found = ask(200, &list(2, &[another.clone(), instance(42, "uwu-prod-1")]));
    assert!(
        matches!(&found, Ok(Named::One(server)) if server.id == "42"),
        "{found:?}"
    );
    assert!(ask(200, &list(2, &[another])).is_err());
    assert!(ask(404, &json!({})).is_err());
}

#[test]
fn says_whether_the_system_a_server_gets_is_listed_once() {
    assert_eq!(api().contabo.has_system(), Ok(true));
    let own = image("image-1", "ubuntu-24.04", true);
    let api = Api::new();
    for listed in [list(0, &[]), list(2, &[own.clone(), own])] {
        api.says(IMAGES, 200, &listed);
        assert_eq!(api.contabo.has_system(), Ok(false), "{listed}");
    }
    api.says(IMAGES, 500, &json!({}));
    assert!(api.contabo.has_system().is_err());
}

#[test]
fn reads_a_server_whole() {
    let api = Api::new();
    let mut ended = instance(42, "uwu-prod-1");
    ended["cancelDate"] = json!("2027-01-30");
    api.says(ONE, 200, &json!({ "data": [ended] }));
    let server = Server {
        id: "42".to_owned(),
        name: "uwu-prod-1".to_owned(),
        status: Status::Running,
        ipv4: Some(Ipv4Addr::new(192, 0, 2, 7)),
        ends_on: Day::parse("2027-01-30"),
        product: Some("V153".to_owned()),
        region: Some("EU".to_owned()),
        has_add_ons: false,
    };
    assert_eq!(api.contabo.server("42"), Ok(Some(server)));
    assert_eq!(api.heard()[0].who, "reader");
}

#[test]
fn knows_each_word_a_server_stands_at() {
    let words = [
        ("provisioning", Status::Provisioning),
        ("installing", Status::Provisioning),
        ("manual_provisioning", Status::Provisioning),
        ("reset_password", Status::Provisioning),
        ("running", Status::Running),
        ("stopped", Status::Stopped),
        ("pending_payment", Status::NeedsAction),
        ("verification_required", Status::NeedsAction),
        ("rescue", Status::NeedsAction),
        ("error", Status::Failed),
        ("product_not_available", Status::Failed),
        ("uninstalled", Status::Failed),
        ("other", Status::Unknown),
        ("a word of tomorrow", Status::Unknown),
    ];
    for (word, status) in words {
        let api = Api::new();
        let mut server = instance(42, "uwu-prod-1");
        server["status"] = json!(word);
        api.says(ONE, 200, &json!({ "data": [server] }));
        assert_eq!(api.contabo.server("42").unwrap().unwrap().status, status, "{word}");
    }
}

#[test]
fn says_a_server_is_gone_only_on_the_providers_own_word() {
    let api = Api::new();
    assert_eq!(api.contabo.server("42"), Ok(None));
    for (status, body) in [
        (500, json!({})),
        (403, json!({})),
        (200, json!({ "data": [] })),
        (200, json!({ "data": [instance(43, "uwu-prod-1")] })),
    ] {
        api.says(ONE, status, &body);
        assert!(api.contabo.server("42").is_err(), "{status} {body}");
    }
}

#[test]
fn reads_no_day_it_does_not_understand() {
    for (day, is_read) in [(json!(""), true), (json!("soon"), false), (json!("2027-02-30"), false)] {
        let api = Api::new();
        let mut server = instance(42, "uwu-prod-1");
        server["cancelDate"] = day.clone();
        api.says(ONE, 200, &json!({ "data": [server] }));
        assert_eq!(api.contabo.server("42").is_ok(), is_read, "{day}");
    }
}

#[test]
fn lists_every_server_or_none_of_them() {
    let page = |page| format!("GET /v1/compute/instances?page={page}&size=100");
    let api = Api::new();
    api.says(&page(1), 200, &list(3, &[instance(1, "a"), instance(2, "b")]));
    api.says(&page(2), 200, &list(3, &[instance(3, "c")]));
    let ids: Vec<String> = api
        .contabo
        .servers()
        .unwrap()
        .into_iter()
        .map(|server| server.id)
        .collect();
    assert_eq!(ids, ["1", "2", "3"]);

    // the count and the list say different things, a server is told of twice, or a page is not answered
    for second in [list(4, &[instance(3, "c")]), list(3, &[]), list(3, &[instance(2, "b")])] {
        api.says(&page(2), 200, &second);
        assert!(api.contabo.servers().is_err(), "{second}");
    }
    api.says(&page(2), 500, &json!({}));
    assert!(api.contabo.servers().is_err());
}

#[test]
fn ends_a_servers_contract_and_reads_the_day_it_ends_on() {
    let answer = |data: Value| json!({ "data": data });
    let api = Api::new();
    api.says(
        CANCEL,
        201,
        &answer(json!([{ "instanceId": 42, "cancelDate": "2027-01-30T00:00:00.000Z" }])),
    );
    assert_eq!(cancel(&api, "42"), Ok(Day::parse("2027-01-30").unwrap()));
    let heard = api.heard();
    assert_eq!((heard[0].who.as_str(), heard[0].body.as_str()), ("orderer", "{}"));

    for unread in [
        json!([{ "instanceId": 42 }]),
        json!([{ "instanceId": 42, "cancelDate": null }]),
        json!([{ "instanceId": 42, "cancelDate": "soon" }]),
        json!([{ "instanceId": 43, "cancelDate": "2027-01-30" }]),
        json!([]),
    ] {
        api.says(CANCEL, 201, &answer(unread.clone()));
        assert!(is_lost(&cancel(&api, "42")), "{unread}");
    }
    api.says(CANCEL, 409, &json!({}));
    assert!(is_lost(&cancel(&api, "42")));
    api.says(CANCEL, 403, &json!({}));
    assert!(is_refused(&cancel(&api, "42")));
}

#[test]
fn wipes_a_server_as_the_user_for_it_under_the_name_it_was_given() {
    let api = api();
    api.says(WIPE, 200, &json!({ "data": [{ "instanceId": 42 }] }));
    assert_eq!(wipe(&api), Ok(()));
    let heard = api.heard();
    let put = heard.last().unwrap();
    assert_eq!(
        (put.what.as_str(), put.who.as_str(), put.request_id.as_str()),
        (WIPE, "wiper", REQUEST)
    );
    let body: Value = serde_json::from_str(&put.body).unwrap();
    let asked = json!({ "imageId": "image-1", "defaultUser": "admin", "userData": "#cloud-config\n{}" });
    assert_eq!(body, asked);

    api.says(WIPE, 200, &json!({ "data": [{ "instanceId": 43 }] }));
    assert!(is_lost(&wipe(&api)));
}

#[test]
fn wipes_nothing_without_a_user_for_it() {
    let api = Api::of(Accounts {
        orderer: Some(account("orderer")),
        ..Accounts::only_reading(account("reader"))
    });
    assert!(is_refused(&api.contabo.wiper()));
    assert!(api.heard().is_empty() && api.sign_ins().is_empty());
}

#[test]
fn finds_a_wipe_in_the_servers_history_by_both_its_names() {
    let history = format!("GET /v1/compute/instances/audits?instanceId=42&requestId={REQUEST}&page=1&size=10");
    let change =
        |server: u64, request: &str| json!({ "instanceId": server, "requestId": request, "action": "UPDATED" });
    let ask = |answer: &Value| {
        let api = Api::new();
        api.says(&history, 200, answer);
        api.contabo.was_wiped("42", REQUEST)
    };
    assert_eq!(ask(&list(1, &[change(42, REQUEST)])), Ok(true));
    assert_eq!(ask(&list(0, &[])), Ok(false));
    assert_eq!(ask(&list(2, &[change(43, REQUEST), change(42, "another")])), Ok(false));
    assert!(ask(&list(11, &[change(42, REQUEST)])).is_err());
}

#[test]
fn asks_nothing_about_what_is_not_an_id() {
    let api = Api::new();
    let no_ids = ["", "4 2", "42/cancel", "..", "42?x=1", "12345678901234567890"];
    assert!(no_ids.iter().all(|id| is_refused(&api.contabo.server(id))));
    assert!(api.sign_ins().is_empty());
    assert!(no_ids.iter().all(|id| is_refused(&cancel(&api, id))));
    assert!(api.heard().is_empty());
}

#[test]
fn takes_an_account_only_whole_and_never_prints_it() {
    let whole = json!({ "clientId": "a", "clientSecret": "b", "user": "c", "password": "d" });
    let parse = |file: &Value| Account::parse(file.to_string().as_bytes());
    assert_eq!(format!("{:?}", parse(&whole).unwrap()), "Account(..)");
    for field in ["clientId", "clientSecret", "user", "password"] {
        let mut file = whole.clone();
        file[field] = json!(" ");
        assert!(parse(&file).is_none(), "{field}");
        file.as_object_mut().unwrap().remove(field);
        assert!(parse(&file).is_none(), "{field}");
    }
    let mut more = whole;
    more["host"] = json!("elsewhere");
    assert!(parse(&more).is_none());
}

#[test]
fn a_program_that_only_looks_holds_no_user_that_orders_or_wipes() {
    let api = Api::of(Accounts::only_reading(account("reader")));
    assert!(is_refused(&api.contabo.ender()));
    assert!(is_refused(&api.contabo.orderer()) && is_refused(&api.contabo.wiper()));
    assert!(api.heard().is_empty() && api.sign_ins().is_empty());
}

#[test]
fn leaves_the_machine_only_through_the_way_out_it_was_given() {
    let way_out = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = way_out.local_addr().unwrap();
    let asked = thread::spawn(move || {
        let (mut stream, _) = way_out.accept().unwrap();
        // to its empty line: closing on words nobody read takes the answer back
        let head: Vec<String> = BufReader::new(&stream)
            .lines()
            .map_while(Result::ok)
            .take_while(|line| !line.is_empty())
            .collect();
        let _ = stream.write_all(b"HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n");
        head.first().cloned().unwrap_or_default()
    });
    let places = Places {
        sign_in: "https://sign-in.invalid/token".to_owned(),
        api: "https://api.invalid".to_owned(),
    };
    let accounts = Accounts {
        orderer: Some(account("orderer")),
        ..Accounts::only_reading(account("reader"))
    };
    let contabo = Contabo::at(
        places,
        accounts,
        Some(Proxy::new(&format!("http://{address}")).unwrap()),
    );
    assert!(is_refused(&contabo.ender()));
    // ends the wait of a way out that nobody took
    drop(TcpStream::connect(address));
    assert_eq!(asked.join().unwrap(), "CONNECT sign-in.invalid:443 HTTP/1.1");
}
