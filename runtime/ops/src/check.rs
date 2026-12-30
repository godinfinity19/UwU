//! The check of a rebuilt server (ADR-220, `NewVisionRust/MASTER-PLAN.md` §6, steps 5 and 6). The provider took the
//! reinstall, which says nothing of the machine: a provider may still show the old one running. Two that cannot speak
//! for each other must agree that a new one stands. The journal heard the system the reinstall installed, by the token
//! nothing else was given, and holds no host let in before it; and the provider says that it runs one server for the
//! allocation, which nothing ends. Then the server is verified, its new host is let in and says that the release it was
//! given is healthy, when it was given one, and the server is restored, paused until its owner resumes it.
//!
//! The evidence is waited for, never guessed, and a server that shows none in time goes to a person: wiping it again
//! could wipe a host that was only slow. A provider that does not answer is never evidence that a rebuild failed.

use crate::authority::{Event, Stage};
use crate::clock::{At, OnController};
use crate::journal::{Authorities, AuthorityMoved, Handover, HostSeen, Rebuild, Rebuilds};
use crate::provider::{Lookup, Provider};
use crate::reconcile::{Controller, Step};
use crate::restore::{ask, RestoreStep};
use crate::state::ServerStatus;

/// How long a server may stand at a stage of its rebuild with no sign of its new host. Installing a system takes a
/// provider minutes, and the first boot tries again at least every ten minutes for as long as Ubuntu's archive or the
/// product is down (`runtime/provider/src/first_boot/script.rs`); the rest is room for a provider that is slow. A
/// person's word that the server goes on begins it again.
const HOST_SHOWS_WITHIN_MS: u64 = 3 * 3_600_000;

/// One step of the check of a server its list read as `listed`, at a stage of its rebuild. The provider is asked one
/// question, and only once the new host was heard.
pub(crate) fn check<S, P>(
    listed: &Handover,
    store: &mut S,
    provider: &mut P,
    me: &Controller,
    now: At<OnController>,
) -> RestoreStep
where
    S: Authorities + Rebuilds,
    P: Provider,
{
    let Rebuild { host, stood_ms } = match store.rebuild(&listed.allocation) {
        Ok(Some(rebuild)) => rebuild,
        Ok(None) => return RestoreStep::Reinstall(Step::Unadopted),
        Err(fault) => return RestoreStep::Reinstall(Step::JournalDown(fault)),
    };
    let is_late = stood_ms >= HOST_SHOWS_WITHIN_MS;
    let again = now.after(me.policy.first_wait_ms);
    match (listed.authority.stage, host) {
        (Stage::Rebuilding, HostSeen::Heard) => match provider.lookup(&listed.allocation) {
            Ok(found) if runs_one(&found) => ask(listed, store, Event::ReinstallVerified),
            Ok(_) if is_late => ask(listed, store, Event::RebuildFailed),
            Ok(_) => RestoreStep::HostUnready { until: again },
            Err(_) => RestoreStep::Reinstall(Step::ProviderDown { retry_at: again }),
        },
        (Stage::Verifying, HostSeen::LetIn) => match ask(listed, store, Event::Restored) {
            RestoreStep::Asked(_, AuthorityMoved::Unapplied) if is_late => ask(listed, store, Event::RestoreFailed),
            RestoreStep::Asked(_, AuthorityMoved::Unapplied) => RestoreStep::HostUnseen,
            step => step,
        },
        (Stage::Rebuilding, _) if is_late => ask(listed, store, Event::RebuildFailed),
        (Stage::Verifying, _) if is_late => ask(listed, store, Event::RestoreFailed),
        _ => RestoreStep::HostUnseen,
    }
}

/// Whether the provider runs one server for the allocation, and names no day it ends on.
fn runs_one(found: &Lookup) -> bool {
    matches!(
        found,
        Lookup::Server {
            status: ServerStatus::Running,
            ending: false,
            ..
        }
    )
}
