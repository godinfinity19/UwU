//! What a new server is told at its first boot (ADR-206, ADR-208, ADR-249): where to ask and with what, in a file only
//! Root reads, and to bring what the agent's units need, from Ubuntu's own archive, then the agent: one program from
//! the product's address, run only if its bytes have the digest written here, inside the order itself, so nothing that
//! came to stand at that address since is run. The agent reads the file and asks at the door, as
//! `runtime/agent/tests/contract/first-boot/` holds both sides to it.
//!
//! cloud-init writes its files once and runs a command once, whatever comes of them, and a provider may restart a new
//! server while they work. So the work is a unit's, which goes on with it at every boot until the host is ready.
//!
//! Nobody signs in to the host. The agent asks outward and Root's work on it is the units', so SSH never starts there,
//! and a password the provider gave out by its own set-up, whoever it was mailed to, works no longer once the host is
//! ready. A person who has to go in comes by the provider's rescue system.
//!
//! Whose releases the host applies is in that file too, as the signer's public key. It is said here and never by the
//! door: an answer that carried a release and the key it is checked with would prove nothing.
//!
//! The company's private images are read with a sign-in of its own, in a second file: Root's install hands it to
//! Docker, and the agent, which has no use for it, is never told of it.

mod reader;
mod script;

use serde::Serialize;

pub use reader::Reader;

use crate::journal::HostToken;
use crate::limits::Agent;
use crate::wire::Allocation;

/// Where the agent finds what its server was prepared with.
const ENROLLMENT_FILE: &str = "/etc/uwu-agent/enrollment.json";
/// Where Root's install finds Docker's sign-in (`runtime/agent/deploy/uwu-install@.service`).
const REGISTRY_FILE: &str = "/etc/uwu-agent/registry.json";
/// Read by containerd, which keeps Docker's images, from its first start on: a layer's files are on the disk before
/// its books say the layer is there. Left to itself it does not wait for them, and a power cut during a pull, or within
/// about half a minute of one, leaves an image that is there, is never brought again and does not run.
const IMAGES_FILE: &str = "/etc/containerd/config.toml";
const IMAGES_ON_DISK: &str = "version = 3\n\n[plugins.'io.containerd.service.v1.diff-service']\n  sync_fs = true\n";

/// The provider's first-boot data for the host of `server`: a cloud-config in JSON, which YAML reads as it stands.
pub fn document(
    server: &Allocation,
    token: &HostToken,
    agent: &Agent,
    reader: Option<&Reader>,
) -> Result<String, serde_json::Error> {
    let enrollment = Enrollment {
        v: 1,
        server: server.as_str(),
        token: token.as_str(),
        door: &agent.door,
        signer: &agent.signer,
    };
    let mut files = vec![RootsFile::secret(ENROLLMENT_FILE, serde_json::to_string(&enrollment)?)];
    if let Some(reader) = reader {
        files.push(RootsFile::secret(REGISTRY_FILE, reader.sign_in()?));
    }
    files.push(RootsFile::secret(IMAGES_FILE, IMAGES_ON_DISK.to_owned()));
    files.push(RootsFile::secret(script::FILE, script::prepares_host(agent)));
    // systemd warns of a unit that others may not read
    files.push(RootsFile::open(script::UNIT_FILE, script::until_ready()));
    files.push(RootsFile::open(script::BOOT_FILE, script::at_every_boot()));
    let told = Told {
        bootcmd: [script::first_of_all()],
        ssh_pwauth: false,
        write_files: files,
        runcmd: [format!("systemctl start {}", script::UNIT)],
    };
    Ok(format!("#cloud-config\n{}\n", serde_json::to_string(&told)?))
}

#[derive(Serialize)]
struct Told {
    bootcmd: [String; 1],
    /// Kept false even though SSH never starts: it is what still holds if that is ever undone.
    ssh_pwauth: bool,
    write_files: Vec<RootsFile>,
    runcmd: [String; 1],
}

#[derive(Serialize)]
struct Enrollment<'a> {
    v: u8,
    server: &'a str,
    token: &'a str,
    door: &'a str,
    signer: &'a str,
}

/// A file only Root writes, as cloud-init is told of one.
#[derive(Serialize)]
struct RootsFile {
    path: &'static str,
    owner: &'static str,
    permissions: &'static str,
    content: String,
}

impl RootsFile {
    fn secret(path: &'static str, content: String) -> Self {
        RootsFile {
            path,
            owner: "root:root",
            permissions: "0600",
            content,
        }
    }

    fn open(path: &'static str, content: String) -> Self {
        RootsFile {
            permissions: "0644",
            ..RootsFile::secret(path, content)
        }
    }
}
