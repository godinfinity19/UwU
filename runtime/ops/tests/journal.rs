//! The journal's contract (`tests/contract`) on the memory journal, the dry run's and the simulation's.

#[macro_use]
mod contract;

use contract::Bench;
use uwu_ops::{AllocationId, At, Generation, ManualClock, MemoryJournal, OnJournal};

struct Memory {
    journal: MemoryJournal,
    clock: ManualClock,
}

fn memory() -> Memory {
    let clock = ManualClock::starting_at(1_000_000);
    let mut journal = MemoryJournal::new(clock.clone());
    journal.adopt(&AllocationId("server-1".into()));
    Memory { journal, clock }
}

impl Bench for Memory {
    type Journal = MemoryJournal;

    fn journal(&mut self) -> &mut MemoryJournal {
        &mut self.journal
    }

    fn server(&self) -> AllocationId {
        AllocationId("server-1".into())
    }

    fn advance(&mut self, seen: Generation) -> Option<Generation> {
        let server = self.server();
        self.journal.advance(&server, seen)
    }

    fn pass(&mut self, ms: u64) {
        self.clock.advance(ms);
    }

    fn now(&mut self) -> At<OnJournal> {
        At::from_ms(self.clock.now_ms())
    }
}

journal_contract!(memory());
