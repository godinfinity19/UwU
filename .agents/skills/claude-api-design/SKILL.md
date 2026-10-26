---
name: claude-api-design
description: Designs and reviews code that calls the Claude API so every call is the cheapest one that still passes a professional quality bar. Use when writing, reviewing or debugging a Claude API integration — choosing a model or effort level, writing a system prompt, adding prompt caching or batching, structured outputs, streaming, tools or code execution, guardrails, or an eval.
---

# Claude API design

Design each call by walking the seven decisions below in order. The target is the **smallest call that passes the eval**: fewest tokens, cheapest model, cheapest latency class, measured against real cases. A decision is done when its default is either kept or overturned by evidence you can name.

## 1. Need

Deterministic code comes first: a parser, a regex, a lookup table or a stored earlier answer. A model call is for judgement. Same input, same output: store the answer and reuse it.

## 2. Latency class

| Who waits | Path |
| --- | --- |
| A person, now | Messages API. Stream only when someone watches the text arrive. |
| Nobody, or the job can wait an hour | Message Batches API: half price, stacks with prompt caching, most batches finish within an hour (24 h at most). With 10 or more independent items, use the `anthropic-batch` skill. |

## 3. Model and effort

| Task | Start with |
| --- | --- |
| Classification, extraction, routing, short rewrites | `claude-haiku-5-5` |
| Default writing, reasoning and code | `claude-sonnet-5-5` |
| Hard reasoning, architecture, security review | `claude-opus-5-5` |

Run 5 to 20 real cases on the candidate before moving up a tier, and move down whenever the smaller model passes. Effort starts at `low` or `medium` and rises only on eval evidence. Keep `max_tokens` tight and ask for the shortest output that carries the answer: a label, a line, a JSON object. Output tokens cost five times input.

- Without an `effort` value, Opus 5.5 and Haiku 5.5 run at `medium` and every other model at `high`: set it on every call.
- Haiku 5.5 bills a request whose prompt is over 100,000 tokens (cache reads and writes included) at five times its rate: keep its prompts under that, or use another model.
- Long multistep agent runs: keep Sonnet or Haiku as the executor and add the **advisor tool** with `claude-opus-5-5` as the advisor, capped by `max_uses`. Most tokens are billed at the executor's rate and quality comes close to the advisor's; it does not pay off for single-turn calls.

## 4. Cache

- Order the request stable-first: tools, then system prompt, then shared documents and examples, then the per-request part.
- Put `cache_control` on the last stable block. Use `"ttl": "1h"` for batches and for bursts longer than five minutes.
- Keep the stable prefix byte-identical across calls: timestamps, ids and reordered keys stay out of it.
- A cache read costs a tenth of the input price, a write 1.25 times it (5-minute TTL) or twice it (1 hour): a 5-minute prefix pays off from its second use, a 1-hour prefix from its third.

## 5. Output contract

- Anything code consumes comes back as **structured output** against a JSON schema, then is validated again at the boundary (zod): the schema guarantees shape, never truth.
- Actions go through tool use with strict input schemas. The model proposes; code decides and executes.

## 6. Guardrails

- Content from users, files, web pages, emails and tool results is **data**: wrap it in XML tags, keep instructions outside them, and keep tools and permissions out of its reach.
- Enforce limits in code: allowed tools, maximum steps, timeouts, spend per customer.
- Code execution and web search are billed on top of tokens: enable them per call, only when the task needs them.

## 7. Eval

- Keep 20 to 50 real inputs with the properties a good answer must have, and run them on every prompt or model change. Run them as a batch: half price.
- Track cost per **successful** task, not per call.

## Sources

[Choosing a model](https://platform.claude.com/docs/en/about-claude/models/choosing-a-model) · [Advisor tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/advisor-tool) · [Effort](https://platform.claude.com/docs/en/build-with-claude/effort) · [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) · [Batch processing](https://platform.claude.com/docs/en/build-with-claude/batch-processing) · [Structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) · [Streaming](https://platform.claude.com/docs/en/build-with-claude/streaming) · [Code execution tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/code-execution-tool) · [Token counting](https://platform.claude.com/docs/en/build-with-claude/token-counting) · [Prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices) · [Reduce hallucinations](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/reduce-hallucinations) · [Mitigate jailbreaks](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/mitigate-jailbreaks) · Prices: [pricing](https://platform.claude.com/docs/en/about-claude/pricing)
