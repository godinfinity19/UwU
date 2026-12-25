//! The releases of the journal on Postgres: migration `0053`'s two doors of Rust Ops, `ops_release_reserve` and
//! `ops_release_keep`, and `0054`'s, `ops_release_keep_over_work`. What a host said of a release is the product's to
//! write, and this role reads none of it.

use tokio_postgres::tls::MakeTlsConnect;
use tokio_postgres::types::Type;
use tokio_postgres::Socket;

use crate::journal::JournalFault;
use crate::releases::{Offered, ReleaseKept, ReleaseReserved, Releases, SignedRelease};
use crate::state::{AllocationId, Generation};

use super::{column, signed, unsigned, PostgresJournal, UNREADABLE};

const RESERVE: &str = "select verdict, sequence, healthy from public.ops_release_reserve($1::text::uuid, $2)";
const KEEP: &str = "select public.ops_release_keep($1::text::uuid, $2, $3, $4, $5, $6)";
const KEEP_OVER_WORK: &str = "select public.ops_release_keep_over_work($1::text::uuid, $2, $3, $4, $5, $6)";

impl<T> Releases for PostgresJournal<T>
where
    T: MakeTlsConnect<Socket> + Clone,
    T::Stream: Send + 'static,
{
    fn reserve_release(
        &mut self,
        allocation: &AllocationId,
        seen: Generation,
    ) -> Result<ReleaseReserved, JournalFault> {
        let seen = signed(seen.0)?;
        let rows = self.call(RESERVE, &[(&allocation.0, Type::TEXT), (&seen, Type::INT8)])?;
        let row = rows.first().ok_or(UNREADABLE)?;
        match column::<&str>(row, 0)? {
            "reserved" => Ok(ReleaseReserved::Reserved {
                sequence: unsigned(column(row, 1)?)?,
                healthy: column::<Option<i64>>(row, 2)?.map(unsigned).transpose()?,
            }),
            "stale" => Ok(ReleaseReserved::Stale),
            "held" => Ok(ReleaseReserved::Held),
            "unadopted" => Ok(ReleaseReserved::Unadopted),
            _ => Err(UNREADABLE),
        }
    }

    fn keep_release(
        &mut self,
        allocation: &AllocationId,
        seen: Generation,
        sequence: u64,
        release: &SignedRelease,
        offered: Offered,
    ) -> Result<ReleaseKept, JournalFault> {
        let (seen, sequence) = (signed(seen.0)?, signed(sequence)?);
        let signature: String = release.signature.iter().map(|byte| format!("{byte:02x}")).collect();
        let keep = match offered {
            Offered::OnceQuiet => KEEP,
            Offered::OverWork => KEEP_OVER_WORK,
        };
        let rows = self.call(
            keep,
            &[
                (&allocation.0, Type::TEXT),
                (&seen, Type::INT8),
                (&sequence, Type::INT8),
                (&release.manifest, Type::TEXT),
                (&signature, Type::TEXT),
                (&release.artifact, Type::TEXT),
            ],
        )?;
        match column::<&str>(rows.first().ok_or(UNREADABLE)?, 0)? {
            "kept" => Ok(ReleaseKept::Kept),
            "taken" => Ok(ReleaseKept::Taken),
            "unreserved" => Ok(ReleaseKept::Unreserved),
            "stale" => Ok(ReleaseKept::Stale),
            "held" => Ok(ReleaseKept::Held),
            "unadopted" => Ok(ReleaseKept::Unadopted),
            _ => Err(UNREADABLE),
        }
    }
}
