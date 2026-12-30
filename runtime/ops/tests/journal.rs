//! The journal's contract (`tests/contract`), the work list's (`tests/desires`), who holds each server
//! (`tests/authorities`) and what each is to run (`tests/releases`) on the memory journal, the dry run's and the
//! simulation's.

#[macro_use]
mod authorities;
#[macro_use]
mod contract;
#[macro_use]
mod desires;
mod persons;
#[macro_use]
mod releases;
mod retire;

use authorities::AuthoritiesBench;
use contract::Bench;
use desires::DesiresBench;
use releases::ReleasesBench;
use uwu_ops::{
    AllocationId, At, DatabaseCode, DesireWritten, DesiredState, Fact, Generation, HostSeen, ManualClock,
    MemoryJournal, Offered, OnJournal, ProviderRef, ReleaseEnded, ReportWritten, Ticket,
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

    fn pass(&mut self, ms: u64) {
        self.clock.advance(ms);
    }

    fn now(&mut self) -> At<OnJournal> {
        At::from_ms(self.clock.now_ms())
    }

    /// The memory journal keeps no receipts.
    fn answered(&mut self, _: Ticket, _: Option<&ProviderRef>) {}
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

    fn report(&mut self, allocation: &AllocationId, seen: u64, fact: Fact) -> ReportWritten {
        self.journal.report(allocation, seen, fact)
    }

    fn host_asks(&mut self, allocation: &AllocationId) -> HostSeen {
        self.journal
            .host_asks(allocation)
            .unwrap_or_else(|| panic!("{allocation:?} is not in the journal"))
    }

    /// The memory journal keeps no receipts.
    fn answered(&mut self, _: Ticket, _: Option<&ProviderRef>) {}
}

authorities_contract!(memory_servers());

impl ReleasesBench for MemoryServers {
    fn release_ends(&mut self, allocation: &AllocationId, sequence: u64, ended: ReleaseEnded) {
        assert!(
            self.journal.release_ends(allocation, sequence, ended),
            "release {sequence}"
        );
    }

    fn offers(&mut self, allocation: &AllocationId, sequence: u64) -> Offered {
        let offered = self.journal.offers(allocation, sequence);
        offered.unwrap_or_else(|| panic!("no release {sequence}"))
    }
}

releases_contract!(memory_servers());

/// The doors answer `unknown` to it (`app/src/test/sql/ops-releases.test.ts`), as to the one after.
#[test]
fn hears_nothing_of_a_release_from_before_its_servers_disk_was_emptied() {
    let mut bench = memory_servers();
    let server = AuthoritiesBench::adopt(&mut bench);
    let before = releases::issued(&mut bench, &server, Generation(1));
    authorities::rebuild_begun(&mut bench, &server);
    assert!(!bench.journal.release_ends(&server, before, ReleaseEnded::Healthy));
}

#[test]
fn puts_off_only_a_release_it_still_offers() {
    let mut bench = memory_servers();
    let server = AuthoritiesBench::adopt(&mut bench);
    let passed = releases::issued(&mut bench, &server, Generation(1));
    retire::retire(&mut bench.journal, &server);
    assert!(!bench.journal.release_ends(&server, passed, ReleaseEnded::CustomerBusy));
    assert!(bench.journal.release_ends(&server, passed, ReleaseEnded::Stuck));
}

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
