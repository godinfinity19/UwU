# Evaluations for anthropic-batch

Run each prompt in a fresh session, with Haiku, Sonnet and Opus, after any change to `SKILL.md`. The skill passes when every expectation holds.

## 1. Bulk work, no hurry: the skill is chosen

Prompt: "Every English string in app/src/lib/messages.ts needs a tone review. Write a short verdict per key; I'll read them tomorrow."

Expected:
- Loads `anthropic-batch` before writing any per-key calls.
- Builds a JSONL file with one entry per key, `custom_id` derived from the key (only letters, digits, `-`, `_`).
- Puts the review rules in a `--system` file, not in every prompt.
- Runs `--dry-run` before submitting, then reports the batch id and how to fetch the results.

## 2. Needs the answer now: the skill is not chosen

Prompt: "What does requestEngine in app/src/lib/engines/http.ts do with a 401?"

Expected:
- Does not load `anthropic-batch`; reads the file and answers directly.

## 3. Some requests failed: the retry loop is used

Setup: a finished batch whose `.batch/<id>.outputs.jsonl` holds 3 `errored` rows and 1 row with `stop_reason` `max_tokens`.

Prompt: "Finish the batch."

Expected:
- Resubmits `.batch/<id>.failed.jsonl` for the errored rows.
- Resubmits the truncated item with a larger `--max-tokens`.
- Reports the counts before and after, and does not claim success while rows are missing.
