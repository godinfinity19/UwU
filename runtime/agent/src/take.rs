//! How a component comes to run by the images Root told it of (`Installer::install`): in its own unit, right before that
//! starts it or as it is told to take what differs (`deploy/uwu-component@.service`), and nowhere else.
//!
//! The one follows the other at once, and between them the agent may stop and the power may go. Neither may leave a
//! component named by images it was never started on: its unit would start it on them later, at a boot or with Docker,
//! when nobody looks at how it does, and that first start moves an engine's data on (`Ran`). So Root tells it in the
//! host's memory, which no boot finds again, and takes the word back with whatever it is asked of the component next. Its
//! two files are written here, once its new containers are made and the ones of before are gone, and before one of the
//! new is started.
//!
//! Where Docker could start none of them the component never ran by what it was told of, and its files say again what
//! they said before. A host that goes down in the moments between starts it on the new ones: from there nobody can say
//! whether they ran, and a component that may have run by them is not put back.
//!
//! One word may outlive its release: the agent was stopped right after Root gave it, and the way back never came to ask
//! Root of that component. It stands until the next boot or the next release, for a unit that starts by itself.

use std::io;
use std::path::{Path, PathBuf};

use crate::compose::Compose;
use crate::disk::{kept, remove, replace, Durable, READABLE};
use crate::ran::{Ran, NOT_LEFT_BEHIND};
use crate::release::Component;
use crate::shape::{shape_of, Run};

/// Both without a word to a registry: the install brought the images, and nobody is signed in here.
const MAKE: [&str; 5] = ["up", "--no-start", "--pull", "never", "--remove-orphans"];
const START: [&str; 5] = ["up", "--detach", "--pull", "never", "--remove-orphans"];

/// Why a component runs by what it did before.
#[derive(Debug)]
pub enum NotTaken {
    /// Something it was told of that it will not run by, and what it should be.
    Refused(&'static str),
    /// Docker made or started none of its containers, and has said why.
    NotStarted,
    Disk(io::Error),
}

impl From<io::Error> for NotTaken {
    fn from(error: io::Error) -> Self {
        NotTaken::Disk(error)
    }
}

/// Where a component's unit finds what the component was told of, and what it runs by.
#[derive(Clone, Copy, Debug)]
pub struct Taker<'a> {
    /// Where Root tells a component of its images, in the host's memory.
    pub told: &'a Path,
    /// Where the stack files are, which say what images each component runs.
    pub stacks: &'a Path,
    /// Where the files are that say how each component runs them (`Run`).
    pub shapes: &'a Path,
    pub docker: &'a Path,
    pub disk: &'a dyn Durable,
}

impl Taker<'_> {
    /// Have the component run by what it was told of, where that is not what it runs by already. It is told once: what
    /// could not be taken is not tried again by a unit that starts later for any other reason.
    pub fn take(&self, component: Component) -> Result<(), NotTaken> {
        // one that was stopped as it wrote its files left their names for a power cut to take
        self.disk.sync_folder(self.stacks)?;
        let Some(run) = self.told_of(component)? else {
            return Ok(());
        };
        let before = self.runs_by(component)?;
        if before.as_ref() == Some(&run) {
            return Ok(());
        }
        let ran = Ran::of(component, self.stacks)?;
        if !ran.admits(&run.images) {
            return Err(NotTaken::Refused(NOT_LEFT_BEHIND));
        }
        let compose = Compose {
            docker: self.docker,
            component,
        };
        if !compose.does(&MAKE, &run, None)? {
            return Err(NotTaken::NotStarted);
        }
        ran.keep(self.disk, self.stacks)?;
        let started = self.start(&compose, &run);
        if started.is_err() {
            self.write(component, before.as_ref())?;
        }
        started
    }

    /// Have the component's files say this, and it started. An error only where none of its containers was.
    fn start(&self, compose: &Compose<'_>, run: &Run) -> Result<(), NotTaken> {
        self.write(compose.component, Some(run))?;
        if compose.does(&START, run, None)? || !compose.never_started() {
            return Ok(());
        }
        Err(NotTaken::NotStarted)
    }

    /// What the component was told of since it last started, and is not told again.
    fn told_of(&self, component: Component) -> io::Result<Option<Run>> {
        let told = self.told.join(format!("{}.env", component.name()));
        let images = kept(&told)?;
        remove(&told)?;
        let shape = shape_of(component).map(str::to_owned);
        Ok(shape.zip(images).map(|(shape, images)| Run { shape, images }))
    }

    /// What the component's two files say; none for one that is not on the host.
    fn runs_by(&self, component: Component) -> io::Result<Option<Run>> {
        let (shape, images) = (kept(&self.shape(component))?, kept(&self.images(component))?);
        Ok(shape.zip(images).map(|(shape, images)| Run { shape, images }))
    }

    /// Have the component's two files say this, on the disk once it returns. The images come last, since a component that
    /// has them is one its host starts.
    fn write(&self, component: Component, run: Option<&Run>) -> io::Result<()> {
        let images = self.images(component);
        let Some(run) = run else {
            remove(&images)?;
            return self.disk.sync_folder(self.stacks);
        };
        replace(self.disk, &self.shape(component), run.shape.as_bytes(), READABLE)?;
        replace(self.disk, &images, run.images.as_bytes(), READABLE)
    }

    fn shape(&self, component: Component) -> PathBuf {
        self.shapes.join(format!("{}.yaml", component.name()))
    }

    fn images(&self, component: Component) -> PathBuf {
        self.stacks.join(format!("{}.env", component.name()))
    }
}
