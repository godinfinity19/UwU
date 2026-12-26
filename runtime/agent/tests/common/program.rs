//! A program of the host that is not in this container, stood in for by a script (`recorded.sh`): it writes down what
//! it was asked, word for word, and answers as the test says.

use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};

/// A `systemctl` in a home that has Root's folders beside it (`Recorded::answers`): its units do what Root's do.
pub const ROOT_S_UNITS: &str = include_str!("units.sh");

pub struct Recorded {
    pub program: PathBuf,
}

impl Recorded {
    /// A program in `dir` that runs `answer`, lines of `sh`, after it wrote its arguments down.
    pub fn new(dir: &Path, name: &str, answer: &str) -> Self {
        let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/common/recorded.sh");
        let recorded = Recorded {
            program: dir.join(name),
        };
        symlink(script, &recorded.program).unwrap_or_else(|e| panic!("{name}: {e}"));
        recorded.answers(answer);
        recorded
    }

    /// What it does from now on.
    pub fn answers(&self, answer: &str) {
        fs::write(self.beside("answer"), answer).unwrap_or_else(|e| panic!("an answer: {e}"));
    }

    /// What it was asked since this was last read, a line each.
    pub fn asked(&self) -> Vec<String> {
        let file = self.beside("asked");
        let text = fs::read_to_string(&file).unwrap_or_default();
        let _ = fs::remove_file(&file);
        text.lines().map(str::to_owned).collect()
    }

    fn beside(&self, what: &str) -> PathBuf {
        self.program.with_extension(what)
    }
}
