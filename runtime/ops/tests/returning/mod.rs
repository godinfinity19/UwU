//! How a test brings a server to the wait for its reinstall, and past it: through the diagram, with the owner's asks
//! and the product's reports, as they do it (ADR-197 to ADR-201, ADR-209, ADR-221).
#![allow(
    dead_code,
    reason = "each test file that brings servers back uses its own part of the way"
)]

use uwu_ops::{
    AllocationId, Authority, AuthorityMoved, CommandKind, Event, Export, Fact, Holder, Intent, Journal, MemoryJournal,
    ProviderRef, ReportWritten, Reservation, Settle,
};

use crate::persons::Persons;

const DRAINED: Event = Event::Drained {
    unknown_effects: 0,
    export: Export::Waived,
};

/// A managed server handed to its customer, whose owner then approved its return: the authority it stands at.
pub fn approve_return(journal: &mut MemoryJournal, server: &AllocationId) -> Authority {
    let mut at = moved(journal, server, Event::RequestHandover);
    report(journal, server, at, Fact::IntakeFrozen);
    at = moved(journal, server, Event::IntakeFrozen);
    report(
        journal,
        server,
        at,
        Fact::Drained {
            unknown_effects: 0,
            export: Export::Waived,
        },
    );
    for event in [DRAINED, Event::AccessRevoked, Event::CustomerHostVerified] {
        moved(journal, server, event);
    }
    moved(journal, server, Event::ApproveRestore)
}

/// A server new to the journal, handed to its customer and on its way back, whose reinstall the provider took: its
/// rebuild has begun.
pub fn rebuild_begun(journal: &mut MemoryJournal, server: &AllocationId) -> Authority {
    journal.adopt(server);
    let approved = approve_return(journal, server);
    let reinstall = Intent {
        allocation: server.clone(),
        generation: approved.generation,
        kind: CommandKind::Reinstall,
        attempt: 1,
    };
    let ticket = match journal.reserve(&reinstall, &Holder("ops-a".into()), 60_000) {
        Ok(Reservation::Reserved(ticket)) => ticket,
        other => panic!("{reinstall:?}: {other:?}"),
    };
    assert_eq!(
        journal.settle(ticket, Settle::Accepted(ProviderRef("9002".into()))),
        Ok(true)
    );
    moved(journal, server, Event::ReinstallSubmitted)
}

/// The server moved on by `event`, from where it stands, by whoever's move it is: a server that does not move panics with the journal's answer.
pub fn moved<A: Persons>(store: &mut A, server: &AllocationId, event: Event) -> Authority {
    let Ok(Some(before)) = store.authority(server) else {
        panic!("{server:?} is not in the journal");
    };
    match store.moved_by_its_own(server, before.revision, event) {
        Ok(AuthorityMoved::Moved(after)) => after,
        other => panic!("{event:?} for {server:?} at {before:?}: {other:?}"),
    }
}

fn report(journal: &mut MemoryJournal, server: &AllocationId, at: Authority, fact: Fact) {
    assert_eq!(
        journal.report(server, at.revision, fact),
        ReportWritten::Written,
        "{fact:?} for {server:?}"
    );
}
