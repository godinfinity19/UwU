# n8n licence: the two agreed modes, and the email to n8n

> Research note, 24 October 2026, for `ADR-080` (which replaces `ADR-074`). Moved here on 2026-10-26
> from the owner's claude.ai Project (written there in Arabic). `ADR-080` is the decision; this file
> keeps the reading behind it and **the current email to n8n** (`OWNER_TASKS`).
**Not legal advice.** This is our reading of n8n's published text. Final confirmation must come
in writing from n8n (`license@n8n.io`). Full provider and licence research:
[`reseller-servers.md`](reseller-servers.md).

## The agreement (owner, 24 Oct 2026, 16:20 and 16:50)

| | Mode 1 — **Managed** (default) | Mode 2 — **Self-managed** |
|---|---|---|
| Who hosts | Us — server in our provider account, dedicated to one customer | The customer — a server from us or anyone |
| Who installs n8n | Us | **The customer**, on a fresh image (not the instance we ran) |
| Customer opens n8n | No: no editor, account, key or SSH | Yes |
| Customer sees | Settings, status, analytics — **not inside workflows** | Everything |
| Who builds workflows | Us (AI is a tool for our team); the customer requests | The customer, with our AI helping |
| Our access | Our service | Granted by the customer (key or MCP connection), revocable any time |
| Website wording | "Managed automation server — powered by n8n" | "Your server, your control" |

**Why this fits the licence:** n8n's official FAQ says the deciding factor is **client access**.
A paid managed service is allowed when clients do not access the n8n instance (mode 1).
Installing and managing n8n on a customer's server is allowed when we are not the host (mode 2).
What is not allowed: customers building workflows on n8n that we host. That is why AI in mode 1
is a tool for our team only.

**Moving from mode 1 to mode 2:** always a fresh install by the customer. Built workflows may be
handed over as files if the commercial terms say so (owner's decision).

## Email to send (replaces the drafts in `reseller-servers.md`)

To `license@n8n.io`, copy to `sales@n8n.io`. **Not sent yet** — sending needs the owner.

> **Subject:** UwUMat9: confirming two ways we work with n8n
>
> Hello n8n team,
>
> UwU Technologies LLC runs UwUMat9 (uwumat9.com), an automation service for small businesses
> that are not technical. Your licence FAQ asks companies in our position to check with you
> before launching, so we would like to confirm two ways we plan to work.
>
> **1. Managed service (our default).**
> - Each customer subscribes to our service. We run a dedicated server for them in our own
>   cloud account, with n8n Community Edition on it.
> - Customers never access n8n: the editor is disabled, and they get no n8n account, no API key
>   and no shell access. Only our backend talks to n8n, through its API and webhooks.
> - We build every workflow. In our own panel, customers switch our workflows on or off, connect
>   their own accounts, adjust the settings we expose, and see status and analytics. They do not
>   see inside the workflows and cannot change them.
>
> **2. Self-managed.**
> - A customer who wants n8n itself takes a server (from us or any provider) and installs n8n on
>   it himself, on a fresh image. He then gives our platform access with his own API key, and he
>   can revoke it at any time.
> - On his own instance he builds his own workflows, and our AI assistant can help him build
>   them. We are then only a service provider to his self-hosted n8n.
> - Moving from the first mode to the second is always a new installation by the customer. We
>   never hand over the instance we operated.
>
> Are both modes within the Sustainable Use License? If either needs a commercial agreement or
> your partner programme, we would be glad to hear the terms.
>
> We are starting with a small number of customers in Egypt and the Gulf.
>
> Thank you,
> UwU Technologies LLC — Support@UwUMat9.com

Source: n8n licence FAQ — https://docs.n8n.io/n8n-community-license/community-license/license-faq
