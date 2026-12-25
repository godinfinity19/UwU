//! Vault Runtime: the functions a customer's server may call. It is a consumer of functions and nothing else: it has
//! no administrative door, runs no command and holds no key of ours. One function of each placement is compiled in
//! (`functions`), the company's door is reached only for the two that need it (`company`), and what calls it on the
//! customer's side is a small listener of its own (`http`, `service`).

pub mod answer;
pub mod company;
pub mod config;
pub mod functions;
pub mod http;
pub mod log;
pub mod secret;
pub mod service;
