//! The files a managed host runs the agent by, held in the program itself: a server's first boot brings one file, known
//! by its digest, and has it lay the rest (ADR-208).

use std::fs::{self, Permissions};
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;

/// Each file's path under the host's root, and what it holds.
const FILES: [(&str, &str); 7] = [
    (
        "etc/sysusers.d/uwu-agent.conf",
        include_str!("../deploy/uwu-agent.sysusers"),
    ),
    (
        "etc/polkit-1/rules.d/50-uwu-agent.rules",
        include_str!("../deploy/50-uwu-agent.rules"),
    ),
    (
        "etc/systemd/system/uwu-fetch@.service",
        include_str!("../deploy/uwu-fetch@.service"),
    ),
    (
        "etc/systemd/system/uwu-install@.service",
        include_str!("../deploy/uwu-install@.service"),
    ),
    (
        "etc/systemd/system/uwu-component@.service",
        include_str!("../deploy/uwu-component@.service"),
    ),
    (
        "etc/systemd/system/multi-user.target.d/uwu-components.conf",
        include_str!("../deploy/uwu-components.conf"),
    ),
    (
        "etc/systemd/system/uwu-agent.service",
        include_str!("../deploy/uwu-agent.service"),
    ),
];

/// Write them all under `root`, over whatever an earlier run left there. Root does this once, before the agent is ever
/// started; the agent's own user can change none of them.
pub fn lay_host_files(root: &Path) -> io::Result<()> {
    for (path, text) in FILES {
        let path = root.join(path);
        if let Some(folder) = path.parent() {
            fs::create_dir_all(folder)?;
        }
        fs::write(&path, text)?;
        fs::set_permissions(&path, Permissions::from_mode(0o644))?;
    }
    Ok(())
}
