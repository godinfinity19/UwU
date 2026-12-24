//! How a test makes a move of a server's authority as whoever it belongs to (ADR-221): Rust Ops its own through its port,
//! and a person theirs through a door of their own, which the port never opens for them.

use uwu_ops::{AllocationId, Authorities, AuthorityMoved, Event, JournalFault, MemoryJournal};

/// A journal that people reach as well as Rust Ops.
pub trait Persons: Authorities {
    /// A move of a person's, as their own door makes it from the revision they were shown.
    fn person_moves(&mut self, allocation: &AllocationId, seen: u64, event: Event) -> AuthorityMoved;

    /// The move made by whoever's it is where the server stands.
    #[allow(
        dead_code,
        reason = "a test file that only retires a generation makes a person's moves alone"
    )]
    fn moved_by_its_own(
        &mut self,
        allocation: &AllocationId,
        seen: u64,
        event: Event,
    ) -> Result<AuthorityMoved, JournalFault> {
        match self.authority(allocation)? {
            Some(at) if event.is_a_persons(at.stage) => Ok(self.person_moves(allocation, seen, event)),
            _ => self.move_authority(allocation, seen, event),
        }
    }
}

impl Persons for MemoryJournal {
    fn person_moves(&mut self, allocation: &AllocationId, seen: u64, event: Event) -> AuthorityMoved {
        MemoryJournal::person_moves(self, allocation, seen, event)
    }
}
