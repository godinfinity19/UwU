//! What the gateway needs of a hosting provider. An adapter speaks one provider's API and decides nothing: which
//! server, on which terms and whether at all are the gate's.

use std::net::Ipv4Addr;

use crate::limits::Terms;
use crate::log::hidden;
use crate::wire::Status;
use crate::Day;

/// A server as the provider has it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Server {
    pub id: String,
    /// The name it was ordered under.
    pub name: String,
    pub status: Status,
    pub ipv4: Option<Ipv4Addr>,
    /// The day it ends, once it was cancelled.
    pub ends_on: Option<Day>,
    pub product: Option<String>,
    pub region: Option<String>,
    /// Whether it holds something that is paid for beside it.
    pub has_add_ons: bool,
}

impl Server {
    /// Whether this is what was ordered on `terms`. What the provider does not say is not as asked.
    pub fn is_on(&self, terms: &Terms) -> bool {
        self.product.as_ref() == Some(&terms.product)
            && self.region.as_ref() == Some(&terms.region)
            && !self.has_add_ons
    }
}

/// What stands under one name. A provider lets two servers have it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Named {
    Nothing,
    One(Server),
    Several,
}

/// A server ordered for one month, prepared for the agent.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NewServer<'a> {
    pub name: &'a str,
    pub terms: &'a Terms,
    pub first_boot: &'a str,
}

/// A server wiped and prepared again.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Wipe<'a> {
    pub server: &'a str,
    /// The provider keeps this name of the request, so it can be asked later whether it came.
    pub request: &'a str,
    pub first_boot: &'a str,
}

/// What the provider says right after an order: the server's id, and whether it is the one we asked for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ordered {
    pub server: String,
    /// Whether the provider's answer says the very product, region and system that were asked for, and nothing more.
    pub as_asked: bool,
}

/// Why the provider did not do as asked, in words for the log alone.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Trouble {
    /// Nothing happened, for certain.
    Refused(String),
    /// It may have happened.
    Lost(String),
}

impl Trouble {
    /// The reason as anybody may read it: every log, mail and terminal takes it from here.
    pub fn words(&self) -> String {
        match self {
            Trouble::Refused(words) | Trouble::Lost(words) => hidden(words),
        }
    }
}

/// A hosting provider as the gate uses it. A change takes two calls: the first signs in the user the change is made as
/// and reads whatever it needs, the second makes it. What goes wrong in the first has changed nothing, and the gate
/// writes in its record only what it is about to send.
pub trait Provider: Send + Sync {
    /// Ready to order a server.
    type Orderer;
    /// Ready to end one.
    type Ender;
    /// Ready to wipe one.
    type Wiper;

    /// Signs in the user that orders, and finds the system the new server gets.
    fn orderer(&self) -> Result<Self::Orderer, Trouble>;

    /// Signs in the user that ends contracts.
    fn ender(&self) -> Result<Self::Ender, Trouble>;

    /// Signs in the user that wipes, and finds the system the server starts again with.
    fn wiper(&self) -> Result<Self::Wiper, Trouble>;

    /// Whether the one system every server of ours is installed with is there to be had.
    fn has_system(&self) -> Result<bool, Trouble>;

    /// What stands under `name`.
    fn named(&self, name: &str) -> Result<Named, Trouble>;

    /// The server of this id, none when the provider has it no more.
    fn server(&self, id: &str) -> Result<Option<Server>, Trouble>;

    /// Every server on the account, whole or not at all.
    fn servers(&self) -> Result<Vec<Server>, Trouble>;

    /// Orders one server for a month.
    fn order(&self, orderer: Self::Orderer, server: &NewServer<'_>) -> Result<Ordered, Trouble>;

    /// Ends a server at the close of the time that is paid, and answers that day.
    fn cancel(&self, ender: Self::Ender, id: &str) -> Result<Day, Trouble>;

    /// Installs a server anew, over everything on it.
    fn wipe(&self, wiper: Self::Wiper, wipe: &Wipe<'_>) -> Result<(), Trouble>;

    /// Whether a wipe of this request's name reached the server.
    fn was_wiped(&self, id: &str, request: &str) -> Result<bool, Trouble>;
}
