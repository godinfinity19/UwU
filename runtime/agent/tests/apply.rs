//! A release applied to a host from its first byte to its health check: from the very bytes that were checked, in a home
//! only the agent can open, through a power cut at any moment, and back to the release before it when it does not answer.

mod common;

use std::fs;
use std::io::{self, Read};
use std::os::unix::fs::{chown, symlink, MetadataExt, PermissionsExt};
use std::path::Path;
use std::rc::Rc;

use common::machine::{Cut, Disk, Machine};
use common::{digest_of, manifest, release, signed, Fnv, Signed, ARTIFACT, NOW, SIGNER};
use uwu_agent::{open, verify, Component, Entry, Fsync, Halt, Home, HomeError, Manifest, Sequence, Verdict};

const FIRST: &[u8] = b"release 2026.12.01, the one the host runs";

/// The release the host ran before: it had nothing to go back to.
fn first() -> Signed {
    signed(Manifest {
        release: release("2026.12.01-2"),
        sequence: Sequence(6),
        digest: digest_of(FIRST),
        size: FIRST.len() as u64,
        rollback: None,
        ..manifest()
    })
}

/// The release under test, which goes back to `first`.
fn second() -> Signed {
    signed(manifest())
}

/// The one after `second`, which goes back to the last one that was healthy.
fn third(healthy: Option<Signed>) -> Signed {
    signed(Manifest {
        release: release("2026.12.22-1"),
        sequence: Sequence(8),
        rollback: healthy.map(|one| one.manifest.release),
        ..manifest()
    })
}

/// A host that runs `first`, healthy.
fn running_first() -> (Disk, Machine) {
    let (disk, mut machine) = (Disk::new(), Machine::new());
    assert_eq!(disk.boot_until_rest(&mut machine, &first(), FIRST), Verdict::Applied);
    machine.asked.clear();
    (disk, machine)
}

#[test]
fn installs_every_component_from_the_artifact_it_checked_then_asks_whether_they_answer() {
    let (disk, mut machine) = running_first();
    let verdict = disk.boot(&mut machine, &second(), ARTIFACT);
    assert!(matches!(verdict, Some(Ok(Verdict::Applied))), "{verdict:?}");
    assert_eq!(
        machine.asked,
        [
            "install engine",
            "install media",
            "restart engine",
            "restart media",
            "health"
        ]
    );
    assert_eq!(machine.runs(Component::Engine), Some(ARTIFACT));
    assert_eq!(machine.runs(Component::Media), Some(ARTIFACT));
}

#[test]
fn does_nothing_more_for_a_release_it_applied_and_reads_no_artifact_for_it() {
    let (disk, mut machine) = running_first();
    let mut unread = Unread;
    let applied = disk.open().apply(&first().verified(), &mut unread, &Fnv, &mut machine);
    assert!(matches!(applied, Ok(Verdict::Applied)), "{applied:?}");
    assert!(machine.asked.is_empty());
}

struct Unread;

impl Read for Unread {
    fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
        panic!("the artifact was read again");
    }
}

// ── the bytes ───────────────────────────────────────────────────────────────

#[test]
fn touches_nothing_with_bytes_the_manifest_does_not_name() {
    let mut changed = ARTIFACT.to_vec();
    changed[0] ^= 1;
    for (bytes, why) in [
        (changed.as_slice(), "changed"),
        (&ARTIFACT[1..], "short"),
        (&[], "none"),
    ] {
        let (disk, mut machine) = running_first();
        let before = disk.open().journal().to_vec();
        let halted = disk.boot(&mut machine, &second(), bytes);
        assert!(matches!(halted, Some(Err(Halt::NotTheArtifact))), "{why}: {halted:?}");
        assert!(machine.asked.is_empty(), "{why}");
        assert_eq!(disk.open().journal(), before, "{why}");
        assert_eq!(disk.kept(), ["6"], "{why}: its room is given back");
    }
}

/// A source that never ends, as one that wants the host's disk full.
struct Endless {
    read: u64,
}

impl Read for Endless {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        self.read += buffer.len() as u64;
        assert!(self.read < 1_000_000, "read past the size the manifest signs");
        buffer.fill(b'x');
        Ok(buffer.len())
    }
}

#[test]
fn reads_no_more_of_an_artifact_than_the_size_the_manifest_signs() {
    let (disk, mut machine) = running_first();
    let halted = disk
        .open()
        .apply(&second().verified(), &mut Endless { read: 0 }, &Fnv, &mut machine);
    assert!(matches!(halted, Err(Halt::NotTheArtifact)), "{halted:?}");
}

struct Broken;

impl Read for Broken {
    fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
        Err(io::Error::other("the line dropped"))
    }
}

#[test]
fn says_when_the_artifact_could_not_be_read_and_takes_it_whole_the_next_time() {
    let (disk, mut machine) = running_first();
    let mut cut_short = ARTIFACT[..20].chain(Broken);
    let halted = disk
        .open()
        .apply(&second().verified(), &mut cut_short, &Fnv, &mut machine);
    assert!(matches!(halted, Err(Halt::Artifact(_))), "{halted:?}");
    assert_eq!(
        disk.boot_until_rest(&mut machine, &second(), ARTIFACT),
        Verdict::Applied
    );
    assert_eq!(machine.runs(Component::Engine), Some(ARTIFACT));
}

#[test]
fn keeps_the_release_it_goes_back_to_and_lets_the_older_ones_go() {
    let (disk, mut machine) = running_first();
    assert_eq!(
        disk.boot_until_rest(&mut machine, &second(), ARTIFACT),
        Verdict::Applied
    );
    assert_eq!(disk.kept(), ["6", "7"]);
    let next = third(Some(second()));
    assert_eq!(disk.boot_until_rest(&mut machine, &next, ARTIFACT), Verdict::Applied);
    assert_eq!(disk.kept(), ["7", "8"]);
}

// ── power cuts ──────────────────────────────────────────────────────────────

/// The power goes before or after each thing asked of the machine, and once more on the way back up.
#[test]
fn comes_to_the_same_host_wherever_the_power_goes() {
    for one in 1..=5 {
        for again in 0..=6 {
            for (first_cut, second_cut) in [
                (Cut::Before(one), Cut::Before(one + again)),
                (Cut::Before(one), Cut::After(one + again)),
                (Cut::After(one), Cut::Before(one + again)),
                (Cut::After(one), Cut::After(one + again)),
            ] {
                let (disk, mut machine) = running_first();
                machine.cuts = vec![first_cut, second_cut];
                let verdict = disk.boot_until_rest(&mut machine, &second(), ARTIFACT);
                let case = format!("{first_cut:?} then {second_cut:?}: {:?}", machine.asked);
                assert_eq!(verdict, Verdict::Applied, "{case}");
                assert_eq!(machine.runs(Component::Engine), Some(ARTIFACT), "{case}");
                assert_eq!(machine.runs(Component::Media), Some(ARTIFACT), "{case}");
                let mut steps = machine.asked.clone();
                steps.dedup();
                assert_eq!(
                    steps,
                    [
                        "install engine",
                        "install media",
                        "restart engine",
                        "restart media",
                        "health"
                    ],
                    "{case}: only the step it cut runs again"
                );
            }
        }
    }
}

/// A crash may leave any part of the line it was writing. Every line is on the disk before the next thing is asked of the
/// machine, so the host is a step ahead of its journal at most; going forward it may be further ahead and still come to
/// the same, since a step done twice is a step done.
#[test]
fn comes_to_the_same_host_from_a_journal_cut_at_any_byte() {
    let went_back = Verdict::RolledBack(release("2026.12.01-2"));
    for (sick, verdict, runs) in [(vec![], Verdict::Applied, ARTIFACT), (vec![ARTIFACT], went_back, FIRST)] {
        let (disk, mut machine) = running_first();
        let journal = disk.home.join("journal");
        let read = || fs::read(&journal).unwrap_or_else(|e| panic!("{e}"));
        let begun_at = read().len();
        machine.sick = sick;
        assert_eq!(disk.boot_until_rest(&mut machine, &second(), ARTIFACT), verdict);
        let whole = read();
        let last_line = whole[..whole.len() - 1]
            .iter()
            .rposition(|b| *b == b'\n')
            .map_or(0, |at| at + 1);
        let from = if verdict == Verdict::Applied {
            begun_at
        } else {
            last_line
        };
        for end in from..whole.len() {
            fs::write(&journal, &whole[..end]).unwrap_or_else(|e| panic!("{e}"));
            assert_eq!(
                disk.boot_until_rest(&mut machine, &second(), ARTIFACT),
                verdict,
                "cut at {end}"
            );
            assert_eq!(machine.runs(Component::Engine), Some(runs), "cut at {end}");
            assert_eq!(machine.runs(Component::Media), Some(runs), "cut at {end}");
        }
    }
}

#[test]
fn clears_what_a_cut_download_left() {
    let (disk, mut machine) = running_first();
    let partial = disk.home.join("releases/partial");
    fs::create_dir(&partial).unwrap_or_else(|e| panic!("{e}"));
    fs::write(partial.join("artifact"), &ARTIFACT[..20]).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        disk.boot_until_rest(&mut machine, &second(), ARTIFACT),
        Verdict::Applied
    );
    assert_eq!(disk.kept(), ["6", "7"]);
}

/// The company may have signed a newer release while the host was down; the half applied one is finished from what the
/// host kept, with nobody to ask for it.
#[test]
fn finishes_a_half_applied_release_from_its_own_disk() {
    let (disk, mut machine) = running_first();
    assert!(disk.open().half_applied().is_ok_and(|kept| kept.is_none()));
    machine.cuts = vec![Cut::After(2)];
    assert!(
        disk.boot(&mut machine, &second(), ARTIFACT).is_none(),
        "the host went down"
    );
    let busy = disk.boot(&mut machine, &third(None), ARTIFACT);
    assert!(matches!(busy, Some(Ok(Verdict::Busy(_)))), "{busy:?}");

    let mut home = disk.open();
    let Ok(Some((bytes, signature))) = home.half_applied() else {
        panic!("the half applied release is not on the disk");
    };
    let opened = open(&bytes, &signature, &SIGNER).unwrap_or_else(|r| panic!("not opened: {r:?}"));
    assert_eq!(opened, second().manifest);
    let resumed = verify(&opened, &signature, &common::host(), &SIGNER).unwrap_or_else(|r| panic!("{r:?}"));
    let finished = home.apply(&resumed, &mut Unread, &Fnv, &mut machine);
    assert!(matches!(finished, Ok(Verdict::Applied)), "{finished:?}");
    assert!(home.half_applied().is_ok_and(|kept| kept.is_none()));
}

#[test]
fn takes_an_artifact_damaged_on_the_disk_again() {
    let (disk, mut machine) = running_first();
    machine.cuts = vec![Cut::Before(2)];
    assert!(disk.boot(&mut machine, &second(), ARTIFACT).is_none());
    fs::write(disk.home.join("releases/7/artifact"), b"half of it").unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        disk.boot_until_rest(&mut machine, &second(), ARTIFACT),
        Verdict::Applied
    );
    assert_eq!(machine.runs(Component::Media), Some(ARTIFACT));
}

// ── going back ──────────────────────────────────────────────────────────────

#[test]
fn puts_the_release_before_it_back_when_the_host_does_not_answer() {
    let (disk, mut machine) = running_first();
    machine.sick = vec![ARTIFACT];
    let back = Verdict::RolledBack(release("2026.12.01-2"));
    assert_eq!(disk.boot_until_rest(&mut machine, &second(), ARTIFACT), back);
    assert_eq!(machine.runs(Component::Engine), Some(FIRST));
    assert_eq!(machine.runs(Component::Media), Some(FIRST));
    let asked = machine.asked.len();
    assert_eq!(disk.boot_until_rest(&mut machine, &second(), ARTIFACT), back, "once");
    assert_eq!(machine.asked.len(), asked, "nothing loops on its own");
}

/// A host put back to a release it does not run in either was not put back.
#[test]
fn has_gone_back_only_once_the_host_answers() {
    let (disk, mut machine) = running_first();
    machine.sick = vec![ARTIFACT, FIRST];
    assert_eq!(disk.boot_until_rest(&mut machine, &second(), ARTIFACT), Verdict::Stuck);
    let asked = |what: &str| machine.asked.iter().filter(|a| *a == what).count();
    assert_eq!(
        (asked("install engine"), asked("health")),
        (4, 4),
        "once forward, three times back"
    );
}

#[test]
fn goes_back_to_the_bytes_it_checked_or_not_at_all() {
    let (disk, mut machine) = running_first();
    fs::write(disk.home.join("releases/6/artifact"), b"half of it").unwrap_or_else(|e| panic!("{e}"));
    machine.sick = vec![ARTIFACT];
    assert_eq!(disk.boot_until_rest(&mut machine, &second(), ARTIFACT), Verdict::Stuck);
    assert_eq!(
        machine.runs(Component::Engine),
        Some(ARTIFACT),
        "damaged bytes were installed"
    );
}

#[test]
fn stops_at_a_step_that_failed_and_goes_on_from_it_when_called_again() {
    let (disk, mut machine) = running_first();
    machine.fails.insert("install media", 2);
    for _ in 0..2 {
        let halted = disk.boot(&mut machine, &second(), ARTIFACT);
        assert!(matches!(halted, Some(Err(Halt::Step(_)))), "{halted:?}");
    }
    assert_eq!(
        disk.boot_until_rest(&mut machine, &second(), ARTIFACT),
        Verdict::Applied
    );
    assert_eq!(machine.asked.iter().filter(|a| *a == "install engine").count(), 1);
}

/// A release that takes the host down is counted by the boots it cost: a step that kills the agent never says it failed.
#[test]
fn takes_a_release_back_once_a_step_was_tried_three_times_however_the_tries_ended() {
    for step in ["install media", "restart engine", "health"] {
        let (disk, mut machine) = running_first();
        machine.deadly = Some(step);
        for boot in 1..=3 {
            assert!(
                disk.boot(&mut machine, &second(), ARTIFACT).is_none(),
                "{step}, boot {boot}"
            );
        }
        machine.deadly = None;
        let back = Verdict::RolledBack(release("2026.12.01-2"));
        assert_eq!(disk.boot_until_rest(&mut machine, &second(), ARTIFACT), back, "{step}");
        assert_eq!(machine.runs(Component::Engine), Some(FIRST), "{step}");
        assert_eq!(
            machine.asked.iter().filter(|a| *a == step).count(),
            4,
            "{step}: three tries, and once back"
        );
    }
}

#[test]
fn leaves_a_release_it_could_not_take_back_to_a_newer_one_after_three_tries() {
    let (disk, mut machine) = running_first();
    machine.sick = vec![ARTIFACT];
    machine.cuts = vec![Cut::Before(6)];
    machine.fails.insert("install engine", 0);
    assert!(
        disk.boot(&mut machine, &second(), ARTIFACT).is_none(),
        "cut as it went back"
    );
    machine.cuts.clear();
    machine.fails.insert("install engine", 9);
    for _ in 0..2 {
        assert!(matches!(
            disk.boot(&mut machine, &second(), ARTIFACT),
            Some(Err(Halt::Step(_)))
        ));
    }
    assert_eq!(disk.boot_until_rest(&mut machine, &second(), ARTIFACT), Verdict::Stuck);
    machine.fails.clear();
    machine.sick.clear();
    let fix = third(Some(first()));
    assert_eq!(disk.boot_until_rest(&mut machine, &fix, ARTIFACT), Verdict::Applied);
}

/// What kept the host from going back may have passed, and the release it goes back to is on its disk still.
#[test]
fn goes_back_from_the_fix_for_a_release_it_could_not_take_back() {
    let (disk, mut machine) = running_first();
    machine.sick = vec![ARTIFACT, FIRST];
    assert_eq!(disk.boot_until_rest(&mut machine, &second(), ARTIFACT), Verdict::Stuck);
    machine.sick = vec![ARTIFACT];
    let back = Verdict::RolledBack(release("2026.12.01-2"));
    let fix = third(Some(first()));
    assert_eq!(disk.boot_until_rest(&mut machine, &fix, ARTIFACT), back);
    assert_eq!(machine.runs(Component::Engine), Some(FIRST));
    assert_eq!(disk.kept(), ["6", "8"]);
}

/// The first release on a host has nothing before it; the one that fixes it must not wait behind it for ever.
#[test]
fn begins_the_fix_for_a_release_that_failed_with_nothing_to_go_back_to() {
    let (disk, mut machine) = (Disk::new(), Machine::new());
    machine.sick = vec![FIRST];
    assert_eq!(disk.boot_until_rest(&mut machine, &first(), FIRST), Verdict::Stuck);
    let fix = third(None);
    assert_eq!(disk.boot_until_rest(&mut machine, &fix, ARTIFACT), Verdict::Applied);
    assert_eq!(machine.runs(Component::Engine), Some(ARTIFACT));
}

/// Going back is steps on the machine like any other: the power may go in the middle of it too.
#[test]
fn goes_back_to_the_same_host_wherever_the_power_goes() {
    for nth in 1..=10 {
        for cut in [Cut::Before(nth), Cut::After(nth)] {
            let (disk, mut machine) = running_first();
            machine.sick = vec![ARTIFACT];
            machine.cuts = vec![cut];
            let verdict = disk.boot_until_rest(&mut machine, &second(), ARTIFACT);
            let case = format!("{cut:?}: {:?}", machine.asked);
            assert_eq!(verdict, Verdict::RolledBack(release("2026.12.01-2")), "{case}");
            assert_eq!(machine.runs(Component::Engine), Some(FIRST), "{case}");
            assert_eq!(machine.runs(Component::Media), Some(FIRST), "{case}");
        }
    }
}

// ── time ────────────────────────────────────────────────────────────────────

/// A download that outlives the release's time.
struct Slow<'a> {
    bytes: &'a [u8],
    machine_time: &'a std::cell::Cell<u64>,
}

impl Read for Slow<'_> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        self.machine_time.set(self.machine_time.get() + 7_200_000);
        self.bytes.read(buffer)
    }
}

struct Ticking<'a>(&'a std::cell::Cell<u64>, Machine);

impl uwu_agent::Host for Ticking<'_> {
    fn now_ms(&self) -> u64 {
        self.0.get()
    }
    fn can_take(&self, component: Component, artifact: &Path) -> io::Result<bool> {
        self.1.can_take(component, artifact)
    }
    fn bring(&mut self, component: Component, artifact: &Path) -> io::Result<()> {
        self.1.bring(component, artifact)
    }
    fn run(&mut self, action: uwu_agent::Action, artifact: &Path) -> io::Result<()> {
        self.1.run(action, artifact)
    }
    fn is_healthy(&mut self) -> bool {
        self.1.is_healthy()
    }
}

#[test]
fn does_not_begin_a_release_whose_time_passed_while_its_artifact_came() {
    let (disk, machine) = running_first();
    let time = std::cell::Cell::new(NOW);
    let mut slow = Slow {
        bytes: ARTIFACT,
        machine_time: &time,
    };
    let mut host = Ticking(&time, machine);
    let verdict = disk.open().apply(&second().verified(), &mut slow, &Fnv, &mut host);
    assert!(matches!(verdict, Ok(Verdict::Expired)), "{verdict:?}");
    assert!(host.1.asked.is_empty());
}

#[test]
fn finishes_a_release_begun_in_time_however_late_the_host_comes_back() {
    let (disk, mut machine) = running_first();
    machine.cuts = vec![Cut::Before(3)];
    assert!(disk.boot(&mut machine, &second(), ARTIFACT).is_none());
    machine.now_ms = NOW + 30 * 86_400_000;
    assert_eq!(
        disk.boot_until_rest(&mut machine, &second(), ARTIFACT),
        Verdict::Applied
    );
}

// ── the home ────────────────────────────────────────────────────────────────

fn open_home(dir: &Path) -> Result<Home, HomeError> {
    Home::open(dir, Rc::new(Fsync))
}

#[test]
fn opens_only_a_home_that_is_a_directory_of_its_own() {
    let disk = Disk::new();
    let link = disk.home.join("link");
    symlink(&disk.home, &link).unwrap_or_else(|e| panic!("{e}"));
    assert!(matches!(open_home(&link), Err(HomeError::NotADirectory)));
    let file = disk.home.join("file");
    fs::write(&file, b"").unwrap_or_else(|e| panic!("{e}"));
    assert!(matches!(open_home(&file), Err(HomeError::NotADirectory)));
    assert!(matches!(open_home(&disk.home.join("none")), Err(HomeError::Io(_))));
    for mode in [0o750, 0o710, 0o701, 0o704, 0o770] {
        fs::set_permissions(&disk.home, fs::Permissions::from_mode(mode)).unwrap_or_else(|e| panic!("{e}"));
        assert!(
            matches!(open_home(&disk.home), Err(HomeError::OpenToOthers)),
            "{mode:o}"
        );
    }
}

/// A disk with no room left takes half a line and refuses the rest. The agent runs on, and once there is room again its
/// next line must not be glued to that half: read together they are a line nobody can read, and the agent stops for good.
#[test]
fn writes_on_after_a_line_the_disk_had_no_room_for() {
    let (disk, mut machine) = running_first();
    let mut home = disk.open();
    let mut journal = fs::OpenOptions::new()
        .append(true)
        .open(disk.home.join("journal"))
        .unwrap_or_else(|e| panic!("{e}"));
    io::Write::write_all(&mut journal, b"begun 2026.1").unwrap_or_else(|e| panic!("{e}"));
    let mut source = ARTIFACT;
    let applied = home.apply(&second().verified(), &mut source, &Fnv, &mut machine);
    assert!(matches!(applied, Ok(Verdict::Applied)), "{applied:?}");
    assert_eq!(disk.open().journal(), home.journal());
}

#[test]
fn opens_only_a_home_of_its_own_account() {
    let disk = Disk::new();
    let account = fs::metadata("/proc/self").unwrap_or_else(|e| panic!("{e}")).uid();
    // Only root may give a directory away; for anybody else the root directory is already another's.
    let of_another = if account == 0 {
        chown(&disk.home, Some(1), None).unwrap_or_else(|e| panic!("{e}"));
        disk.home.as_path()
    } else {
        Path::new("/")
    };
    assert!(matches!(open_home(of_another), Err(HomeError::OtherOwner)));
}

#[test]
fn refuses_a_journal_line_it_cannot_read_and_drops_one_a_crash_cut_short() {
    let disk = Disk::new();
    let journal = disk.home.join("journal");
    let write = |text: String| fs::write(&journal, text).unwrap_or_else(|e| panic!("{e}"));
    let begun = format!("begun 2026.12.20-1 7 {} -\n", digest_of(ARTIFACT).as_str());
    write(format!("{begun}tried 2026.12.20-1 0\ndone 2026"));
    let kept = disk.open().journal().to_vec();
    assert_eq!(kept.len(), 2);
    assert!(matches!(&kept[1], Entry::Tried { step: 0, .. }));

    for line in [
        "rm -rf /",
        "",
        "tried 2026.12.20-1",
        "tried 2026.12.20-1 70000",
        "begun 2026.12.20-1 7 abc -",
    ] {
        write(format!("{begun}{line}\n"));
        let refused = open_home(&disk.home);
        assert!(
            matches!(
                refused,
                Err(HomeError::Journal(uwu_agent::JournalError::Unreadable { line: 2 }))
            ),
            "{line}: {refused:?}"
        );
    }
}
