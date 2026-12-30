//! Deterministic simulation of servers on their way back to the company (ADR-209, ADR-220), beside the one of orders
//! (`simulation.rs`): two controllers whose clocks are seconds to hours off, owners who approve a return, call it off
//! and approve it again, a door that gives each reinstall one receipt, new hosts that boot soon, hours late or never,
//! and everything between them that can lose, delay or repeat a word. All of it is drawn from one seed and then a calm
//! stretch, and a failing seed replays.
//!
//! Safety, at the moment the provider wipes a server: its owner's approval stands, under that very generation, and the
//! provider wiped it under that generation never before. After every round a server its customer holds was never wiped,
//! one being rebuilt was wiped once, and one whose rebuild was verified, or that is back, runs the host that wipe
//! installed. Liveness, after the calm: every return is back and paused, was called off, or waits on a person for one
//! of three reasons, each true: its attempts were refused, the door passed its reinstall on and the provider's record
//! never named it, or its new host did not boot within its three hours.

mod persons;
mod returning;

use std::cell::RefCell;
use std::ops::ControlFlow;
use std::rc::Rc;

use returning::approve_return;
use uwu_ops::{
    restore, AllocationId, Answer, At, Authorities, Authority, AuthorityMoved, CommandKind, Controller, Cursor, Event,
    Handover, Handovers, Holder, HostSeen, Intent, Journal, JournalFault, Lookup, ManualClock, MemoryJournal,
    OnController, OnJournal, Outcome, Policy, Provider, ProviderRef, Rebuild, Rebuilds, Reservation, RestoreStep,
    Restorer, ServerStatus, Settle, Snapshot, SplitMix64, Stage, Step, Ticket, Unanswered, Unreachable, Written,
};

const SEEDS: u64 = 400;
const CHAOS_ROUNDS: usize = 120;
/// Eleven hours a minute apart: the questions about one reinstall come at most a quarter hour apart, and a new host has
/// three hours at each stage of its rebuild.
const CALM_ROUNDS: usize = 660;
const SERVERS: usize = 3;
const CONTROLLERS: usize = 2;
const MINUTE_MS: u64 = 60_000;
const LEASE_MS: u64 = 120_000;
const POLICY: Policy = Policy {
    max_attempts: 3,
    max_orders: 2,
    first_wait_ms: MINUTE_MS,
    longest_wait_ms: 60 * MINUTE_MS,
    shows_within_ms: 60 * MINUTE_MS,
};
const SKEWS_MS: [i64; 5] = [0, 2_000, -2_000, 900_000, -10_800_000];

/// In a thousand: something else lands between two of a controller's calls, and a controller dies before its write.
const RACES: u32 = 100;
const DEATHS: u32 = 60;
/// In a thousand commands to the door: one that never arrives, one that arrives after its sender gave up, one whose
/// answer is lost on the way back, and one that outlives its sender's lease.
const NEVER_ARRIVES: u32 = 80;
const ARRIVES_LATE: u32 = 120;
const ANSWER_LOST: u32 = 80;
const SLOW: u32 = 40;
/// In a thousand commands the door passes on: refused by the provider, and lost between the two before anything moved.
const REFUSED: u32 = 750;
const LOST_BEYOND: u32 = 60;
const UNREACHABLE: u32 = 100;
/// In a thousand reinstalls taken, one whose record shows up later.
const RECORD_BEHIND: u32 = 300;
/// In a thousand reinstalls taken, one whose new host never boots, and one whose host boots hours late; the others boot
/// within the hour.
const NEVER_BOOTS: u32 = 60;
const BOOTS_LATE: u32 = 60;
/// How long a new host has to show itself (`check.rs`).
const HOST_SHOWS_WITHIN_MS: u64 = 180 * MINUTE_MS;
/// In a thousand questions about a server whose new host booted, one the provider answers from before it did.
const STATUS_BEHIND: u32 = 300;

type Shared<T> = Rc<RefCell<T>>;

#[derive(Clone, Debug, Default)]
struct Seen {
    wipes: u32,
    receipts_refused: u32,
    late: u32,
    never_sent: u32,
    found: u32,
    not_yet: u32,
    deaths: u32,
    rivals: u32,
    called_off: u32,
    called_off_too_late: u32,
    unready: u32,
    restored: u32,
    no_host: u32,
    with_customer: u32,
    attempts_spent: u32,
    unknown: u32,
}

/// The gateway's door and the provider behind it, as `ops_dispatch_once` and `runtime/provider/src/gate` answer.
struct Door {
    clock: ManualClock,
    journal: Shared<MemoryJournal>,
    rng: SplitMix64,
    calm: bool,
    /// The commands the door passed on, one receipt each.
    receipts: Vec<Intent>,
    /// The reinstalls the provider took, and when its record shows each.
    taken: Vec<(Intent, u64)>,
    /// Commands whose sender gave up on them, and when each arrives.
    on_the_way: Vec<(u64, Intent)>,
    /// The hosts the reinstalls installed, when each boots after its wipe, and whether it was let in.
    hosts: Vec<Host>,
    seen: Seen,
}

/// The system one reinstall installed: from its boot on it asks to be let in, with the token that reinstall carried.
struct Host {
    server: AllocationId,
    boots_after_ms: Option<u64>,
    boots_at: Option<u64>,
    told: Option<HostSeen>,
}

impl Door {
    fn chance(&mut self, per_mille: u32) -> bool {
        !self.calm && self.rng.chance(per_mille)
    }

    fn authority(&self, server: &AllocationId) -> Authority {
        match self.journal.borrow_mut().authority(server) {
            Ok(Some(authority)) => authority,
            other => panic!("{server:?}: {other:?}"),
        }
    }

    /// Whether the journal holds this very command open, and whether its answer is already written off as unknown.
    fn open(&self, command: &Intent) -> Option<(bool, bool)> {
        let Ok(Some(snapshot)) = self.journal.borrow_mut().read(&command.allocation) else {
            panic!("{command:?} is about a server the journal does not hold");
        };
        let open = snapshot.open.filter(|open| open.intent == *command)?;
        Some((open.unknown, open.leased_until > snapshot.as_of))
    }

    /// Whatever arrives by now, though nobody waits for its answer: a late command, and a new host's word.
    fn let_the_late_in(&mut self) {
        let now = self.clock.now_ms();
        for host in &mut self.hosts {
            if host.boots_at.is_some_and(|boots| boots <= now) {
                host.told = self.journal.borrow_mut().host_asks(&host.server);
            }
        }
        let (due, still): (Vec<_>, Vec<_>) = self.on_the_way.drain(..).partition(|(at, _)| *at <= now);
        self.on_the_way = still;
        for (_, command) in due {
            self.seen.late += 1;
            self.answer(&command);
        }
    }

    /// A command that arrived: a receipt first, given once and only to a reservation still leased, under the
    /// generation and the stage it was reserved for; then the provider.
    fn answer(&mut self, command: &Intent) -> Answer {
        if self.receipts.contains(command) {
            return Answer::Lost;
        }
        let at = self.authority(&command.allocation);
        let stands = at.generation == command.generation && at.stage == Stage::RestoreApproved;
        if !stands || self.open(command) != Some((false, true)) {
            self.seen.receipts_refused += 1;
            return Answer::TurnedDown("stale".into());
        }
        self.receipts.push(command.clone());
        if self.chance(REFUSED) {
            return Answer::Refused;
        }
        if self.chance(LOST_BEYOND) {
            return Answer::Lost;
        }
        self.wipe(command)
    }

    fn wipe(&mut self, command: &Intent) -> Answer {
        let at = self.authority(&command.allocation);
        assert_eq!(
            (at.stage, at.generation),
            (Stage::RestoreApproved, command.generation),
            "{command:?} wiped a server nobody approves the wipe of"
        );
        let before = self.wiped(&command.allocation, Some(at));
        assert_eq!(before, 0, "{command:?} wiped its server a second time");
        let behind = if self.chance(RECORD_BEHIND) {
            self.rng.below(30 * MINUTE_MS)
        } else {
            0
        };
        self.taken.push((command.clone(), self.clock.now_ms() + behind));
        self.seen.wipes += 1;
        let boots_after_ms = if self.chance(NEVER_BOOTS) {
            None
        } else if self.chance(BOOTS_LATE) {
            Some(HOST_SHOWS_WITHIN_MS + self.rng.below(180 * MINUTE_MS))
        } else {
            Some(self.rng.below(60 * MINUTE_MS))
        };
        self.hosts.push(Host {
            server: command.allocation.clone(),
            boots_after_ms,
            boots_at: boots_after_ms.map(|after| self.clock.now_ms() + after),
            told: None,
        });
        Answer::Accepted(reference(&command.allocation))
    }

    /// The host the server's reinstall installed; none before its wipe.
    fn host(&self, server: &AllocationId) -> Option<&Host> {
        self.hosts.iter().find(|host| host.server == *server)
    }

    /// How many times the provider wiped a server, under the generation of `at` when given.
    fn wiped(&self, server: &AllocationId, at: Option<Authority>) -> usize {
        self.taken
            .iter()
            .filter(|(intent, _)| intent.allocation == *server)
            .filter(|(intent, _)| at.is_none_or(|at| intent.generation == at.generation))
            .count()
    }
}

fn reference(server: &AllocationId) -> ProviderRef {
    ProviderRef(format!("ref-{}", server.0))
}

/// The door as one controller's connection reaches it.
struct Wire(Shared<Door>);

impl Provider for Wire {
    /// The server the provider has for the allocation. Nobody asks before its new host was heard.
    fn lookup(&mut self, allocation: &AllocationId) -> Result<Lookup, Unreachable> {
        let mut door = self.0.borrow_mut();
        let told = door.host(allocation).and_then(|host| host.told);
        assert!(
            told.is_some(),
            "{allocation:?} is looked up before its new host was heard"
        );
        if door.chance(UNREACHABLE) {
            return Err(Unreachable);
        }
        let status = if door.chance(STATUS_BEHIND) {
            door.seen.unready += 1;
            ServerStatus::Provisioning
        } else {
            ServerStatus::Running
        };
        Ok(Lookup::Server {
            reference: reference(allocation),
            status,
            ending: false,
        })
    }

    fn send(&mut self, intent: &Intent) -> Answer {
        assert_eq!(intent.kind, CommandKind::Reinstall);
        let mut door = self.0.borrow_mut();
        if door.chance(NEVER_ARRIVES) {
            return Answer::Lost;
        }
        if door.chance(ARRIVES_LATE) {
            let arrives = door.clock.now_ms() + door.rng.below(10 * MINUTE_MS);
            door.on_the_way.push((arrives, intent.clone()));
            return Answer::Lost;
        }
        let answer = door.answer(intent);
        if door.chance(SLOW) {
            door.clock.advance(LEASE_MS + 80_000);
        }
        if door.chance(ANSWER_LOST) {
            return Answer::Lost;
        }
        answer
    }

    fn outcome(&mut self, reinstall: &Intent) -> Result<Answer, Unreachable> {
        let mut door = self.0.borrow_mut();
        if door.chance(UNREACHABLE) {
            return Err(Unreachable);
        }
        if matches!(door.open(reinstall), Some((false, _))) {
            return Ok(Answer::Lost);
        }
        if !door.receipts.contains(reinstall) {
            door.seen.never_sent += 1;
            return Ok(Answer::TurnedDown("never-sent".into()));
        }
        let now = door.clock.now_ms();
        if door
            .taken
            .iter()
            .any(|(taken, shown)| taken == reinstall && *shown <= now)
        {
            door.seen.found += 1;
            return Ok(Answer::Accepted(reference(&reinstall.allocation)));
        }
        door.seen.not_yet += 1;
        Ok(Answer::Lost)
    }
}

/// The owner of a server at a moment of their own: approves its return, or thinks better of it.
fn owner_acts(journal: &mut MemoryJournal, server: &AllocationId, seen: &mut Seen) -> String {
    let Ok(Some(at)) = journal.authority(server) else {
        panic!("{server:?} is not in the journal");
    };
    let ask = match at.stage {
        Stage::SelfManaged => Event::ApproveRestore,
        Stage::RestoreApproved => Event::Cancel,
        _ => return String::new(),
    };
    let answer = journal.person_moves(server, at.revision, ask);
    match (&ask, &answer) {
        (Event::Cancel, AuthorityMoved::Moved(_)) => seen.called_off += 1,
        (Event::Cancel, AuthorityMoved::Unsettled | AuthorityMoved::ReinstallSent) => seen.called_off_too_late += 1,
        (Event::ApproveRestore, AuthorityMoved::Moved(_)) => {}
        other => panic!("{server:?} at {at:?}: {other:?}"),
    }
    format!("  the owner of {} asks {ask:?}: {answer:?}", server.0)
}

/// The journal as one controller's connection sees it: between two of its calls the owner may act, a late command may
/// arrive or the other controller may take a whole step, and its own last write may never arrive.
struct Link {
    journal: Shared<MemoryJournal>,
    door: Shared<Door>,
    rng: Shared<SplitMix64>,
    calm: bool,
    /// The other controller and what its clock reads; none for a controller that is itself the one that got in.
    rival: Option<(Controller, i64)>,
    log: Vec<String>,
}

impl Link {
    fn let_others_in(&mut self) {
        self.door.borrow_mut().let_the_late_in();
        if self.calm || !self.rng.borrow_mut().chance(RACES) {
            return;
        }
        let Some((rival, skew_ms)) = self.rival.clone() else {
            return;
        };
        let server = server(self.rng.borrow_mut().below(SERVERS as u64) as usize);
        self.door.borrow_mut().seen.rivals += 1;
        if self.rng.borrow_mut().chance(500) {
            let mut seen = std::mem::take(&mut self.door.borrow_mut().seen);
            let said = owner_acts(&mut self.journal.borrow_mut(), &server, &mut seen);
            self.door.borrow_mut().seen = seen;
            self.log.push(said);
            return;
        }
        let authority = self.door.borrow().authority(&server);
        if !matches!(
            authority.stage,
            Stage::RestoreApproved | Stage::Rebuilding | Stage::Verifying
        ) {
            return;
        }
        let listed = Handover {
            allocation: server,
            authority,
            reported: None,
        };
        let mut link = Link {
            journal: Rc::clone(&self.journal),
            door: Rc::clone(&self.door),
            rng: Rc::clone(&self.rng),
            calm: false,
            rival: None,
            log: Vec::new(),
        };
        let now = own_time(&self.door.borrow().clock, skew_ms);
        let step = restore(&listed, &mut link, &mut Wire(Rc::clone(&self.door)), &rival, now);
        self.log.push(format!("  raced by {}: {step:?}", rival.holder.0));
    }

    fn dies(&mut self) -> bool {
        let dies = !self.calm && self.rng.borrow_mut().chance(DEATHS);
        self.door.borrow_mut().seen.deaths += u32::from(dies);
        dies
    }
}

const DEAD: JournalFault = JournalFault::Unavailable(Unanswered::Lost);

impl Journal for Link {
    fn read(&mut self, allocation: &AllocationId) -> Result<Option<Snapshot<OnJournal>>, JournalFault> {
        self.let_others_in();
        self.journal.borrow_mut().read(allocation)
    }

    fn reserve(&mut self, intent: &Intent, holder: &Holder, lease_ms: u64) -> Result<Reservation, JournalFault> {
        self.let_others_in();
        self.journal.borrow_mut().reserve(intent, holder, lease_ms)
    }

    fn settle(&mut self, ticket: Ticket, outcome: Settle) -> Result<bool, JournalFault> {
        self.let_others_in();
        if self.dies() {
            return Err(DEAD);
        }
        self.journal.borrow_mut().settle(ticket, outcome)
    }

    fn reclaim(&mut self, intent_id: u64, holder: &Holder, lease_ms: u64) -> Result<Option<Ticket>, JournalFault> {
        self.let_others_in();
        self.journal.borrow_mut().reclaim(intent_id, holder, lease_ms)
    }
}

impl Authorities for Link {
    fn authority(&mut self, allocation: &AllocationId) -> Result<Option<Authority>, JournalFault> {
        self.journal.borrow_mut().authority(allocation)
    }

    fn move_authority(
        &mut self,
        allocation: &AllocationId,
        seen: u64,
        event: Event,
    ) -> Result<AuthorityMoved, JournalFault> {
        self.let_others_in();
        if self.dies() {
            return Err(DEAD);
        }
        self.journal.borrow_mut().move_authority(allocation, seen, event)
    }
}

impl Rebuilds for Link {
    fn rebuild(&mut self, allocation: &AllocationId) -> Result<Option<Rebuild>, JournalFault> {
        self.let_others_in();
        if self.dies() {
            return Err(DEAD);
        }
        self.journal.borrow_mut().rebuild(allocation)
    }
}

impl Handovers for Link {
    fn handovers(
        &mut self,
        stages: &[Stage],
        after: Option<&AllocationId>,
        limit: usize,
    ) -> Result<Vec<Handover>, JournalFault> {
        self.journal.borrow_mut().handovers(stages, after, limit)
    }
}

fn server(index: usize) -> AllocationId {
    AllocationId(format!("server-{index}"))
}

fn own_time(clock: &ManualClock, skew_ms: i64) -> At<OnController> {
    At::from_ms(clock.now_ms().saturating_add_signed(skew_ms))
}

fn controller(name: String) -> Controller {
    Controller {
        holder: Holder(name),
        policy: POLICY,
        lease_ms: LEASE_MS,
    }
}

fn restorer(me: &Controller) -> Restorer {
    Restorer::new(me.clone(), SERVERS, SERVERS).unwrap_or_else(|pace| panic!("{pace:?}"))
}

struct World {
    clock: ManualClock,
    journal: Shared<MemoryJournal>,
    door: Shared<Door>,
    rng: SplitMix64,
    wire_rng: Shared<SplitMix64>,
    controllers: Vec<(Controller, Restorer, i64)>,
    lives: u32,
    calm: bool,
    trace: Vec<String>,
}

impl World {
    fn new(seed: u64) -> World {
        let clock = ManualClock::starting_at(1_797_750_000_000);
        let mut rng = SplitMix64::new(seed);
        let mut journal = MemoryJournal::new(clock.clone());
        for index in 0..SERVERS {
            journal.adopt(&server(index));
            approve_return(&mut journal, &server(index));
        }
        let journal = Rc::new(RefCell::new(journal));
        let door = Door {
            clock: clock.clone(),
            journal: Rc::clone(&journal),
            rng: SplitMix64::new(seed ^ 0xA5A5),
            calm: false,
            receipts: Vec::new(),
            taken: Vec::new(),
            on_the_way: Vec::new(),
            hosts: Vec::new(),
            seen: Seen::default(),
        };
        let controllers = (0..CONTROLLERS)
            .map(|c| {
                let me = controller(format!("ops-{c}"));
                let skew_ms = SKEWS_MS[rng.below(SKEWS_MS.len() as u64) as usize];
                (me.clone(), restorer(&me), skew_ms)
            })
            .collect();
        World {
            clock,
            journal,
            door: Rc::new(RefCell::new(door)),
            rng,
            wire_rng: Rc::new(RefCell::new(SplitMix64::new(seed ^ 0x5A5A))),
            controllers,
            lives: 0,
            calm: false,
            trace: Vec::new(),
        }
    }

    /// One round of one controller, which starts anew under a new name when it died in it.
    fn round(&mut self, c: usize) {
        self.trace.push(format!("{} ops-{c}", self.clock.now_ms()));
        let rival = (c + 1) % CONTROLLERS;
        let mut link = Link {
            journal: Rc::clone(&self.journal),
            door: Rc::clone(&self.door),
            rng: Rc::clone(&self.wire_rng),
            calm: self.calm,
            rival: Some((self.controllers[rival].0.clone(), self.controllers[rival].2)),
            log: Vec::new(),
        };
        let clock = self.clock.clone();
        let (_, lane, skew_ms) = &mut self.controllers[c];
        let skew_ms = *skew_ms;
        let mut died = false;
        let trace = &mut self.trace;
        lane.tick(
            &mut link,
            &mut Wire(Rc::clone(&self.door)),
            || own_time(&clock, skew_ms),
            |returning| {
                trace.push(format!("  {} {:?}", returning.handover.allocation.0, returning.step));
                died = is_death(&returning.step);
                if died {
                    ControlFlow::Break(())
                } else {
                    ControlFlow::Continue(())
                }
            },
        );
        self.trace.append(&mut link.log);
        if died {
            self.lives += 1;
            let me = controller(format!("ops-{c}.{}", self.lives));
            self.controllers[c] = (me.clone(), restorer(&me), skew_ms);
        }
    }

    fn assert_moved_only_on_what_happened(&self, seed: u64) {
        let door = self.door.borrow();
        for index in 0..SERVERS {
            let server = server(index);
            let at = door.authority(&server);
            let wiped = (door.wiped(&server, None), door.wiped(&server, Some(at)));
            let told = door.host(&server).and_then(|host| host.told);
            let allowed = match at.stage {
                Stage::SelfManaged => wiped == (0, 0),
                Stage::Rebuilding | Stage::NeedsReview(Cursor::Rebuilding) => wiped == (1, 1),
                Stage::Verifying | Stage::NeedsReview(Cursor::Verifying) => wiped == (1, 1) && told.is_some(),
                Stage::ReadyPaused => wiped == (1, 1) && told == Some(HostSeen::LetIn),
                _ => wiped.0 <= 1 && wiped.0 == wiped.1,
            };
            assert!(
                allowed,
                "seed {seed}: {server:?} at {at:?} wiped {wiped:?}, its host told {told:?}\n{}",
                self.tail()
            );
        }
    }

    fn tail(&self) -> String {
        self.trace[self.trace.len().saturating_sub(30)..].join("\n")
    }
}

fn is_death(step: &RestoreStep) -> bool {
    matches!(
        step,
        RestoreStep::Reinstall(
            Step::JournalDown(_)
                | Step::Sent {
                    written: Written::JournalDown(_),
                    ..
                }
        )
    )
}

fn run(seed: u64) -> World {
    let mut world = World::new(seed);
    for _ in 0..CHAOS_ROUNDS {
        world.clock.advance(1 + world.rng.below(2 * MINUTE_MS));
        world.door.borrow_mut().let_the_late_in();
        if world.rng.chance(40) {
            let server = server(world.rng.below(SERVERS as u64) as usize);
            let mut seen = std::mem::take(&mut world.door.borrow_mut().seen);
            let said = owner_acts(&mut world.journal.borrow_mut(), &server, &mut seen);
            world.door.borrow_mut().seen = seen;
            world.trace.push(said);
        }
        let c = world.rng.below(CONTROLLERS as u64) as usize;
        world.round(c);
        world.assert_moved_only_on_what_happened(seed);
    }
    world.calm = true;
    world.door.borrow_mut().calm = true;
    for minute in 0..CALM_ROUNDS {
        world.clock.advance(MINUTE_MS);
        world.round(minute % CONTROLLERS);
        world.assert_moved_only_on_what_happened(seed);
    }
    world
}

/// Where every return ended, each counted under what became of it; anything else is a return nobody would finish.
fn assert_each_ended(world: &World, seed: u64, seen: &mut Seen) {
    for index in 0..SERVERS {
        let server = server(index);
        let at = world.door.borrow().authority(&server);
        let Ok(Some(snapshot)) = world.journal.borrow_mut().read(&server) else {
            panic!("{server:?} left the journal");
        };
        let door = world.door.borrow();
        let last = snapshot.last.iter().find(|last| last.kind == CommandKind::Reinstall);
        match (at.stage, &snapshot.open) {
            (Stage::ReadyPaused, None) => seen.restored += 1,
            (Stage::NeedsReview(Cursor::Rebuilding), None)
                if door
                    .host(&server)
                    .is_some_and(|host| host.boots_after_ms.is_none_or(|after| after >= HOST_SHOWS_WITHIN_MS)) =>
            {
                seen.no_host += 1
            }
            (Stage::SelfManaged, None) => seen.with_customer += 1,
            (Stage::RestoreApproved, Some(open))
                if open.unknown && door.receipts.contains(&open.intent) && door.wiped(&server, Some(at)) == 0 =>
            {
                seen.unknown += 1
            }
            (Stage::RestoreApproved, None)
                if last.is_some_and(|last| last.last == Outcome::Refused && last.attempts == POLICY.max_attempts) =>
            {
                seen.attempts_spent += 1
            }
            other => panic!("seed {seed}: {server:?} ended at {other:?}\n{}", world.tail()),
        }
    }
}

#[test]
fn wipes_a_server_once_at_most_while_its_owners_approval_stands_and_brings_back_only_its_new_host() {
    let mut total = Seen::default();
    for seed in 0..SEEDS {
        let world = run(seed);
        let mut seen = world.door.borrow().seen.clone();
        assert_each_ended(&world, seed, &mut seen);
        add(&mut total, &seen);
    }
    // every kind of trouble and every ending was met many times, so the run proved something about each
    for (what, count) in counted(&total) {
        assert!(count >= 20, "only {count} {what} in {SEEDS} seeds: {total:?}");
    }
    let returns = SEEDS as u32 * SERVERS as u32;
    assert!(
        total.restored * 2 >= returns,
        "fewer than half of the servers came back: {total:?}"
    );
}

#[test]
fn replays_a_seed_exactly() {
    assert_eq!(run(42).trace, run(42).trace);
    assert_ne!(run(1).trace, run(2).trace);
}

fn counted(seen: &Seen) -> [(&'static str, u32); 16] {
    [
        ("wipes", seen.wipes),
        ("commands the door gave no receipt", seen.receipts_refused),
        ("late commands", seen.late),
        ("reinstalls that never reached the provider", seen.never_sent),
        ("reinstalls found in the provider's record", seen.found),
        ("reinstalls the record did not name yet", seen.not_yet),
        ("deaths", seen.deaths),
        ("rivals", seen.rivals),
        ("returns called off", seen.called_off),
        (
            "returns that could not be called off any more",
            seen.called_off_too_late,
        ),
        ("rebuilds the provider did not say ran yet", seen.unready),
        ("servers back and paused", seen.restored),
        ("rebuilds whose new host never showed in time", seen.no_host),
        ("servers left with their customer", seen.with_customer),
        ("returns whose attempts were refused", seen.attempts_spent),
        ("returns nobody can tell the end of", seen.unknown),
    ]
}

fn add(total: &mut Seen, seen: &Seen) {
    total.wipes += seen.wipes;
    total.receipts_refused += seen.receipts_refused;
    total.late += seen.late;
    total.never_sent += seen.never_sent;
    total.found += seen.found;
    total.not_yet += seen.not_yet;
    total.deaths += seen.deaths;
    total.rivals += seen.rivals;
    total.called_off += seen.called_off;
    total.called_off_too_late += seen.called_off_too_late;
    total.unready += seen.unready;
    total.restored += seen.restored;
    total.no_host += seen.no_host;
    total.with_customer += seen.with_customer;
    total.attempts_spent += seen.attempts_spent;
    total.unknown += seen.unknown;
}
