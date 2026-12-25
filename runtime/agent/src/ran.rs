//! The images a component of this host has run, as Root keeps them beside its stack file (`<component>.ran`): each once,
//! a line each, in the order they first came.
//!
//! A release that fails goes back to the one before it, and for the engine that is no cure once its version changed. n8n
//! moves its database to its own version the first time it starts, and an older one does not start on what is left:
//! 2.47.3 stays down after 2.49.3 was up once. A stack names images by their digests, and two digests do not say which
//! image is the newer, so a host goes by what it ran itself: an engine is never given images again that it was moved on
//! from, whoever asks for them. Whatever else a release brought goes back, and the engine runs on in what it has.

use std::fs;
use std::io;
use std::path::Path;

use crate::release::Component;

#[derive(Debug)]
pub(crate) struct Ran {
    component: Component,
    /// What it runs by now; none while it is not on the host.
    now: Option<String>,
    /// All it has run, what it runs by now among them.
    all: Vec<String>,
}

impl Ran {
    /// Read from the folder Root keeps the stack files in. A component this was not kept of yet has run what it runs.
    pub fn of(component: Component, stacks: &Path) -> io::Result<Self> {
        let read = |what| kept(&stacks.join(format!("{}.{what}", component.name())));
        let now = read("env")?.map(|images| line_of(&images));
        let mut all: Vec<String> = read("ran")?.unwrap_or_default().lines().map(str::to_owned).collect();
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

    /// What to keep once the component is run by these images too.
    pub fn with(mut self, images: &str) -> String {
        let images = line_of(images);
        if !self.all.contains(&images) {
            self.all.push(images);
        }
        self.all.iter().map(|images| format!("{images}\n")).collect()
    }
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

fn kept(file: &Path) -> io::Result<Option<String>> {
    match fs::read_to_string(file) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}
