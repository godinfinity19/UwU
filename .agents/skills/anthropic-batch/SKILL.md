---
name: anthropic-batch
description: Sends many independent Claude prompts through Anthropic's Message Batches API at half the price of normal calls, outside the normal rate limits, with results usually within an hour (24 hours at most). Use when a task needs about 10 or more independent model calls whose answers are not needed this minute, such as bulk translation or copy review, classifying or summarising many files or rows, generating test data, running evals, or reviewing many files one by one, instead of looping over normal calls or fanning out subagents.
---

# Anthropic Message Batches

`scripts/batch.mjs` submits a file of prompts as one batch, waits, and writes the answers to `.batch/` (gitignored, because it holds prompts and output).

## Use it, or not

Use a batch when every item stands alone and nobody waits on the answer: translating or reviewing many `lib/messages.ts` keys, summarising or classifying many files, issues or rows, generating fixtures, running an eval set, reviewing files independently.

Do not use it when the next step depends on the answer now, when an item needs local tools (files, shell, this repository's MCP servers), for a back-and-forth conversation, or for a handful of calls. Then call normally or use a subagent.

A batch request can still use Anthropic's server tools (web search, web fetch, code execution, the MCP connector for public HTTP servers): pass them in a `params` entry.

## Requirements

- `ANTHROPIC_BATCH_API_KEY` set in the environment, a key from the Claude Console. It has its own name because Claude Code and other agents sign in with `ANTHROPIC_API_KEY` when it is set; that name is still read as a fallback. The key OpenCode stores is not visible to scripts; never write a key into a file.
- Node 22 or newer. No install step.

## Workflow

Copy this checklist and tick it off:

```
- [ ] 1. Write the input file (JSONL, one request per line)
- [ ] 2. Put the instructions shared by every item in a separate text file
- [ ] 3. Dry run: node .agents/skills/anthropic-batch/scripts/batch.mjs submit input.jsonl --system shared.txt --dry-run
- [ ] 4. Submit: the same command without --dry-run; note the batch id
- [ ] 5. Wait: batch.mjs wait <id>  (or keep working and check batch.mjs status <id>)
- [ ] 6. Fetch: batch.mjs results <id>, then read .batch/<id>.outputs.jsonl
- [ ] 7. If anything failed: batch.mjs submit .batch/<id>.failed.jsonl, then repeat 5-6
```

Run the commands from the repository root; `.batch/` is created there.

## Input

Simple entries are completed from the command line options:

```jsonl
{"custom_id": "home-hero", "prompt": "Review this English line for tone: ..."}
{"custom_id": "home-cta", "prompt": "...", "max_tokens": 300, "system": "Extra rule for this item only"}
```

Full entries are sent as written, for anything the options do not cover (tools, images, a different model per item, beta features):

```jsonl
{"custom_id": "file-07", "params": {"model": "claude-opus-5-5", "max_tokens": 4000, "messages": [{"role": "user", "content": "..."}]}}
```

`custom_id` is 1-64 letters, digits, `-` or `_`, unique in the batch; results come back in any order and are matched by it. A missing id becomes `req-000001`, `req-000002`, and so on.

## Options for `submit`

| Option | Meaning |
| --- | --- |
| `--model <id>` | Model for simple entries; default `claude-sonnet-5-5` |
| `--max-tokens <n>` | Default `2048`; keep it tight, output is the expensive part |
| `--system <file>` | Shared instructions, sent first in every request with `cache_control`, so they are cached |
| `--cache-ttl 5m\|1h` | Use `1h` for large batches that may take longer than a few minutes to work through |
| `--effort <level>` | `low` to `max`; bulk work rarely needs more than `low` or `medium` |
| `--beta <names>` | `anthropic-beta` header, for beta features used in `params` |
| `--dry-run` | Validate and print the first request; send nothing |

## Keeping it cheap

- Batch pricing and prompt caching stack. Keep the shared text byte-identical across items and put the per-item part last.
- Pick the cheapest model that passes: Haiku for classification and extraction, Sonnet by default, Opus only for hard reasoning. Try five items with each before sending thousands.
- Ask for short, structured answers (one line, a label, JSON) so output stays small and easy to check.

## Reading results

`results` writes three files under `.batch/`:

- `<id>.outputs.jsonl`: one row per request, `custom_id`, `type` (`succeeded`, `errored`, `canceled`, `expired`), `stop_reason`, `text` or `error`
- `<id>.results.jsonl`: Anthropic's raw results
- `<id>.failed.jsonl`: the original requests that did not succeed, ready to submit again

Check the output before using it: count the rows against the input and read a sample. `stop_reason` of `max_tokens` means the answer was cut; resubmit those with a larger `--max-tokens`. Results stay downloadable for 29 days, and batches are visible to the whole Console workspace.
