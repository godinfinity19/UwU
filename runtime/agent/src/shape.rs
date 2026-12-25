//! How each component's containers are run: the ports, the volumes, the limits and the powers of each. That is a part of
//! this program (`deploy/stacks/`) and never of a release, which says which images they run (`Stack`) and which agents
//! can run it.

use std::collections::{BTreeMap, BTreeSet};

use crate::release::Component;
use crate::stack::Stack;

/// How a component is run, whatever its images.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Shape {
    /// Its Compose file.
    pub file: &'static str,
    /// The file the key it is spoken to with is kept in. Its host makes that key.
    pub key: Option<&'static str>,
}

/// What a component is run by: its shape, and the variables that say which image fills each of its containers.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Run {
    pub shape: Shape,
    pub images: String,
}

/// None for a component there is nothing to run as yet.
fn shape_of(component: Component) -> Option<Shape> {
    match component {
        Component::Engine => Some(Shape {
            file: include_str!("../deploy/stacks/engine.yaml"),
            key: None,
        }),
        Component::Media => Some(Shape {
            file: include_str!("../deploy/stacks/media.yaml"),
            key: Some("media.key"),
        }),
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
            if named != variables_in(shape.file) {
                return Err("a stack with the images its components run, each of them and no other");
            }
            runs.insert(component, Run { shape, images });
        }
        Ok(runs)
    }
}

fn variables_in(file: &str) -> BTreeSet<&str> {
    let after = file.split("${").skip(1);
    after.filter_map(|rest| rest.split([':', '}']).next()).collect()
}
