//! The images a component of this host has run. Its stack file says those it runs by now, and Root keeps the ones before
//! them beside it (`<component>.ran`): each once, a line each, in the order they first came. Images it was only told of
//! are none of them (`Taker`).
//!
//! A release that fails goes back to the one before it, and for the engine that is no cure once its version changed. n8n
//! moves its database to its own version the first time it starts, and an older one does not start on what is left:
//! 2.47.3 stays down after 2.49.3 was up once. A stack names images by their digests, and two digests do not say which
//! image is the newer, so a host goes by what it ran itself: an engine is never given images again that it was moved on
//! from, whoever asks for them. Whatever else a release brought goes back, and the engine runs on in what it has.

use std::io;
use std::path::{Path, PathBuf};

use crate::disk::{kept, replace, Durable, READABLE};
use crate::release::Component;

/// What images should be that `Ran` does not admit.
pub(crate) const NOT_LEFT_BEHIND: &str = "images its data was not moved on from";

#[derive(Debug)]
pub(crate) struct Ran {
    component: Component,
    /// What it runs by now; none while it is not on the host.
    now: Option<String>,
    /// All it has run, what it runs by now among them.
    all: Vec<String>,
}

impl Ran {
    /// Read from the folder Root keeps the stack files in.
    pub fn of(component: Component, stacks: &Path) -> io::Result<Self> {
        let now = kept(&stacks.join(format!("{}.env", component.name())))?.map(|images| line_of(&images));
        let before = kept(&file_of(component, stacks))?.unwrap_or_default();
        let mut all: Vec<String> = before.lines().map(str::to_owned).collect();
        if let Some(now) = now.as_ref().filter(|now| !all.contains(now)) {
            all.push(now.clone());
        }
        Ok(Ran { component, now, all })
    }

    /// Whether the component may be run by these images: those it runs by or ran last, or ones that are new to it.
    pub fn admits(&self, images: &str) -> bool {
        let images = line_of(images);
        let mut moved_on_from = self.all.iter().rev().skip(1);
        !moves_its_data(self.component)
            || self.now.as_ref() == Some(&images)
            || !moved_on_from.any(|before| *before == images)
    }

    /// Have all of it on the disk, before its stack file says anything else or is gone.
    pub fn keep(&self, disk: &dyn Durable, stacks: &Path) -> io::Result<()> {
        if self.all.is_empty() {
            return Ok(());
        }
        let lines: String = self.all.iter().map(|images| format!("{images}\n")).collect();
        replace(disk, &file_of(self.component, stacks), lines.as_bytes(), READABLE)
    }
}

fn file_of(component: Component, stacks: &Path) -> PathBuf {
    stacks.join(format!("{}.ran", component.name()))
}

/// Whether a version of the component leaves its data as an older one cannot read it.
fn moves_its_data(component: Component) -> bool {
    match component {
        Component::Engine => true,
        // a folder of files for each run, and one it cannot read it passes over
        Component::Media => false,
        // nothing runs as it yet, so nobody knows
        Component::VaultRuntime => true,
    }
}

/// A stack file as one line, however many containers its component has.
fn line_of(images: &str) -> String {
    images.trim_end().replace('\n', " ")
}
