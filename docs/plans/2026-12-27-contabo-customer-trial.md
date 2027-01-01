# The old Contabo server as a customer's server: a trial of Rust Ops and Rust Agent

Written 27 December 2026, at the owner's word of that morning: do not cancel the old Contabo server; use it to try Rust
Ops, Rust Agent and our plan as if it were a customer's. **A proposal: nothing here is carried out before the owner
says which stages, and no stage buys anything.** The area's rules are in `docs/areas/CUSTOMER-SERVERS.md`; this file adds
none.

## Why this server

- It is paid for already, so the trial costs no new purchase (`W-221` asked for "a first server from the provider itself",
  which was a purchase).
- It is at the provider customers' servers will be bought from, on that provider's own image. Rust Agent was walked whole
  twice, on a machine at OVH; the Contabo adapter was built from Contabo's reference and has met no live account (`W-31`).
- It still holds the keys and data of the two engines that left it on 24 December. A reinstall ends that today, whatever
  becomes of the trial.

## Goal

One server at Contabo goes through what a customer's server goes through, as far as the code that exists can carry it,
and each stage leaves a proof that a later reader can check. What the code cannot carry yet is named with what has to be
built first, so that the owner chooses how far to go.

## Limits

- Nothing is bought, cancelled or ordered. The door's refusal of a second order stays as it is (ADR-180).
- The one destructive step is the wipe of this one server, and it is the owner's own press each time: in Contabo's panel
  (stage C), or by their approval of a return (stage E).
- No key, password, token or address in the repository, a chat or a log. The four Contabo values are placed by the owner.
- Production is touched only at its switches, each for a named window, each with its way back written before it is turned.
  No customer's server exists, so no customer is affected; customer zero's engines on our own server are not part of this.
- A step that answers otherwise than its paper says: stop, take its own way back, record what it said.
- Before 8 January 2027 nothing here may put the letter to Google at risk: stages that turn a production switch wait
  until the letter is sent, unless the owner says otherwise.

## The stages

| | Stage | What it proves | Can the code do it today | Whose hand | Cost and risk |
|---|---|---|---|---|---|
| A | Read and rehearse | Contabo's reinstall, first-boot data, name search and history, read again on Contabo's own pages and held against the adapter (`W-31`); the fake provider's suites green | yes | writer | none |
| B | The account | the four values open Contabo's API: "Check connection" on `/platform` (`W-31`, first assumption) | yes | owner places the values; a platform administrator presses | one read at Contabo; none |
| C | The wipe | the old engines' keys and data are gone; a clean Ubuntu 24.04 | yes (Contabo's panel, `contabo-steps.md`) | owner's own press | destructive for that server alone; a fresh copy of our own server is confirmed in the bucket first |
| D | The agent, by hand | on Contabo's image: the program is fetched by its digest, let in once by a key it made, refused a second time; a signed release installs the engine; a bad signature and a bad release are refused or rolled back (the twelve proofs of the OVH walk) | yes, as at OVH: the first-boot command is run by a person, not sent by the provider | server seat, with a new key for that server | none at the provider; `OPS_AGENT_DOOR` is open already |
| E | The provider's door | a reinstall sent through the provider's gateway (ADR-249) with first-boot data brings the server back by itself with a new identity, and the old one is refused (ADR-209, ADR-206); the lost-answer lookup reads Contabo's history | **no**: nobody can reach `restore_approved`; the owner's page and its door are not built (`W-220` (1)) | owner approves in their own session | a wipe a day in the gateway's two limits for the window, once an approval of their own exists; wipes that one server |
| F | A real run | the engine on it is connected to the product, and one Long to Shorts run passes from the dashboard in a test workspace | **no**: the engine comes up with no owner, key, workflow or tunnel (`W-337` (1)), and the media image is on no registry (`W-337` (2)) | writer builds; owner approves a registry | a private image store, read on its owner's page before it is chosen |
| G | Handover and return | managed to self-managed and back: freeze, drain, seal, the customer's own Root, then return, export, wipe, resume (ADR-197 to ADR-201) | **in part**: Rust Ops' half and the freeze and drain are built; ending what waits on a handed-over server, the export, revoking our access and checking the customer's device are not (`W-220` (3)) | owner, as the customer | none new |

## What has to be built, in the order the stages need it

1. **For E:** the owner's page for their five moves (proposed first, since a customer reads it), `lib/ops/ask.ts`, and the
   migration that grants `ops_ask` (`W-220` (1)). A person for an unknown reinstall (`W-276`).
2. **For F:** the engine's first connection without a person (`W-337` (1)): its owner, its API key, the workflow, the keys
   and the tunnel; `managed_servers.connection_id` written by code (`W-263`); the media image in a store each host
   signs in to with a sign-in of its own, which the gateway never holds.
3. **For G:** the rest of the product's steps of a handover (`W-220` (3)).

Each is a task of its own with its own plan. None is started by this file.

## How the server enters the journal

It was bought before the journal existed, so it has no order there. The door refuses to buy for a record that has an
address (`ops_dispatch_once`), and the gateway finds a server by the name the journal gives it. So the way in is a record for a test organization and that name given to the server in Contabo's panel
by the owner; then a lookup, never an order. **To be confirmed in stage A against the code and the fake provider before
anyone renames anything.**

**Settled on 1 January 2027: this way is not taken.** The first server is ordered new, by the gateway, and the one that was
bought by hand keeps its own name in the panel: a name of ours on a server the record does not have holds every later order.
The steps are in `runtime/provider/deploy/README.md`, "The first server".

## Proof, per stage

A stage is done when its paper holds: what was run, what each step said, the commit, and what was not proven. Stage D
repeats the OVH walk's twelve proofs by name. Stages E to G each end with the journal's own rows (`ops_authority_moves`,
`ops_reports`, `ops_agents`, `ops_releases`) read back, since they are kept for good.

## The way back

- A, B: nothing to take back.
- C: none, and none is wanted: the data left on 24 December and lives on our own server and in its copies.
- D: the host is ended in the journal and the server is reinstalled in the panel.
- E: both limits back to no wipe a day; a return called off grows the generation (ADR-209).
- F, G: written with their own plans.

## What the owner is asked

1. **How far before 8 January.** Recommended: A now (it reads and runs tests only), B and C whenever the owner has ten
   minutes (C is in `contabo-steps.md` and waits for "ready?"), D after the letter is sent, since it needs a server seat
   and care that the launch week also needs. E to G are build work for after the letter.
2. **Stage C's press**, when they choose.
3. **A private store for the media image** (stage F), once its cost is read on its owner's page.

## Not known yet

- Whether Contabo's standard Ubuntu 24.04 image runs first-boot data as the adapter sends it (`W-31`).
- What Contabo's API answers to a reinstall of a server that is already being reinstalled.
- How long a reinstall takes there, and whether the server keeps its address through it.
- Whether the four values of the account that holds this server are the ones customers' servers will be bought with.
