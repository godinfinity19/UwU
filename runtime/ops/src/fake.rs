//! A provider that runs nowhere, with the faults a real one has: the dry run's and the simulation's. It orders what it
//! is told to, even a second server for one allocation, so a test can see the mistake the controller must never make.

use crate::memory::ManualClock;
use crate::provider::{Answer, Lookup, Provider, ProviderRef, Unreachable};
use crate::state::{AllocationId, CommandKind, Generation, Intent, ServerStatus};

/// SplitMix64: std only, and the same numbers for the same seed on every machine, so a failing seed replays.
#[derive(Clone, Debug)]
pub struct SplitMix64(u64);

impl SplitMix64 {
    pub fn new(seed: u64) -> Self {
        SplitMix64(seed)
    }

    pub fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// A number in `0..n`; 0 when `n` is 0.
    pub fn below(&mut self, n: u64) -> u64 {
        if n == 0 {
            0
        } else {
            self.next_u64() % n
        }
    }

    /// True `per_mille` times in a thousand.
    pub fn chance(&mut self, per_mille: u32) -> bool {
        self.below(1_000) < u64::from(per_mille)
    }
}

/// How often each fault happens, in a thousand calls.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Faults {
    /// The request never reached the provider, and no answer came: nothing happened.
    pub lost_before: u32,
    /// Of those, the ones that left all the same, so nobody can ever say that they never did.
    pub silent: u32,
    /// The provider did it, and the answer was lost on the way back.
    pub lost_after: u32,
    /// The request never left for the provider: what stands before it turned it down.
    pub turned_down: u32,
    pub refused: u32,
    pub unreachable: u32,
    /// The call took `slow_ms`, long enough to outlive a lease.
    pub slow: u32,
    pub slow_ms: u64,
    /// The provider took the order, and its lookup shows the server only `late_ms` later.
    pub late: u32,
    pub late_ms: u64,
}

#[derive(Clone, Debug)]
struct FakeServer {
    reference: ProviderRef,
    allocation: AllocationId,
    seen_from_ms: u64,
    ready_at_ms: u64,
    ends_at_ms: Option<u64>,
    held: bool,
}

#[derive(Debug)]
pub struct FakeProvider {
    clock: ManualClock,
    rng: SplitMix64,
    faults: Faults,
    /// How long an ordered server provisions.
    settle_ms: u64,
    /// How long a cancelled server runs on before it is gone: at a real provider, to the end of its paid month.
    runs_on_ms: u64,
    account_held: bool,
    servers: Vec<FakeServer>,
    /// The commands it took, in order.
    taken: Vec<(Intent, ProviderRef)>,
    /// The commands it refused.
    refused: Vec<Intent>,
    /// The commands that left and that nobody can ever say more of.
    silent: Vec<Intent>,
}

impl FakeProvider {
    /// A cancelled server runs on for `settle_ms` too, unless `running_on_for` says otherwise.
    pub fn new(clock: ManualClock, seed: u64, faults: Faults, settle_ms: u64) -> Self {
        FakeProvider {
            clock,
            rng: SplitMix64::new(seed),
            faults,
            settle_ms,
            runs_on_ms: settle_ms,
            account_held: false,
            servers: Vec::new(),
            taken: Vec::new(),
            refused: Vec::new(),
            silent: Vec::new(),
        }
    }

    /// A cancelled server runs on for `ms` before it is gone, as Contabo's runs to the end of its paid month (`W-231`).
    pub fn running_on_for(mut self, ms: u64) -> Self {
        self.runs_on_ms = ms;
        self
    }

    pub fn set_faults(&mut self, faults: Faults) {
        self.faults = faults;
    }

    /// The provider waits on the account (a payment, an identity check): what it orders now waits with it.
    pub fn hold_account(&mut self, held: bool) {
        self.account_held = held;
        if !held {
            self.servers.iter_mut().for_each(|s| s.held = false);
        }
    }

    /// Servers the provider ever ordered for an allocation: more than one is a second order.
    pub fn orders(&self, allocation: &AllocationId) -> usize {
        self.servers.iter().filter(|s| s.allocation == *allocation).count()
    }

    /// Servers that run or provision for an allocation now, not ended.
    pub fn live(&self, allocation: &AllocationId) -> usize {
        let now = self.clock.now_ms();
        self.servers
            .iter()
            .filter(|s| s.allocation == *allocation && s.ends_at_ms.is_none_or(|end| end > now))
            .count()
    }

    /// Servers ordered for an allocation that nothing ends, shown yet or not: for an ended allocation, one is a server
    /// that runs, and is paid for, on.
    pub fn unending(&self, allocation: &AllocationId) -> usize {
        self.servers
            .iter()
            .filter(|s| s.allocation == *allocation && s.ends_at_ms.is_none())
            .count()
    }

    /// The generations whose reinstall the provider did for an allocation, in order: a generation named twice is a
    /// server wiped twice.
    pub fn reinstalls(&self, allocation: &AllocationId) -> Vec<Generation> {
        self.taken
            .iter()
            .filter(|(intent, _)| intent.kind == CommandKind::Reinstall && intent.allocation == *allocation)
            .map(|(intent, _)| intent.generation)
            .collect()
    }

    fn apply(&mut self, intent: &Intent) -> Option<ProviderRef> {
        let reference = self.carry_out(intent)?;
        self.taken.push((intent.clone(), reference.clone()));
        Some(reference)
    }

    fn carry_out(&mut self, intent: &Intent) -> Option<ProviderRef> {
        let now = self.clock.now_ms();
        match intent.kind {
            CommandKind::Create => {
                let reference = ProviderRef(format!("fake-{}", self.servers.len() + 1));
                let late = if self.rng.chance(self.faults.late) {
                    self.faults.late_ms
                } else {
                    0
                };
                self.servers.push(FakeServer {
                    reference: reference.clone(),
                    allocation: intent.allocation.clone(),
                    seen_from_ms: now.saturating_add(late),
                    ready_at_ms: now.saturating_add(self.settle_ms),
                    ends_at_ms: None,
                    held: self.account_held,
                });
                Some(reference)
            }
            CommandKind::Cancel => {
                let ends = now.saturating_add(self.runs_on_ms);
                let server = self
                    .servers
                    .iter_mut()
                    .find(|s| s.allocation == intent.allocation && s.ends_at_ms.is_none())?;
                server.ends_at_ms = Some(ends);
                Some(server.reference.clone())
            }
            CommandKind::Reinstall => {
                let settled = now.saturating_add(self.settle_ms);
                let server = self
                    .servers
                    .iter_mut()
                    .find(|s| s.allocation == intent.allocation && s.ends_at_ms.is_none())?;
                server.ready_at_ms = settled;
                Some(server.reference.clone())
            }
        }
    }
}

impl Provider for FakeProvider {
    fn lookup(&mut self, allocation: &AllocationId) -> Result<Lookup, Unreachable> {
        if self.rng.chance(self.faults.unreachable) {
            return Err(Unreachable);
        }
        let now = self.clock.now_ms();
        let found = self
            .servers
            .iter()
            .rfind(|s| s.allocation == *allocation && s.seen_from_ms <= now);
        Ok(match found {
            None => Lookup::Nothing,
            Some(server) if server.ends_at_ms.is_some_and(|end| end <= now) => Lookup::Gone,
            Some(server) => Lookup::Server {
                reference: server.reference.clone(),
                // cancelled, a server keeps its status and names its end, as Contabo's does
                status: if server.held {
                    ServerStatus::NeedsAction
                } else if now < server.ready_at_ms {
                    ServerStatus::Provisioning
                } else {
                    ServerStatus::Running
                },
                ending: server.ends_at_ms.is_some(),
            },
        })
    }

    fn send(&mut self, intent: &Intent) -> Answer {
        if self.rng.chance(self.faults.turned_down) {
            return Answer::TurnedDown("ceiling".into());
        }
        if self.rng.chance(self.faults.lost_before) {
            if self.rng.chance(self.faults.silent) {
                self.silent.push(intent.clone());
            }
            return Answer::Lost;
        }
        let refuses = self.rng.chance(self.faults.refused);
        // nothing to cancel or reinstall: a real provider answers not found
        let Some(reference) = (!refuses).then(|| self.apply(intent)).flatten() else {
            self.refused.push(intent.clone());
            return Answer::Refused;
        };
        if self.rng.chance(self.faults.slow) {
            self.clock.advance(self.faults.slow_ms);
        }
        if self.rng.chance(self.faults.lost_after) {
            return Answer::Lost;
        }
        Answer::Accepted(reference)
    }

    /// It keeps every command it took or refused, so one it does not name never reached it, but for the ones it is
    /// silent on.
    fn outcome(&mut self, command: &Intent) -> Result<Answer, Unreachable> {
        if self.rng.chance(self.faults.unreachable) {
            return Err(Unreachable);
        }
        if self.silent.contains(command) {
            return Ok(Answer::Lost);
        }
        let taken = self.taken.iter().find(|(intent, _)| intent == command);
        Ok(match taken {
            Some((_, reference)) => Answer::Accepted(reference.clone()),
            None if self.refused.contains(command) => Answer::Refused,
            None => Answer::TurnedDown("never-sent".into()),
        })
    }
}
