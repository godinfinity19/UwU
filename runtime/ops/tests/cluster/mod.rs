//! The race's Postgres, as `scripts/sql-race/ops-journal.sh` names it in the environment: its socket folder and
//! database in `UWU_OPS_TEST_DATABASE`, and its superuser for what no door does.
#![allow(dead_code, reason = "each test binary that names this module uses a part of it")]

use tokio::runtime::{Builder, Runtime};
use tokio_postgres::types::ToSql;
use tokio_postgres::{Client, NoTls};
use uwu_ops::AllocationId;

pub fn environment(name: &str) -> String {
    std::env::var(name)
        .unwrap_or_else(|_| panic!("run scripts/sql-race/ops-journal.sh: it boots the Postgres these tests need"))
}

pub fn database() -> String {
    environment("UWU_OPS_TEST_DATABASE")
}

/// The cluster's superuser, for what no door does: a server to adopt, the clock moved under the rows, a lock held.
pub struct Admin {
    runtime: Runtime,
    client: Client,
}

impl Admin {
    pub fn connect() -> Admin {
        let runtime = Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap_or_else(|e| panic!("runtime: {e}"));
        let settings = format!("{} user=postgres", database());
        let (client, connection) = runtime
            .block_on(tokio_postgres::connect(&settings, NoTls))
            .unwrap_or_else(|e| panic!("admin connect: {e}"));
        runtime.spawn(connection);
        Admin { runtime, client }
    }

    pub fn run(&self, sql: &str, params: &[&(dyn ToSql + Sync)]) -> Vec<tokio_postgres::Row> {
        self.runtime
            .block_on(self.client.query(sql, params))
            .unwrap_or_else(|e| panic!("{sql}: {e}"))
    }

    /// Several statements in one session, for a change no single statement makes.
    pub fn batch(&self, sql: &str) {
        self.runtime
            .block_on(self.client.batch_execute(sql))
            .unwrap_or_else(|e| panic!("{sql}: {e}"));
    }

    pub fn text(&self, sql: &str, params: &[&(dyn ToSql + Sync)]) -> String {
        let rows = self.run(sql, params);
        rows.first()
            .and_then(|row| row.try_get::<_, String>(0).ok())
            .unwrap_or_else(|| panic!("{sql}: no text"))
    }

    /// The first column of the first row as text, or the database's code when it refuses the statement: a refusal
    /// by name is a door's answer too.
    pub fn answer(&self, sql: &str, params: &[&(dyn ToSql + Sync)]) -> Result<String, String> {
        match self.runtime.block_on(self.client.query(sql, params)) {
            Ok(rows) => Ok(rows
                .first()
                .and_then(|row| row.try_get::<_, String>(0).ok())
                .unwrap_or_else(|| panic!("{sql}: no text"))),
            Err(e) => Err(e
                .code()
                .map(|code| code.code().to_owned())
                .unwrap_or_else(|| panic!("{sql}: {e}"))),
        }
    }

    /// A new server of some organization, not yet in the journal.
    pub fn server(&self) -> AllocationId {
        self.run(
            "insert into auth.users (id, email) values (gen_random_uuid(), 'ops-' || gen_random_uuid() || '@example.com')",
            &[],
        );
        AllocationId(self.text(
            "insert into public.managed_servers (org_id, provider)
             select id, 'ovh' from public.organizations order by created_at desc limit 1 returning id::text",
            &[],
        ))
    }

    /// A server whose handover waits on Rust Ops alone, at revision 1: adopted, its owner's ask made and its intake
    /// reported frozen by the product.
    pub fn frozen_server(&self) -> AllocationId {
        let server = self.server();
        self.run("select public.ops_adopt($1::text::uuid)", &[&server.0]);
        let moved = self.text(
            "select public.ops_move_by($1::text::uuid, 0, 'request_handover', 'handover_requested', gen_random_uuid())",
            &[&server.0],
        );
        assert_eq!(moved, "moved");
        let reported = self.text(
            "select public.ops_report(a.server_id, a.org_id, 1, 'intake_frozen', null, null) from public.ops_allocations a
              where a.server_id = $1::text::uuid",
            &[&server.0],
        );
        assert_eq!(reported, "written");
        server
    }
}
