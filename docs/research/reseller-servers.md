# Reselling servers without prepayment — providers and n8n licensing

> Research note, 23–24 October 2026, for `ADR-080` and `ADR-081`. Moved here on 2026-10-26 from the
> owner's claude.ai Project (where it was written in Arabic) so every tool and model can read it.
> **The provider recommendation in §1 is superseded by `ADR-081`:** the owner chose Contabo, month by
> month, from the company's own account. The rest stands as the research behind that choice.

Research for UwU Technologies LLC (UwUMat9).
**Not legal advice.** Any final decision on the hosting model is confirmed in writing with n8n
(`license@n8n.io`) or a lawyer; any partner programme or price is confirmed with the provider.

Reading order: **§1 is current.** §2 is still valid for the reseller decision and partner
programmes. §3 is still valid for the n8n licence reading. §4 is history.

---

## 1. Prices and post-usage billing (24 Oct 2026, 00:45) — current

**Owner's ask:** compare prices across tiers; a provider that bills **by usage and after** the
customer pays (no prepayment); an **API that creates the server immediately**.

### Hetzner is closed to new customers
- Since **26 June 2026**, Hetzner's status page says creating new cloud servers is **restricted
  for new customers** (and randomly for some existing ones) because of high demand and hardware
  shortage. Still open with no end date when read on 24 Oct.
- **15 June 2026** price rise: CPX22 €7.99 → €19.99, CCX13 €15.99 → €43.49. The cheap CX/CAX line
  "unavailable" since early September.
- The earlier "Hetzner for customer zero" recommendation is **withdrawn**.

### "After the customer pays"
No provider ties its invoice to our customer's payment. What exists is **hourly/per-second
billing, charged at the start of the following month**. If customers pay us at the start of the
month, their money reaches us about a month **before** the provider's invoice. If a customer
stops paying, we delete their server the same day and pay only for hours used.

### Monthly prices by size (read 24 Oct 2026, 00:30–00:45)

| Size | DigitalOcean (Basic) | Akamai/Linode (Shared)¹ | Vultr (Regular · High Perf)² | AWS Lightsail (IPv4) | Scaleway (Paris)³ | Hetzner CPX (EU — closed) |
|---|---|---|---|---|---|---|
| 1 vCPU · 1 GB | $6 | $5 | $5 · $6 | $7 (2 burstable vCPU) | — | €6.49 |
| 1 vCPU · 2 GB | $12 | $12 | $10 · $12 | $12 (2 vCPU) | PLAY2-PICO €10.42 | €11.99 |
| 2 vCPU · 2 GB | $18 | — | — | — | DEV1-S €6.55 | — |
| **2 vCPU · 4 GB** | **$24** | **$24** | **$20** · $24 | **$24** | BASIC2-A2C-4G **€16.79** | €19.99 |
| 4 vCPU · 8 GB | $48 | $48 | $40 · $48 | $44 (2 vCPU) | BASIC2-A4C-8G €37.74 | €35.99 |
| 8 vCPU · 16 GB | $96 | $96 (6 vCPU) | $80 (6 vCPU) · $96 | $84 (4 vCPU) | BASIC2-A8C-16G €75.48 | €69.99 |
| 8 vCPU · 32 GB | — | — | — | $164 | BASIC2-A8C-32G €100.59 | — |
| Dedicated CPU — smallest | CPU-Opt 2/4 GB $42 · Gen. Purpose 2/8 GB $63 | Dedicated 2/4 GB: G6 $36 · G7 $43 · G8 $51.10 | CPU Opt 2/4 GB $40 | Compute-opt 2/4 GB $42 | PRO2-XXS 2/8 GB €40.95 | CCX13 2/8 GB €43.49 |
| High memory — smallest | Memory-Opt 2/16 GB $84 | High Memory 2/24 GB $60 | — | Memory-opt 2/16 GB $74 | — | — |

¹ Secondary source (vpsbenchmarks, Oct 2025); Akamai's official price page did not open.
² Secondary source (vpsbenchmarks, 16 Sep 2026).
³ Official, but **excludes storage and public IPv4**, which cost extra. Scaleway raised some
prices on 1 June 2026 because of memory and storage costs.

**Gap against the owner's target** (2–4 vCPU, 8–16 GB, 50 GB, well under $20/month): none of
the providers above meet it. The cheapest 8 GB tier here is ~$37–48. See open questions.

### Billing, API and reseller status

| Provider | Billing | Create by API | Official reseller |
|---|---|---|---|
| **DigitalOcean** | Per second with a monthly cap; charged at the start of each month for the previous one. New accounts (level 1, no prepayment) are charged each time usage reaches **$25**; the threshold rises with payment history ($50 → $250 → $1,000 → $4,000) | Yes | Yes — Partner Network: written terms, sub-account per customer, customer accepts their terms |
| **Akamai (Linode)** | Hourly (rounded up); invoice at start of next month, auto-charged; mid-month invoice if the account limit is hit | Yes | Yes — reselling "welcome", discounted partner pricing |
| **Vultr** | Hourly (672-hour cap); invoice at start of month; card linked without deposit — docs mention a "balance" without clarifying | Yes | Partner programme — acceptance alone does **not** authorise reselling |
| **AWS Lightsail** | Hourly up to the monthly cap | Yes | AWS Partner programmes (heavier for a startup) |
| **Scaleway** | Hourly; invoice at start of month for the previous one; card required | Yes | **Not verified** |
| OVHcloud Public Cloud | Per second; paid at start of next month (monthly plans ~50% off are prepaid; VPS is prepaid) | Yes | Partner programme with a paid support subscription |
| UpCloud | **Prepaid balance** | Yes | Excluded by the no-prepayment rule |
| Hetzner | Monthly invoice | Yes | Allowed by contract — **but closed to new customers** |

### Recommendation at the time (superseded by `ADR-081` — Contabo)
1. **DigitalOcean as primary** — the only one with all four: written reseller terms,
   sub-account per customer, post-usage billing, API. Also apply to **Akamai** (same price,
   reselling welcome) and pick by acceptance and discount.
2. **Cheaper options:** Scaleway (€16.79 + storage and IP) or Vultr Regular ($20) — after
   confirming their reseller terms.
3. **Hetzner:** wait until the restriction lifts.
4. **n8n sizing:** 2 vCPU / 4 GB is comfortable for most small customers (~$24/month cost at
   DigitalOcean or Akamai). The owner sets the selling price.

### What came after
- The owner's target (2–4 vCPU, 8–16 GB RAM, 50 GB SSD, well under USD 20 a month, no 12-month
  term) fits none of the providers above. Contabo, researched next, is the choice in `ADR-081`:
  reselling allowed with no programme, an ordering API, monthly terms.
- **2026-11-05 (noted 2026-11-06):** the owner reports the company is a verified Contabo reseller,
  and the first server was bought: customer zero's, a Cloud VPS 6 (2026) in the EU. It was ordered
  outside the product: the adapter has no API values yet and has never met a live account (`W-31`,
  `OWNER_TASKS` د-١٨). The owner then installed Windows on it in place of the Linux image, so n8n
  will run on Windows directly, as on the AWS server (`W-35`, د-٣٠), not in the Docker and cloud-init
  shape of §3.

---

## 2. "Official reseller — no referrals" (24 Oct 2026, 00:20)

**Owner's decision (00:11):** no referral system and no link where the customer pays the
provider. Every customer buys **from us**, the provider deals with us, and we want to be an
**official reseller**.

**Earlier decision (23:56):** the customer must be able to **see** his workflows and capacity,
even read-only. → A read-only "workflow viewer" in our panel (steps, apps, branches, what is
paused) without opening n8n. *(Note: the later `ADR-080` limits mode 1 to settings, status and
analytics, not the inside of workflows. `ADR-080` wins.)*

### Shape
1. Customer pays us on our site *(payment system not built yet)*.
2. Our platform creates the server **in our account** via the provider API — one sub-account per
   customer if the provider offers it.
3. The provider bills us monthly on usage, **no prepayment**.
4. Our margin = our price − provider cost, plus partner discount once official.

### Official reseller programmes (read 24 Oct 2026, 00:15)

| Provider | Status | Paying the provider | Margin | Key terms |
|---|---|---|---|---|
| **DigitalOcean** — Partner Network ("Sell" track, or "ISV" since the server is part of our product) | Written reseller terms; no stated minimum commitment | Invoice on actual usage | We set the price; discounts/margin by tier. ISV page: Engaged = 15% margin + 10% referral with a $100k/yr revenue target; Strategic = 25% (page table unclear — confirm). Registered tier details unpublished | Each customer **must accept DigitalOcean's End Customer Terms before purchase** — a checkbox on our checkout; "sub-account per customer" or "all under our account"; we carry non-payment risk; 30-day termination notice |
| **Akamai Cloud (Linode)** | Reselling explicitly "welcome" | We pay Akamai monthly | Discounted reseller pricing (via partner form) | Our terms must match their terms and AUP; we are responsible for customer violations; no ready white-label UI but fine via API; parent/child accounts for contracted partners |
| **Hetzner** | Allowed by contract (§7.1: customer may give a third party use) — **no partner programme** | Monthly invoice | Price difference only | We are the only contracting party and fully responsible |
| OVHcloud — Partner Program | Yes ("VPS Reseller" requires the programme) | — | "Discounts on eligible products" (rates unpublished) | Standard tier: sign agreement + paid Premium support + forecast sales > €500 |
| Vultr — Partner Program | Exists | — | Benefits approved per project | Acceptance alone does **not** authorise reselling — separate partner agreement needed |

### Before the first real customer
- A payment system (collect before creating the server — we carry the provider bill).
- UwUMat9 terms of service that include the provider's acceptable-use clauses.
- The DigitalOcean End Customer Terms checkbox, if we use DigitalOcean.

### n8n is a separate question
Being an official server reseller **does not change the n8n licence.** What decides it is
whether the customer reaches n8n itself. See [`n8n-licence-two-modes.md`](n8n-licence-two-modes.md).

---

## 3. n8n licence reading (23 Oct 2026, 23:45) — still valid

From n8n's official licence FAQ (read 23 Oct 2026, 23:40), summarised:

- **Allowed:** n8n "behind the scenes" in your product, with users **running workflows you
  built**. Offering automation to many clients **as a paid managed service**, provided they
  **do not access the n8n instance**. n8n's own phrase: *"The determining factor is client
  access, not client count or revenue volume."*
- **Allowed:** the customer **connects his accounts** (Google, Meta…) to workflows you built, as
  long as he **cannot open the n8n editor or change workflow logic**. Triggering via API or
  webhook is fine.
- **Allowed:** n8n as a backend engine — **as long as only our server talks to n8n** and the
  customer never sees the n8n UI.
- **Not allowed:** hosting n8n as a service where **customers build workflows**; letting the
  customer build or edit workflows through your product; removing n8n branding and reselling it.
- **Grey area:** a paid product **shipped to the customer** containing n8n (customer is host) —
  check with `license@n8n.io` before launch.
- **Coming:** partner programmes for managing many client instances are "in development" —
  contact `license@n8n.io`.

The licence text itself (`LICENSE.md`, Limitations) limits use to internal business,
non-commercial or personal purposes, and distribution only free of charge for non-commercial
purposes. n8n is "fair-code / source-available", not OSI open source.

**Hostinger:** sells a VPS with a one-click n8n template where the customer gets full n8n on his
own server (customer self-hosts). No published partnership with n8n. "Others do it" is not legal
protection for us; our model does not depend on it.

### Planned one-click provisioning (after approval)
1. Customer pays → "Set up my server" button.
2. Platform calls the provider API and creates the server with a cloud-init script: Docker +
   n8n + HTTPS, editor locked (mode 1), ports closed except what is needed.
3. The script stores the n8n key in our encrypted vault; the server appears on the "Servers" page
   (`managed_servers` exists since migration `0016`).
4. Platform installs the chosen template and exposes its settings in our panel.
5. Updates, backups and monitoring run from the platform.

---

## 4. History (superseded — kept for the reasoning)

- **Rejected by the owner:** server in the customer's own provider account with access granted
  to us; referral/affiliate programmes as the model; Activepieces as an alternative engine.
- **Referral income noted at the time** (secondary sources, unverified): Make 35% for 12 months
  (official), n8n Cloud 30% for 12 months, Hostinger 40–60%. DigitalOcean and Hetzner give
  credit, not cash.
- **Provider API notes:** DigitalOcean supports tokens with custom scopes and expiry; Vultr has
  parent-billed sub-accounts; Hostinger has a VPS purchase API charged to the account's default
  payment method; AWS (Bahrain/UAE) is too complex for non-technical customers.

---

## Sources

**Prices and billing (§1):**
DigitalOcean pricing https://www.digitalocean.com/pricing/droplets ·
DigitalOcean billing https://docs.digitalocean.com/platform/billing/pay-bills/ ·
Akamai pricing https://www.akamai.com/pricing ·
Linode (vpsbenchmarks) https://www.vpsbenchmarks.com/hosters/linode ·
Vultr (vpsbenchmarks) https://vpsbenchmarks.com/hosters/vultr ·
Vultr billing https://docs.vultr.com/support/platform/billing/how-am-i-billed-for-my-servers ·
Vultr account https://docs.vultr.com/platform/create-an-account ·
Lightsail https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-bundles.md ·
Scaleway pricing https://scaleway.com/en/pricing/virtual-instances ·
Scaleway billing https://www.scaleway.com/en/docs/billing/faq.md ·
Scaleway price update https://www.scaleway.com/en/blog/a-transparent-update-on-scaleway-pricing/ ·
OVH billing https://docs.ovhcloud.com/en/guides/public-cloud/cross-functional/analyze-billing ·
UpCloud https://upcloud.com/resources/tutorials/adding-balance-to-your-account/ ·
Hetzner availability https://status.hetzner.com/incident/0a75c7ae-3377-41dc-aabe-601063724d24 ·
Hetzner CPX https://www.hetzner.com/cloud/regular-performance/ ·
Hetzner CX https://www.hetzner.com/cloud/cost-optimized/ ·
Hetzner CCX https://www.hetzner.com/cloud/general-purpose/ ·
Hetzner price rise (wz-it) https://wz-it.com/en/blog/hetzner-price-increase-june-2026-cpx-ccx-alternatives/

**Reseller programmes (§2):**
DigitalOcean Partner Network terms https://www.digitalocean.com/legal/partner-network-terms-and-conditions ·
DigitalOcean partner terms https://www.digitalocean.com/legal/partner-terms-and-conditions ·
DigitalOcean ISV https://digitalocean.com/partners/isv ·
DigitalOcean Partner Pod https://digitalocean.com/partners/pod ·
Akamai reselling https://techdocs.akamai.com/cloud-computing/docs/resell-services ·
Akamai parent/child accounts https://techdocs.akamai.com/cloud-computing/docs/parent-and-child-accounts-for-akamai-partners ·
Hetzner terms https://www.hetzner.com/legal/terms-and-conditions/ ·
OVHcloud partner tiers https://partner.ovhcloud.com/en/partner-benefits/ ·
OVHcloud VPS Reseller https://www.ovhcloud.com/en/vps/vps-reseller/ ·
Vultr partner terms https://www.vultr.com/legal/partner-program/

**n8n licence (§3–4):**
n8n licence FAQ https://docs.n8n.io/n8n-community-license/community-license/license-faq ·
n8n LICENSE.md https://github.com/n8n-io/n8n/blob/master/LICENSE.md ·
Hostinger on n8n.io https://n8n.io/creators/hostinger/ ·
Hostinger self-hosted n8n https://www.hostinger.com/self-hosted-n8n ·
SSD Nodes reading https://www.ssdnodes.com/learn/n8n-sustainable-use-license-explained ·
Nordflux reading https://nordflux.de/en/guides/may-my-agency-host-n8n-for-customers-fair-code-resale-gray-area-customer-access ·
Make affiliate https://help.make.com/affiliate-program ·
n8n affiliate (secondary) https://getreditus.com/affiliate-programs/n8n
