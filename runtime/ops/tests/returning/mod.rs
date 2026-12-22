//! How a test brings a server to the wait for its reinstall: through the diagram, with the owner's asks and the
//! product's reports, as Rust Ops and the product will (ADR-197 to ADR-201, ADR-209).

use uwu_ops::{
    AllocationId, Authorities, Authority, AuthorityMoved, Event, Export, Fact, MemoryJournal, ReportWritten,
};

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

/// The server moved on by `event`, from where it stands: a server that does not move panics with the journal's answer.
pub fn moved<A: Authorities>(store: &mut A, server: &AllocationId, event: Event) -> Authority {
    let Ok(Some(before)) = store.authority(server) else {
        panic!("{server:?} is not in the journal");
    };
    match store.move_authority(server, before.revision, event) {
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
