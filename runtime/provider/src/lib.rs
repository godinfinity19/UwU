//! The gateway that holds the hosting provider's keys (ADR-249). Rust Ops asks, the database counts, and this program
//! checks each command again for itself before anything is ordered, ended or wiped, so that no break-in of one of them
//! is enough to spend the company's money or to take a customer's server away.

pub mod contabo;
mod day;
pub mod first_boot;
pub mod gate;
pub mod journal;
pub mod ledger;
pub mod limits;
pub mod log;
mod request_id;
pub mod servers;
pub mod wire;

pub use day::Day;
