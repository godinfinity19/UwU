//! Docker Compose, as Root's programs ask it for the containers of one component. It reads what they are run by from this
//! process, so nothing of that stands on the disk before the component is run by it.

use std::io::{self, Write};
use std::path::Path;
use std::process::{Command, Stdio};

use crate::release::Component;
use crate::shape::Run;

/// How Docker says a container stands that was made and never started.
const NEVER_STARTED: &str = "created";

#[derive(Clone, Copy, Debug)]
pub(crate) struct Compose<'a> {
    pub docker: &'a Path,
    pub component: Component,
}

impl Compose<'_> {
    /// Whether it did as asked with what the component is to be run by. Where it did not, it said why itself, on this
    /// process's own standard error. It signs in to a registry by what is in the folder `sign_in`, and else to none.
    pub fn does(&self, asked: &[&str], run: &Run, sign_in: Option<&Path>) -> io::Result<bool> {
        let mut docker = self
            .command()
            .args(["--file", "-"])
            .args(asked)
            .envs(sign_in.map(|folder| ("DOCKER_CONFIG", folder)))
            .envs(run.images.lines().filter_map(|image| image.split_once('=')))
            .stdin(Stdio::piped())
            .spawn()?;
        if let Some(mut shape) = docker.stdin.take() {
            // one that ends before it has read it all says why by how it ends
            let _ = shape.write_all(run.shape.as_bytes());
        }
        Ok(docker.wait()?.success())
    }

    /// Whether the component has containers and none of them was ever started. Where nobody can say, one may have been.
    pub fn never_started(&self) -> bool {
        let said = self
            .command()
            .args(["ps", "--all", "--format", "{{.State}}"])
            .stderr(Stdio::inherit())
            .output();
        said.is_ok_and(|said| {
            let states = String::from_utf8_lossy(&said.stdout);
            said.status.success() && !states.is_empty() && states.lines().all(|state| state == NEVER_STARTED)
        })
    }

    fn command(&self) -> Command {
        let mut command = Command::new(self.docker);
        command
            .args(["compose", "--project-name", &format!("uwu-{}", self.component.name())])
            .env_clear();
        command
    }
}
