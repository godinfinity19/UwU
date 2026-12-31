//! The race's Postgres, as `scripts/sql-race/ops-journal.sh` names it in the environment: its socket folder and
//! database in `UWU_OPS_TEST_DATABASE`, and its superuser for what no door does.
#![allow(dead_code, reason = "each test binary that names this module uses a part of it")]

use tokio::runtime::{Builder, Runtime};
use tokio_postgres::types::ToSql;
use tokio_postgres::{Client, NoTls};
use uwu_ops::{AllocationId, ProviderRef};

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

    /// The state wanted of the allocation `server` as the caller last saw it, at generation `seen`, under its own
    /// organization; a server to keep is wanted on terms it could be ordered on. The door's own word comes back.
    pub fn wants(&self, server: &AllocationId, seen: i64, state: &str) -> String {
        self.text(
            "select public.ops_desire(s.id, s.org_id, $2, $3, o.provider, o.product, o.region, o.cents, o.payment)
               from public.managed_servers s
               left join (values ('running', 'contabo', 'V153', 'EU', 600, 'payment-journal'))
                 o (desired, provider, product, region, cents, payment) on o.desired = $3
              where s.id = $1::text::uuid",
            &[&server.0, &seen, &state],
        )
    }

    /// The provider answered the command, taking it under a reference or refusing it: its receipt says so, as the
    /// program that sends commands writes it (migration 0061), with the day a cancelled server ends on.
    pub fn answered(&self, intent: u64, taken_as: Option<&ProviderRef>) {
        let intent = i64::try_from(intent).unwrap_or_else(|_| panic!("intent {intent}"));
        self.run(
            "insert into public.ops_dispatches
               (intent_id, org_id, kind, provider, product, region, monthly_cents, payment,
                answer, provider_ref, ends_on, answered_at)
             select i.id, i.org_id, i.kind, o.provider, o.product, o.region, o.cents, o.payment,
                    case when $2::text is null then 'refused' else 'accepted' end, $2::text,
                    case when $2::text is not null and i.kind = 'cancel' then current_date + 30 end, now()
               from public.ops_intents i
               left join (values ('create', 'contabo', 'V153', 'EU', 600, 'payment-journal'))
                 o (kind, provider, product, region, cents, payment) on o.kind = i.kind
              where i.id = $1",
            &[&intent, &taken_as.map(|reference| &reference.0)],
        );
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
