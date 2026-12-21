//! The journal's contract (`tests/contract`), the work list's (`tests/desires`) and who holds each server
//! (`tests/authorities`) on the memory journal, the dry run's and the simulation's.

#[macro_use]
mod authorities;
#[macro_use]
mod contract;
#[macro_use]
mod desires;

use authorities::AuthoritiesBench;
use contract::Bench;
use desires::DesiresBench;
use uwu_ops::{
    AllocationId, At, DatabaseCode, DesireWritten, DesiredState, Generation, ManualClock, MemoryJournal, OnJournal,
};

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

/// The memory journal with allocations named in the order they are adopted.
struct MemoryServers {
    journal: MemoryJournal,
    adopted: u32,
}

impl DesiresBench for MemoryServers {
    type Store = MemoryJournal;

    fn store(&mut self) -> &mut MemoryJournal {
        &mut self.journal
    }

    fn adopt(&mut self) -> AllocationId {
        self.adopted += 1;
        let allocation = AllocationId(format!("server-{:03}", self.adopted));
        self.journal.adopt(&allocation);
        allocation
    }

    fn stranger(&mut self) -> AllocationId {
        AllocationId("server-not-adopted".into())
    }

    fn desire(&mut self, allocation: &AllocationId, seen: Generation, state: DesiredState) -> DesireWritten {
        self.journal.desire(allocation, seen, state)
    }

    fn advance(&mut self, allocation: &AllocationId, seen: Generation) -> Option<Generation> {
        self.journal.advance(allocation, seen)
    }
}

fn memory_servers() -> MemoryServers {
    MemoryServers {
        journal: MemoryJournal::new(ManualClock::starting_at(1_000_000)),
        adopted: 0,
    }
}

desires_contract!(memory_servers());

impl AuthoritiesBench for MemoryServers {
    type Store = MemoryJournal;

    fn store(&mut self) -> &mut MemoryJournal {
        &mut self.journal
    }

    fn adopt(&mut self) -> AllocationId {
        DesiresBench::adopt(self)
    }

    fn stranger(&mut self) -> AllocationId {
        DesiresBench::stranger(self)
    }

    fn advance(&mut self, allocation: &AllocationId, seen: Generation) -> Option<Generation> {
        self.journal.advance(allocation, seen)
    }
}

authorities_contract!(memory_servers());

/// A database's code is kept only as SQLSTATE spells it, five digits and capital letters: it is the one piece of the
/// database's own answer a log line carries.
#[test]
fn keeps_a_databases_code_only_as_sqlstate_spells_it() {
    for text in ["40001", "57P01", "XX000", "HV00R"] {
        let kept = DatabaseCode::new(text).map(|code| code.as_str().to_owned());
        assert_eq!(kept.as_deref(), Some(text));
    }
    for text in [
        "",
        "4000",
        "400011",
        "4000a",
        "40 01",
        "4000\n",
        "٤٠٠٠١",
        "40001 host=db",
    ] {
        assert_eq!(DatabaseCode::new(text), None, "{text:?}");
    }
}
