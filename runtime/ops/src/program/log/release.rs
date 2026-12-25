//! The line of a release issued, or of one that was not (W-221).

use std::io::{self, Write};

use super::{fault_fields, Log};
use crate::clock::{At, OnController};
use crate::issue::NotIssued;
use crate::releases::{Offered, ReleaseKept, ReleaseReserved};
use crate::state::AllocationId;

impl<W: Write> Log<W> {
    /// The release `sequence` is the server's, signed and kept, and whether its operator lets it run over the work of the
    /// server's customer.
    pub fn release_issued(
        &mut self,
        at: At<OnController>,
        server: &AllocationId,
        sequence: u64,
        offered: Offered,
    ) -> io::Result<()> {
        let fields = [
            ("allocation", server.0.as_str().into()),
            ("release", sequence.into()),
            ("over_work", (offered == Offered::OverWork).into()),
        ];
        self.line(at, "release_issued", fields)
    }

    /// No release was issued, and why, in the journal's words where the answer was its own.
    pub fn release_refused(&mut self, at: At<OnController>, server: &AllocationId, why: NotIssued) -> io::Result<()> {
        let mut fields = vec![("allocation", server.0.as_str().into())];
        match why {
            NotIssued::Journal(fault) => fields.extend(fault_fields(fault)),
            _ => fields.push(("why", word(why).into())),
        }
        self.line(at, "release_refused", fields)
    }
}

fn word(why: NotIssued) -> &'static str {
    match why {
        NotIssued::NotAStack => "not_a_stack",
        NotIssued::NotRunnable => "not_runnable",
        NotIssued::NotAServer => "not_a_server",
        NotIssued::Unsigned => "unsigned",
        NotIssued::Journal(_) => "journal",
        NotIssued::NotTaken(ReleaseReserved::Unadopted) | NotIssued::NotKept(ReleaseKept::Unadopted) => "unadopted",
        NotIssued::NotTaken(ReleaseReserved::Stale) | NotIssued::NotKept(ReleaseKept::Stale) => "stale",
        NotIssued::NotTaken(ReleaseReserved::Held) | NotIssued::NotKept(ReleaseKept::Held) => "held",
        NotIssued::NotTaken(ReleaseReserved::Reserved { .. }) => "reserved",
        NotIssued::NotKept(ReleaseKept::Taken) => "taken",
        NotIssued::NotKept(ReleaseKept::Unreserved) => "unreserved",
        NotIssued::NotKept(ReleaseKept::Kept) => "kept",
    }
}
