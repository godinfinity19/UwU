//! What a release's artifact says: which container images each component runs, each named by its digest, so whatever
//! brings an image to the host brings that one or nothing. How a component's containers are run is not in it: their
//! ports, volumes and limits are the host's own file, and no release writes that.

use crate::release::{Component, Digest, Malformed};

/// The first line of a stack document: its format and that format's version.
const HEADER: &str = "uwu-stack 1";
/// The longest document read. A line is under 160 bytes for every image there is today, so this holds over twenty.
pub(crate) const STACK_MAX: usize = 4096;
const PART_MAX: usize = 32;
const REPOSITORY_MAX: usize = 200;

/// The whole of what the host is to run: a component it does not name is not on the host.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Stack(Vec<Image>);

#[derive(Clone, Debug, PartialEq, Eq)]
struct Image {
    component: Component,
    /// Which of the component's containers runs it.
    part: String,
    /// `<registry>/<path>@sha256:<digest>`.
    reference: String,
}

impl Stack {
    /// Read a document: its header, then one image a line, in the order of the components and of their parts' names, so
    /// two documents that differ never mean the same.
    pub fn read(bytes: &[u8]) -> Result<Self, Malformed> {
        if bytes.len() > STACK_MAX {
            return Err(Malformed);
        }
        let text = std::str::from_utf8(bytes).map_err(|_| Malformed)?;
        let mut lines = text.strip_suffix('\n').ok_or(Malformed)?.split('\n');
        if lines.next() != Some(HEADER) {
            return Err(Malformed);
        }
        let images = lines.map(image).collect::<Result<Vec<_>, _>>()?;
        let in_order = images.windows(2).all(|two| match two {
            [one, next] => (one.component, &one.part) < (next.component, &next.part),
            _ => false,
        });
        if images.is_empty() || !in_order {
            return Err(Malformed);
        }
        Ok(Stack(images))
    }

    /// The component's stack file, one variable for each of its containers (`IMAGE_<PART>`), or none when the component
    /// is not on the host.
    pub fn file_of(&self, component: Component) -> Option<String> {
        let lines: String = self
            .0
            .iter()
            .filter(|image| image.component == component)
            .map(|Image { part, reference, .. }| {
                let name = part.to_ascii_uppercase().replace('-', "_");
                format!("IMAGE_{name}={reference}\n")
            })
            .collect();
        (!lines.is_empty()).then_some(lines)
    }
}

fn image(line: &str) -> Result<Image, Malformed> {
    let mut words = line.split(' ');
    let (Some(component), Some(part), Some(reference), None) = (words.next(), words.next(), words.next(), words.next())
    else {
        return Err(Malformed);
    };
    let (repository, digest) = reference.split_once("@sha256:").ok_or(Malformed)?;
    Digest::from_hex(digest)?;
    if !is_part(part) || !is_repository(repository) {
        return Err(Malformed);
    }
    Ok(Image {
        component: Component::named(component)?,
        part: part.to_owned(),
        reference: reference.to_owned(),
    })
}

/// Lowercase letters, digits and hyphens, starting with a letter: no two parts make the same variable.
fn is_part(text: &str) -> bool {
    text.len() <= PART_MAX
        && text.bytes().next().is_some_and(|b| b.is_ascii_lowercase())
        && text.bytes().all(|b| is_plain(b) || b == b'-')
}

/// A registry named by its host, then a path: no port, no tag, no user, and nothing a file of variables would read.
fn is_repository(text: &str) -> bool {
    let Some((registry, path)) = text.split_once('/') else {
        return false;
    };
    text.len() <= REPOSITORY_MAX && registry.contains('.') && is_segment(registry) && path.split('/').all(is_segment)
}

fn is_segment(text: &str) -> bool {
    let is_edge = |b: Option<u8>| b.is_some_and(is_plain);
    is_edge(text.bytes().next())
        && is_edge(text.bytes().last())
        && text.bytes().all(|b| is_plain(b) || matches!(b, b'.' | b'-' | b'_'))
}

fn is_plain(b: u8) -> bool {
    b.is_ascii_lowercase() || b.is_ascii_digit()
}
