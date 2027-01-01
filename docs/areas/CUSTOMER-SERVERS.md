# Customer servers

The machine a customer's automations run on, from its order to its return. **Read this before you touch ordering a
server, handing one over, taking one back, the Rust programs, or a card on `/platform`.**

Every area: [the map](../PRODUCT.md#the-areas).

## What it is for

We sell a customer a server of their own (ADR-056), ordered from the company's account with a provider (ADR-081). In
managed mode we install the engine and keep it closed; in self-managed mode the customer installs it and can take our
access away (ADR-080). It has its own document because its mistakes cannot be taken back: a second order is money, a
wipe is a customer's data, and a server has exactly one holder at any moment.

Four programs share the work. The product decides and records, Rust Ops carries an order or a handover through, the
gateway alone speaks to the hosting provider, and Rust Agent sits on the server and installs what was signed for it.

## Its borders

| Not here | There |
| --- | --- |
| The engine on the server: its key, its health, its workflows | [Engines](ENGINES.md) |
| The media service on it | `addons/media/README.md` |
| Whether a customer may install one more product on it | [Products and rights](PRODUCTS.md) |
| The machines the company runs its own product on | [Infrastructure](INFRASTRUCTURE.md) |
| How the journal's tables are written and proven | [Accounts and data](DATA.md) |

## Its rules

- **The database refuses a second order** (ADR-180). No program counts on its own memory for that. A server that is
  there already is never ordered again: while its record has an address, a create is refused (`has-address`), and what
  becomes of it is a person's to say.
- **One way to the hosting provider:** a signed command to the gateway `uwu-provider`, on Rust Ops' own machine
  (ADR-190, ADR-249). It alone holds the provider's keys, three of them, each for its own work. The site, its pages,
  Rust Ops and the agent never speak to a provider. Another provider is an adapter behind `servers::Provider`
  (`runtime/provider/src/servers.rs`).
- **A limit is written twice and counted twice:** in `ops_limits`, from the receipts, and in the gateway's own file,
  from its own record. An order, an end or a wipe passes both or is not sent, and a limit nobody wrote allows nothing
  (ADR-249).
- **A server is counted until the day it ends has passed,** in both. That the provider's list lacks one is no end of it:
  while nobody ended it, every order waits for a person. One that stands without the last day it had counts again, and
  holds every order until a person has looked (`runtime/provider/src/gate/count.rs`, ADR-249).
- **A try is spent only by a command that left for the provider, or may have.** Whatever is turned down before it left,
  for a full limit, a door that did not answer or a provider that did not let the gateway sign in, gives its attempt
  back and is asked for again, an hour apart at most, until there is room or nobody wants it (ADR-249).
- **What a person was told of the gateway's record stays in it.** The mark of how far it was mailed is Root's to write
  (`runtime/provider/src/ledger/mark.rs`). A record that lacks a line of it is told whole again, and the gateway starts on
  none but a newer one, which a person opens (ADR-249).
- **Nobody signs in to a managed host.** Its first boot masks SSH before it listens and locks every password before it is
  ready (`runtime/provider/src/first_boot/script.rs`). Nothing of ours may come to need a sign-in there: the agent asks
  outward, Root's work is its units', and a person comes by the provider's rescue system (ADR-249).
- **A wish names what it costs:** the product asks for a server on whole terms, and one that waits or was not met in its
  hour is told to a person by the site's minute (`app/src/lib/ops/undone-wishes.ts`).
- **What may have reached the provider is never sent again on a guess.** It is looked up, or a person settles it
  (ADR-190, ADR-209). An end alone settles without one: a server that still stands without a last day an hour after it was
  asked to end was not ended, and the end is sent again (`runtime/provider/src/gate/outcome.rs`, ADR-249).
- **The first server is ordered, looked at and ended by the runbook,** `runtime/provider/deploy/README.md`, and by its two
  scripts: a wish and its end, never a press in the provider's panel.
- **Who holds a server is one row, moved through one database door,** from the revision its caller saw, along the
  diagram in `runtime/ops/tests/contract/authority/moves.txt`. A new move changes that file, the Rust machine and the
  SQL function together (ADR-197).
- **Work starts under the server's lease,** `startFenced`, and a server is drained on its engine's own word. Silence is
  not quiet (ADR-199, ADR-200).
- **A person's move is made by that person:** an owner's in their own session, freshly signed in, an operator's on
  `/platform` under their name (ADR-221). What no program can settle becomes a card there (ADR-201).
- **A returning server is wiped by one command,** under its owner's approval, once (ADR-209). Both limits stand at no
  wipe a day until an approval of its own exists, and opening them is the owner's (ADR-249).
- **An agent is let in once, by a key it made itself** (ADR-206), and it can install only a release signed for that one
  server (ADR-227). The key that signs releases stays off every managed host and is never the key that signs commands.
- **An agent that waits for a person is heard by its silence alone.** The minute tells a person, once, of a host that
  stopped asking and of a release that never ended (`app/src/lib/ops/missing-agents.ts`). Whatever new makes the agent
  wait shows as one of the two.
- **Both languages read one set of fixtures** in `runtime/ops/tests/contract` and `runtime/agent/tests/contract`. A
  change to what is said on the wire changes both sides and the fixture in one commit.
- **A component changes what it runs by in its own unit alone,** as it is started on it. Root's install only tells it, in
  the host's memory: a release that stops on another step, or a power cut, leaves it with what it ran, and an engine
  counts as moved on only from images it may have been started on (`runtime/agent/src/take.rs`, `ran.rs`).
- **What the agent may run is held to the add-on's own file.** A change to `addons/media/compose.yaml` changes
  `runtime/agent/deploy/stacks/media.yaml` too, or names what a managed host does without
  (`runtime/agent/tests/shapes.rs`).
- **A managed engine drops a run that passed at its next minute,** `EXECUTIONS_DATA_PRUNE_HARD_DELETE_INTERVAL` in
  `runtime/agent/deploy/stacks/engine.yaml` (ADR-241). A failed one stays its 14 days.
- **Secrets reach the Rust programs as systemd credentials,** settings as the environment, and neither a log line nor a
  screen names a host or an address (ADR-192, ADR-087).

## Where its code lives

| Path | What |
| --- | --- |
| `app/src/lib/ops` | The product's side: the agents' door, the watch over wishes and silent hosts, the freeze, the drain, the lease, reviews and stops |
| `app/src/lib/platform` | Who is a platform administrator, and the words of `/platform` |
| `app/src/app/(dashboard)/servers`, `app/src/app/(dashboard)/platform` | The customer's page, and the operator's |
| `app/src/app/api/ops`, `app/src/app/api/internal/handover`, `app/src/lib/live/handover-dispatch.ts` | The doors, and the minute that freezes, drains, and tells of an agent nobody hears from |
| `runtime/ops` | Rust Ops: orders, desired states, handovers, returns, signed releases |
| `runtime/provider` | The gateway that alone holds the hosting provider's keys and checks every order, end and wipe for itself (ADR-249) |
| `runtime/agent` | Rust Agent, its units, and the stacks it may install |
| `runtime/protocol`, `runtime/database`, `runtime/listener`, `runtime/settings`, `runtime/.cargo` | What the programs share: the signature and its client, the connection to our PostgreSQL, the HTTP listener Vault Runtime answers on, what the service manager hands a program, and the workspace's build settings |

`/platform` is shared: its Vault cards are in the table of [Products and rights](PRODUCTS.md), and the longer path wins.

## Built, not running yet

Rust Agent, and every step of Rust Ops past watching. What each one waits for is in `REMASTER-PLAN/HANDOFF.md`; a page
or a reply never says a customer can have them before that file does.

## A host that waits for a person

We are told once: of a release that has not ended after a day, or of a host that has asked nothing for six hours. The
host's own log says which case it is (`journalctl -u uwu-agent`), and the way out is Root's, on that host, come to by the
provider's rescue system, since nobody signs in to it:

- `release_halted` with `unexplained_journal`: the folder kept for release N under `/var/lib/uwu-agent/releases` holds
  another signed paper than the one that was begun. Move that folder aside and restart `uwu-agent`; it takes the release
  back by itself.
- `release_halted` with `incompatible`: the agent was replaced by a version the begun release does not admit. Put the
  program that ran before back at `/usr/local/bin/uwu-agent` and restart it.
- `release_halted` with `other_server`: `/etc/uwu-agent/enrollment.json` names another server. Install the host anew.
- `refused`, with what the program will not run with, its journal included: it has ended, and nothing starts it again
  until that is mended.

## What it touches

- **Database:** `managed_servers`, and the journal: `ops_allocations`, `ops_intents`, `ops_dispatches`, `ops_desires`,
  `ops_authority_moves`, `ops_reports`, `ops_starts`, `ops_agents`, `ops_releases`. Its rows are kept for good.
- **The order of a handover and of a return, step by step:** `NewVisionRust/MASTER-PLAN.md` §6.
- **What a customer may do on a managed engine** is a licence question that is still open: `PRD-11`.
- **Traps:** search `ISSUES.md` §3 for `Rust Ops`, `systemd`, `tokio` and `Postgres`.

## How a change is proven

- `npm run runtime:test`. A changed statement: `npm run runtime:test:postgres`. A changed dependency: `npm run
  runtime:deny`.
- `cd app && npx vitest run src/lib/ops src/test/fenced-starts.test.ts src/test/sql`
- A change to the agent's first boot: `npm run agent:build` in `app/`, then `bash runtime/agent/tests/first-boot.sh`.
- Nothing here is tried against a customer's server first.

**Skills:** `uwu-ops-handoff`, `uwu-build-linux`, `rust-best-practices`, `rust-async-patterns`, `uwu-api-contracts`.
