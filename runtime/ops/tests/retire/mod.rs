//! How a test retires a server's generation: through the diagram, as Rust Ops will (W-256), never through a door that
//! grows the generation outside it.

use uwu_ops::{AllocationId, Authorities, Authority, AuthorityMoved, Event};

/// Retires the server's generation the one way the diagram does while the server stays the company's: a handover asked
/// for, then cancelled before intake freezes, which issues the next generation and leaves the server managed. The
/// authority it reaches; a server that does not move so panics with what the journal answered.
pub fn retire<A: Authorities>(store: &mut A, server: &AllocationId) -> Authority {
    let Ok(Some(before)) = store.authority(server) else {
        panic!("{server:?} is not in the journal");
    };
    let asked = store.move_authority(server, before.revision, Event::RequestHandover);
    let Ok(AuthorityMoved::Moved(requested)) = asked else {
        panic!("asking for {server:?}: {asked:?}");
    };
    let cancelled = store.move_authority(server, requested.revision, Event::Cancel);
    let Ok(AuthorityMoved::Moved(after)) = cancelled else {
        panic!("cancelling {server:?}: {cancelled:?}");
    };
    after
}
