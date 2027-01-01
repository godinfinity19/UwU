//! What Contabo's API answers, by its reference (version 1.0.0, read 30 December 2026). Whatever is not as the
//! reference says is an answer that could not be read, never a guess.

use std::net::Ipv4Addr;

use serde::{Deserialize, Deserializer};

use crate::servers::{Ordered, Server};
use crate::wire::Status;
use crate::Day;

/// Contabo's day is a date, or a moment that begins with one.
const DAY_MAX: usize = 40;

/// What a sign-in brings back. It is good for the one operation that follows.
#[derive(Deserialize)]
pub struct Token {
    pub access_token: String,
}

/// A page of a list, with the number of things the whole list has.
#[derive(Deserialize)]
pub struct List<T> {
    pub data: Vec<T>,
    #[serde(rename = "_pagination")]
    pub pagination: Pagination,
}

/// Contabo's own count of a list, which is how we know that we have read all of it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pagination {
    pub total_elements: usize,
}

/// An answer about one thing, which the API wraps in a list of one.
#[derive(Deserialize)]
pub struct Only<T> {
    data: Vec<T>,
}

impl<T> Only<T> {
    /// The one thing, or none when there is not exactly one: an answer about two servers is no answer about ours.
    pub fn into_one(self) -> Option<T> {
        let mut data = self.data.into_iter();
        data.next().filter(|_| data.next().is_none())
    }
}

/// A server as Contabo describes it. Only what we use is read.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Instance {
    pub instance_id: u64,
    #[serde(default)]
    display_name: Option<String>,
    status: String,
    #[serde(default)]
    ip_config: Option<IpConfig>,
    #[serde(default, deserialize_with = "optional_day")]
    cancel_date: Option<Day>,
    #[serde(default)]
    product_id: Option<String>,
    #[serde(default)]
    region: Option<String>,
    #[serde(default)]
    add_ons: Option<Vec<AddOn>>,
}

/// The addresses of a server. Contabo keeps the old kind and the new kind apart, and we use the old one.
#[derive(Deserialize)]
struct IpConfig {
    #[serde(default)]
    v4: Option<IpV4>,
}

/// The server's address on the internet, once it has one.
#[derive(Deserialize)]
struct IpV4 {
    #[serde(default)]
    ip: Option<String>,
}

/// Only that there is one matters: it costs money of its own.
#[derive(Deserialize)]
struct AddOn {}

/// Puts Contabo's description into the gate's own words, so that no other part of the gateway has to know Contabo's.
impl From<Instance> for Server {
    fn from(instance: Instance) -> Server {
        let ip = instance.ip_config.and_then(|ip| ip.v4).and_then(|v4| v4.ip);
        Server {
            id: instance.instance_id.to_string(),
            name: instance.display_name.unwrap_or_default(),
            status: status(&instance.status),
            // a server has no address until it is made, which the API may say with an empty one
            ipv4: ip.and_then(|ip| ip.parse::<Ipv4Addr>().ok()),
            ends_on: instance.cancel_date,
            product: instance.product_id,
            region: instance.region,
            has_add_ons: is_any(instance.add_ons.as_deref()),
        }
    }
}

/// Add-ons that were not said count as there: a server is as asked only when the provider says so.
fn is_any(add_ons: Option<&[AddOn]>) -> bool {
    add_ons.is_none_or(|add_ons| !add_ons.is_empty())
}

/// Contabo's many words for how a server is doing, brought down to our six. A word that is new to us reads as
/// unknown.
fn status(word: &str) -> Status {
    match word {
        "provisioning" | "installing" | "manual_provisioning" | "reset_password" => Status::Provisioning,
        "running" => Status::Running,
        "stopped" => Status::Stopped,
        "pending_payment" | "verification_required" | "rescue" => Status::NeedsAction,
        "error" | "product_not_available" | "uninstalled" => Status::Failed,
        _ => Status::Unknown,
    }
}

/// A new server, as the order's own answer describes it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Created {
    instance_id: u64,
    #[serde(default)]
    product_id: Option<String>,
    #[serde(default)]
    region: Option<String>,
    #[serde(default)]
    image_id: Option<String>,
    #[serde(default)]
    add_ons: Option<Vec<AddOn>>,
}

impl Created {
    /// Whether the server that was made is the one we asked for, by Contabo's own answer. One that is not stops
    /// further orders until a person looked.
    pub fn into_ordered(self, product: &str, region: &str, image: &str) -> Ordered {
        Ordered {
            server: self.instance_id.to_string(),
            as_asked: self.product_id.as_deref() == Some(product)
                && self.region.as_deref() == Some(region)
                && self.image_id.as_deref() == Some(image)
                && !is_any(self.add_ons.as_deref()),
        }
    }
}

/// The answer to an end: which server, and the last day it is ours.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ended {
    pub instance_id: u64,
    #[serde(deserialize_with = "day")]
    pub cancel_date: Day,
}

/// The answer to a wipe: the server it was done to.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    pub instance_id: u64,
}

/// One line of the account's history: which request changed which server.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub instance_id: u64,
    pub request_id: String,
}

/// One system from Contabo's list. A standard one is Contabo's own and not somebody's upload.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Image {
    pub image_id: String,
    pub name: String,
    pub standard_image: bool,
}

/// What an answer that is not a yes says of itself.
#[derive(Deserialize)]
pub struct Problem {
    #[serde(default)]
    pub message: Option<String>,
}

/// A day that has to be there, as in the answer to an end.
fn day<'de, D: Deserializer<'de>>(text: D) -> Result<Day, D::Error> {
    let text = String::deserialize(text)?;
    read_day(&text).ok_or_else(|| serde::de::Error::custom("not a day"))
}

/// No day at all is said with null or with nothing between the quotes.
fn optional_day<'de, D: Deserializer<'de>>(text: D) -> Result<Option<Day>, D::Error> {
    match Option::<String>::deserialize(text)?.filter(|text| !text.is_empty()) {
        Some(text) => read_day(&text)
            .map(Some)
            .ok_or_else(|| serde::de::Error::custom("not a day")),
        None => Ok(None),
    }
}

/// The day at the beginning of Contabo's text. Anything longer than a moment is not read as one.
fn read_day(text: &str) -> Option<Day> {
    (text.len() <= DAY_MAX).then(|| Day::beginning(text)).flatten()
}
