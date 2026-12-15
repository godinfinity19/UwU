# Long to Shorts as one deep n8n workflow: what n8n 2.47.3 allows, and the shape chosen

Written 2026-12-13 for the build of ADR-115 (ADR-163 records the decision). The research subagent's report (Opus 5.5,
medium) is a claim; every fact the build leans on was re-read by me in n8n's own source **at the tag `n8n@2.47.3`**,
the version customer zero and the reviewer's engine run. A line marked *(agent)* is the agent's word, not re-read.

## What was re-read at the tag

| Fact | Where | What it means for us |
|---|---|---|
| A waiting execution is resumed at `/webhook-waiting/<execution id>/<suffix>`, and the resume token is checked by comparing the `signature` query value with `execution.data.resumeToken` (`timingSafeEqual`); it is an opaque random value, not an HMAC over the path | `packages/cli/src/webhooks/waiting-webhooks.ts` (`validateToken`, `executeWebhook`) | A suffix can be added to the path without breaking the signature |
| The node resumed is the execution's `lastNodeExecuted`, and the request must match that node's restart webhook by method **and** path (`webhook.path === (suffix ?? '')`); no match answers 404 | same file (`getWebhookExecutionData`) | A wake for one stage can never resume another stage's Wait node: each Wait node carries its stage as its suffix |
| A running execution answers 409 «is running already»; a finished one 409 «has finished already» | same file | A wake that arrives before the workflow has parked is refused and tried again (the service's existing schedule, `engine.py`) |
| The Wait node's suffix is `options.webhookSuffix` (string, no expression), versions 1 and 1.1; its restart webhook's path is that suffix | `packages/nodes-base/nodes/Wait/Wait.node.ts` | The JSON shape of each stage's Wait node |
| `$execution.resumeUrl` is `<waiting base>/<execution id>?signature=<runExecutionData.resumeToken>` | `packages/core/src/execution-engine/node-execution-context/utils/get-additional-keys.ts` | One address per execution; the token is carried over each time the run data is rebuilt (`workflow-execute.ts`, lines 232 and 360), and every step request sends the address as it stands anyway |
| In `responseNode` mode the request is answered when the Respond to Webhook node runs; an execution that never reaches one is answered with an empty body; a stored binary (filesystem mode) is streamed from the binary store and its file removed after | `packages/cli/src/webhooks/webhook-helpers.ts` (lines 436-470, 1277-1299, 1546-1555) | The three doors answer as they do today; a clip still passes through n8n's binary store (ISSUES `W-57`) |
| The Switch node, version 3.2: `rules.values[]`, each a filter `conditions` object (`version: 2` from 3.2), `renameOutput`, `outputKey` | `packages/nodes-base/nodes/Switch/V3/SwitchV3.node.ts` | The kind router's JSON shape |
| `n8n unpublish:workflow --id=<id>` exists; publish and unpublish end by saying when the change applies («A running n8n applies this change shortly…» or «Restart n8n to apply this change to a running instance.»); republishing a published workflow from the CLI is refused when the publication service is off | `packages/cli/src/commands/{publish,unpublish}/workflow.ts`, `cli-workflow-publisher.ts` | The install unpublishes the old second workflow before it publishes the one, and checks the closing line instead of the opening one |
| `n8n list:workflow --active=true --onlyId` prints the published workflows' ids, one a line | `packages/cli/src/commands/list/workflow.ts` | How the install knows the second workflow is still published |

## What the agent reported and I did not re-read

- *(agent)* Several Webhook triggers in one workflow each start their own execution; n8n's documentation does not say it
  in so many words, and our own second workflow has held two doors since 2026-11-13.
- *(agent)* A community report against 2.0.0-rc.4 and 2.2.1 says a Respond to Webhook node answered «success: true» in a
  workflow that also holds a Wait node set to resume on a webhook call. The 2.47.3 code above sends the Respond node's own
  answer, and the start door, whose Respond node runs before its Wait node, has answered with a run id on customer zero
  since 2026-11-11. The other two doors share a workflow with Wait nodes for the first time now: **measured on customer
  zero before the second workflow is deleted**, as ADR-115 already said.
- *(agent)* Retry On Fail allows at most five tries and five seconds between them; an Error Trigger in a workflow makes the
  workflow its own error workflow and runs only for executions that were not started by hand; a Code node in 2.x runs in a
  task runner with no file system, no network and no environment.
- *(agent)* Every published example (n8n.io templates 9867, 11584, 5698; `mismai-li/n8n-youtube-to-shorts-workflow`, 140
  stars) waits for a long job by polling, or runs ffmpeg on the n8n host itself; none resumes a Wait node from a callback.
  A Wait node inside Loop Over Items has a forum report of an item worked twice. We wake each Wait node once, from the
  service, and loop over nothing.

## The shape chosen

**The workflow conducts; the media service is a toolbox that keeps the heavy state.** A clips run is opened `stepped`:
the service plans it and then starts each stage only when the workflow asks for that stage, and wakes the workflow at that
stage's own Wait node when the stage ends, with what the stage found (each clip's facts in numbers and plain words). So
every stage of a run is a node the owner reads in n8n, with its own time limit and its own decision to go on, while the
work that keeps six processors busy (fetching sections six at once, finding presenters three at once, mastering sound on
its own thread beside the render) stays inside the service, unchanged.

Rejected:

- **A loop over the clips in n8n** (one execution per clip, or a Wait node inside Loop Over Items): one execution parks at
  one node at a time, so the clips would be fetched, framed and checked one after another where the service works three
  and six at once (slower), and the forum reports Waits inside loops working an item twice.
- **Polling** (Wait 30 s, ask, IF): what every example does, and what ADR-098 already refused: hundreds of loop turns in
  the execution's stored data, and the bar no closer to the truth.
- **The steps as separate service jobs with their own state**: the clips run keeps its clips, their sound futures and the
  voice cleaner's jobs across stages; a gate in front of each stage keeps all of that in one place and changes no line of
  how a stage works.
- **A Code node for the request's checks or the moments' rules**: a third copy of rules the service already holds and the
  dashboard holds to the service's source by tests. The workflow runs no code: its decisions are IF and Switch nodes over
  facts the service states.

What it costs: one HTTP call and one wake a stage, eight of each a clips run (counted, not timed yet); the render alone
takes about 135 s a clip (measured, `EXPECTED_PER_CLIP`).
