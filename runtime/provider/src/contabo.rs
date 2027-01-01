//! Contabo behind the gateway's port (ADR-081, ADR-249), over its API, version 1.
//!
//! An OAuth password grant signs one of the company's three users in for each operation: orders are rare, and a token
//! kept is a token that can leak. A server is ordered for one month at a time, the shortest contract there is, and is
//! cancelled at the earliest day the contract allows, which the API's own answer names.
//!
//! Built from Contabo's reference, not yet against a live account (ISSUES `W-31`).

mod account;
mod answers;
mod line;

use std::collections::HashSet;

use serde_json::{json, Value};
use uwu_protocol::Proxy;

pub use account::{Account, Accounts};
pub use line::Places;

use crate::servers::{Named, NewServer, Ordered, Provider, Server, Trouble, Wipe};
use crate::Day;
use answers::{Change, Created, Ended, Image, Installed, Instance, List, Only};
use line::{Failure, Line, SignedIn, Write};

/// The system a new server is ordered with, which the agent is built for.
pub const SYSTEM_IMAGE: &str = "ubuntu-24.04";

const INSTANCES: &str = "/v1/compute/instances";
const HISTORY: &str = "/v1/compute/instances/audits";
const IMAGES: &str = "/v1/compute/images";

const CONTRACT_MONTHS: u8 = 1;
/// The image's ordinary user: nobody is handed a server as root.
const DEFAULT_USER: &str = "admin";
/// The page of a search that looks for one thing.
const SEARCH_PAGE: usize = 10;
/// The page of a list that is read whole.
const LIST_PAGE: usize = 100;
/// More servers than the company will have for years; past it the list is not read as whole.
const MOST_PAGES: usize = 10;
/// Contabo's ids are 64-bit integers; anything else never reaches an address.
const ID_MOST_DIGITS: usize = 19;

pub struct Contabo {
    accounts: Accounts,
    line: Line,
}

impl Contabo {
    /// Contabo as it answers the world, reached through `proxy` where the program may leave its machine only so.
    pub fn new(accounts: Accounts, proxy: Option<Proxy>) -> Self {
        Contabo::at(Places::default(), accounts, proxy)
    }

    pub fn at(places: Places, accounts: Accounts, proxy: Option<Proxy>) -> Self {
        Contabo {
            accounts,
            line: Line::new(places, proxy),
        }
    }

    fn reader(&self) -> Result<SignedIn, Trouble> {
        self.line.sign_in(&self.accounts.reader)
    }

    /// Signs in the user a change is made as. A program that holds no such user changes nothing.
    fn writer(&self, account: Option<&Account>) -> Result<SignedIn, Trouble> {
        let account = account.ok_or_else(|| Trouble::Refused("no user is held here for this change".to_owned()))?;
        self.line.sign_in(account)
    }

    /// The first page of a search whose filters are Contabo's word: what it holds is compared by the caller. None when
    /// there is more than the page.
    fn search<T: serde::de::DeserializeOwned>(
        &self,
        who: &SignedIn,
        path: &str,
        filters: &[(&str, &str)],
        size: usize,
    ) -> Result<Option<Vec<T>>, Failure> {
        let size = size.to_string();
        let mut query = filters.to_vec();
        query.extend([("page", "1"), ("size", size.as_str())]);
        let list: List<T> = self.line.read(who, path, &query)?;
        Ok((list.pagination.total_elements <= list.data.len()).then_some(list.data))
    }

    /// Contabo's own images under the very name of the system every server gets: one, while its list is as we know it.
    fn system_images(&self) -> Result<Vec<Image>, Trouble> {
        let filters = [("standardImage", "true"), ("name", SYSTEM_IMAGE)];
        let listed = self
            .search(&self.reader()?, IMAGES, &filters, LIST_PAGE)
            .map_err(|failure| Trouble::Refused(format!("reading the images: {failure}")))?;
        let mut images: Vec<Image> = listed.unwrap_or_default();
        images.retain(|image| image.standard_image && image.name == SYSTEM_IMAGE);
        Ok(images)
    }

    /// The id a server is installed by: Contabo names its images' ids nowhere but in its list.
    fn system_image(&self) -> Result<String, Trouble> {
        let mut images = self.system_images()?;
        match images.pop() {
            Some(image) if images.is_empty() => Ok(image.image_id),
            _ => Err(Trouble::Refused(format!(
                "not exactly one standard image is named {SYSTEM_IMAGE}"
            ))),
        }
    }
}

/// The user that orders, signed in, and the system its server will be installed with.
pub struct Orderer {
    who: SignedIn,
    image: String,
}

/// The user that ends servers, signed in.
pub struct Ender(SignedIn);

/// The user that wipes servers, signed in, and the system the wiped one will be installed with.
pub struct Wiper {
    who: SignedIn,
    image: String,
}

impl Provider for Contabo {
    type Orderer = Orderer;
    type Ender = Ender;
    type Wiper = Wiper;

    fn orderer(&self) -> Result<Orderer, Trouble> {
        let who = self.writer(self.accounts.orderer.as_ref())?;
        let image = self.system_image()?;
        Ok(Orderer { who, image })
    }

    fn ender(&self) -> Result<Ender, Trouble> {
        self.writer(self.accounts.orderer.as_ref()).map(Ender)
    }

    fn wiper(&self) -> Result<Wiper, Trouble> {
        let who = self.writer(self.accounts.wiper.as_ref())?;
        let image = self.system_image()?;
        Ok(Wiper { who, image })
    }

    fn has_system(&self) -> Result<bool, Trouble> {
        self.system_images().map(|images| images.len() == 1)
    }

    fn named(&self, name: &str) -> Result<Named, Trouble> {
        let listed = self.search::<Instance>(&self.reader()?, INSTANCES, &[("displayName", name)], SEARCH_PAGE);
        let mut found: Vec<Server> = match listed {
            Ok(Some(page)) => page.into_iter().map(Server::from).collect(),
            Ok(None) => return Ok(Named::Several),
            // Contabo's number for "no results were found": believed once the whole list, which has a count, agrees
            Err(Failure::Status(404, _)) => self.servers()?,
            Err(failure) => return Err(failure.into()),
        };
        // the filter is a match and not the name itself
        found.retain(|server| server.name == name);
        Ok(match (found.pop(), found.is_empty()) {
            (None, _) => Named::Nothing,
            (Some(only), true) => Named::One(only),
            (Some(_), false) => Named::Several,
        })
    }

    fn server(&self, id: &str) -> Result<Option<Server>, Trouble> {
        let path = at(id, "")?;
        let answer: Result<Only<Instance>, Failure> = self.line.read(&self.reader()?, &path, &[]);
        match answer {
            Ok(answer) => own(answer, id, |instance| instance.instance_id).map(|instance| Some(instance.into())),
            Err(Failure::Status(404, _)) => Ok(None),
            Err(failure) => Err(failure.into()),
        }
    }

    fn servers(&self) -> Result<Vec<Server>, Trouble> {
        let who = self.reader()?;
        let mut servers: Vec<Server> = Vec::new();
        for page in 1..=MOST_PAGES {
            let query = [("page", &*page.to_string()), ("size", &*LIST_PAGE.to_string())];
            let list: List<Instance> = self.line.read(&who, INSTANCES, &query)?;
            let is_last = list.data.is_empty();
            servers.extend(list.data.into_iter().map(Server::from));
            if servers.len() == list.pagination.total_elements && are_different(&servers) {
                return Ok(servers);
            }
            if is_last || servers.len() >= list.pagination.total_elements {
                break;
            }
        }
        Err(Trouble::Lost(
            "the list of servers does not add up to its own count".to_owned(),
        ))
    }

    fn order(&self, Orderer { who, image }: Orderer, server: &NewServer<'_>) -> Result<Ordered, Trouble> {
        let mut body = installed_with(&image, server.first_boot);
        body["productId"] = json!(server.terms.product);
        body["region"] = json!(server.terms.region);
        body["period"] = json!(CONTRACT_MONTHS);
        body["displayName"] = json!(server.name);
        let write = Write::Post { path: INSTANCES, body };
        let answer: Only<Created> = self.line.write(&who, write)?;
        let created = answer
            .into_one()
            .ok_or_else(|| Trouble::Lost("an order was answered without its server".to_owned()))?;
        Ok(created.into_ordered(&server.terms.product, &server.terms.region, &image))
    }

    fn cancel(&self, Ender(who): Ender, id: &str) -> Result<Day, Trouble> {
        let path = at(id, "/cancel")?;
        // no date is asked for: the contract ends at the earliest day it allows
        let write = Write::Post {
            path: &path,
            body: json!({}),
        };
        let answer: Only<Ended> = self.line.write(&who, write)?;
        own(answer, id, |ended| ended.instance_id).map(|ended| ended.cancel_date)
    }

    fn wipe(&self, Wiper { who, image }: Wiper, wipe: &Wipe<'_>) -> Result<(), Trouble> {
        let path = at(wipe.server, "")?;
        let write = Write::Put {
            path: &path,
            body: installed_with(&image, wipe.first_boot),
            request: wipe.request,
        };
        let answer: Only<Installed> = self.line.write(&who, write)?;
        own(answer, wipe.server, |installed| installed.instance_id).map(drop)
    }

    fn was_wiped(&self, id: &str, request: &str) -> Result<bool, Trouble> {
        let filters = [("instanceId", id), ("requestId", request)];
        let changes: Vec<Change> = self
            .search(&self.reader()?, HISTORY, &filters, SEARCH_PAGE)?
            .ok_or_else(|| Trouble::Lost("the history of one request is longer than a page".to_owned()))?;
        let is_this = |change: &Change| change.instance_id.to_string() == id && change.request_id == request;
        Ok(changes.iter().any(is_this))
    }
}

/// What a server is installed with, ordered or wiped.
fn installed_with(image: &str, first_boot: &str) -> Value {
    json!({ "imageId": image, "defaultUser": DEFAULT_USER, "userData": first_boot })
}

/// The address of one server, or of what is done to it.
fn at(id: &str, what: &str) -> Result<String, Trouble> {
    let is_id = !id.is_empty() && id.len() <= ID_MOST_DIGITS && id.bytes().all(|byte| byte.is_ascii_digit());
    is_id
        .then(|| format!("{INSTANCES}/{id}{what}"))
        .ok_or_else(|| Trouble::Refused("not an id of a server here".to_owned()))
}

/// The one thing an answer holds, when it is about the server that was asked about.
fn own<T>(answer: Only<T>, id: &str, of: impl Fn(&T) -> u64) -> Result<T, Trouble> {
    answer
        .into_one()
        .filter(|one| of(one).to_string() == id)
        .ok_or_else(|| Trouble::Lost("the answer names another server, or none".to_owned()))
}

fn are_different(servers: &[Server]) -> bool {
    let ids: HashSet<&str> = servers.iter().map(|server| server.id.as_str()).collect();
    ids.len() == servers.len()
}
