//! How each component's containers are run: the ports, the volumes, the limits and the powers of each. That is a part of
//! this program (`deploy/stacks/`) and never of a release, which says which images they run (`Stack`) and which agents
//! can run it.

use std::collections::{BTreeMap, BTreeSet};

use crate::release::Component;
use crate::stack::Stack;

/// What a component is run by.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Run {
    /// Its Compose file, the same whatever its images.
    pub shape: String,
    /// The variables that say which image fills each of its containers.
    pub images: String,
}

/// None for a component there is nothing to run as yet.
pub(crate) fn shape_of(component: Component) -> Option<&'static str> {
    match component {
        Component::Engine => Some(include_str!("../deploy/stacks/engine.yaml")),
        Component::Media => Some(include_str!("../deploy/stacks/media.yaml")),
        Component::VaultRuntime => None,
    }
}

impl Stack {
    /// What each component it names is run by. An image that no container runs, or a container with no image, is a
    /// mistake of whoever wrote the stack, so it is said and nothing of the stack is run. The error is what the stack
    /// should be.
    pub fn runs(&self) -> Result<BTreeMap<Component, Run>, &'static str> {
        let mut runs = BTreeMap::new();
        for component in Component::ALL {
            let Some(images) = self.file_of(component) else {
                continue;
            };
            let shape = shape_of(component)
                .ok_or("a stack of components this program can run, which vault-runtime is not yet")?;
            let named: BTreeSet<&str> = images
                .lines()
                .filter_map(|line| Some(line.split_once('=')?.0))
                .collect();
            if named != variables_in(shape) {
                return Err("a stack with the images its components run, each of them and no other");
            }
            let shape = shape.to_owned();
            runs.insert(component, Run { shape, images });
        }
        Ok(runs)
    }
}

fn variables_in(shape: &str) -> BTreeSet<&str> {
    let after = shape.split("${").skip(1);
    after.filter_map(|rest| rest.split([':', '}']).next()).collect()
}
