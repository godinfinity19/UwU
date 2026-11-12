# Learning per industry: what the platforms, the law and Anthropic allow

> The owner decided on 2026-11-12 that the system learns per industry, from all restaurant customers together for
> example, not separately per customer, through professional fine-tuning and RAG, with Claude Fable 5.2 for the task
> («النظام عندنا امفروض يتعلم على النيتش نفسه او المجال مش المطعم بذاته»). This note is what bounds it. Researched
> on 2026-11-12 by a read-only agent from the primary texts; the main session re-read the load-bearing clauses the
> same day (YouTube III.E.2 and III.E.4.h, Anthropic's Usage Policy and glossary) and the repository lines cited,
> and they matched. **This is a reading for the owner and a lawyer, not legal advice.** Items marked UNVERIFIED
> were not read from a primary source.

## In short

- **Platform data is never pooled.** YouTube allows aggregating API data only "relating to YouTube channels that
  are under the same content owner", viewable only by that owner (III.E.2.a), and forbids using API data "to create
  new or derived data or metrics" (III.E.4.h) [Y1]. TikTok leans the same way, Meta is at best conditional.
- **A customer's content, our edits and their approvals can feed shared learning only by a separate, explicit
  opt-in**, de-identified, and only after our own terms and pages change: today they promise the opposite.
- **Fable 5.2 cannot be fine-tuned** ("The Claude API does not currently offer fine-tuning, but ask your Anthropic
  contact" [A4]), and **its outputs may not train any model without Anthropic's prior authorization**: the Usage
  Policy effective 2026-11-12 bars "Use outputs to train an AI model (e.g., "model scraping" or "model
  distillation") without prior authorization from Anthropic" [A2]. Fable 5.2 can write the code, design the
  pipeline, write the industry knowledge a retriever serves, and grade a frozen test set. ADR-099 already keeps
  Claude out of what runs for a customer.
- **The route to "industry knowledge" is retrieval, skills and curated examples**, with our own open models
  (Qwen, Whisper) fine-tuned on opted-in human corrections and on labels from teachers whose terms allow it.

## (a) Three kinds of data against each rule

(i) the customer's own content (videos, audio, transcripts); (ii) our edits and the customer's approvals,
rejections and corrections; (iii) platform API data (views, retention, likes, comments). "Pool" means use across
customers. No platform text read has a clause written for AI training [Y1][Y3][M1][M2][T1][T2].

| | (i) Customer content | (ii) Edits and decisions | (iii) Platform API data |
|---|---|---|---|
| **YouTube** | The customer's own files: outside the API terms. Taken from YouTube: no downloading, copying or storing audiovisual content without "YouTube's prior written approval" (III.E.1) [Y1] | Not covered | **Pool forbidden:** aggregation only within one content owner and viewable by that owner (III.E.2.a); no "new or derived data or metrics" (III.E.4.h); statistics refreshed or deleted within 30 days (III.E.4.b–c) [Y1]. Audited analytics apps may keep up to 36 months [Y2]. Our privacy page promises Google's Limited Use (privacy:70), which also covers data "aggregated, anonymized, or derived" [G1] |
| **Meta** | Conditional: Platform Data covers content obtained "through your App", our websites and apps included [M1] | Conditional, as (i) | Conditional: a Tech Provider processes "not for your own purposes or another Client's or entity's purposes", with data "maintained separately" (5.b.ii) [M1]; the permissions page allows insights "to improve your app" from "aggregated and de-identified or anonymized information (provided such data cannot be re-identified)" [M3]; conflicts go to the "more restrictive" term (5.b.i) [M1] |
| **TikTok** | Not covered | Not covered | Conditional, leaning forbidden: data use "solely for the purpose of developing, maintaining, and supporting your Applications" (II.1); no "databases, or similar records on any individual, device, content, or browser" (III.3(h)) [T1] |
| **GDPR** (EU users) | Conditional: a processor acts "only on documented instructions" (28(3)(a)); reusing the data for our own model makes us "a controller in respect of that processing" (28(10)), needing consent or a legitimate-interest basis (6(1)(f), objection at any time under Art. 21) and a compatibility test (5(1)(b), 6(4)) [E1]. A model is anonymous only if identifying anyone is "very unlikely" [E2] | Conditional, the same | Conditional: business metrics are often not personal data; comments are |
| **Egypt PDPL** (Law 151 of 2020; press reproductions, the Gazette not read: UNVERIFIED) | Conditional: consent for one or more specific purposes, or legitimate interests that do not conflict with fundamental rights (Art. 6) [EG1]. A processor may not process against the controller's purpose unless it is statistical or educational and not for profit (Art. 5(6)) [EG2]: as a processor, pooling for profit looks forbidden | Conditional, the same | Conditional; the platforms' terms come first |
| **Anthropic** | Sending it is allowed, and Anthropic "may not train models on Customer Content" [A1]; but ADR-099 keeps Claude out of customer runs | Allowed: human corrections are not Claude outputs; Claude may analyse them de-identified | The platforms' terms govern |

## (b) Fable 5.2, fine-tuning, and Anthropic's terms

- Fable 5.2 (`claude-fable-5-2`, $8 / $40 a million tokens) runs on the Claude API, Amazon Bedrock, Google Cloud and
  Microsoft Foundry (hosted by Anthropic) [A5][A6].
- **No self-serve Claude fine-tuning anywhere:** the Claude API offers none [A4]; Bedrock's only tunable Claude was
  Claude 3 Haiku [B1], end of life in us-west-2 on 2026-09-10 [B2]; Bedrock's Anthropic distillation is "not
  currently available" [B3]; Vertex tunes Gemini only [V1]; Foundry lists no Claude for tuning [F1].
- **Commercial Terms D.4** (effective 2025-06-17), exactly: "Customer may not and must not attempt to (a) access the
  Services to build a competing product or service, including to train competing AI models or resell the Services
  except as expressly approved by Anthropic; (b) reverse engineer or duplicate the Services; or (c) support any
  third party's attempt at any of the conduct restricted in this sentence." [A1] It names competing models only,
  but D.2 binds the Usage Policy, which bars training **any** model on outputs without prior authorization [A2].
  Anthropic's help page allows non-competing classifiers but not "Models designed for open-ended text generation"
  nor "Using Outputs as training targets for models" [A3].
- **So, by this reading:** Fable 5.2 may write code, design the pipeline, write retrieval documents and skills, and
  grade a frozen test set. Training examples it writes, and its grades used as filters, preferences or rewards for
  training, need Anthropic's written authorization.
- **Without tuning Claude:** per-industry retrieval [A4]; a skill per industry (rubric, approved examples, moments
  never to cut; no personal data, since skills are outside zero data retention [A7]); few-shot examples from a
  curated library that only opted-in customers feed.
- **Fine-tune an open model** where the task is narrow, frequent and fixed in shape (JSON scoring, dialect speech
  recognition), needs a cost near zero (ADR-099) and has labels we own; tuning "doesn't replace retrieval for
  current information" [F1].
- **Correction to `REMASTER-PLAN/MODEL-PROGRAM.ar.md` §٣:** Claude is "no" for a stricter reason than written (any
  model, not only competing ones), and it is not "the production model" (ADR-099). Gemini's terms bar only models
  "that compete with the Services" [GM]: whether a narrow clip editor competes is a question for the lawyer.

## (c) A lawful design for learning per industry (proposed)

1. **A customer's own scope is never pooled** (raw media, transcripts, comments, platform data, tokens, the examples
   that are theirs) and is retrieved first. The shared pool holds only derived, de-identified items from customers
   who opted in.
2. **A separate opt-in:** unticked by default, revocable, versioned, outside the service contract; the customer
   warrants the consent of the people shown; no minors, no sensitive topics.
3. **No platform data in the pool:** never YouTube's; TikTok's only after counsel; Meta's only as aggregated,
   de-identified insights after sign-off.
4. **Proposed thresholds** (not legal minimums): at least 10 customers and 50 items behind any pooled figure, no
   customer above 20% of one statistic, no free text or names.
5. **Shared models train only on** opted-in human corrections and decisions, plus labels from teachers whose terms
   allow it (DeepSeek, Apache-licensed models), **never on Claude's outputs** without Anthropic's authorization.
   Speech needs the speakers' consent. A release passes an extraction test [E2].
6. **Every snapshot lists its tenants;** a withdrawal applies at the next rebuild and retraining.
7. **No customer's personal data goes to DeepSeek**, which stores data "in People's Republic of China" [D2]; every
   transfer is mapped.

## (d) What our legal pages and copy must change first

They promise today what pooling would break: the terms grant a licence "solely to operate the Service on your
behalf" (terms:39); the privacy page says "We do not request or store the data your workflows process"
(privacy:34) and names only "To secure, debug and improve the service" as a purpose (privacy:42); the site promises
"Your data never leaves your engine" (`app/src/app/_site/content.ts`:335). They also say UwUMat9 "no longer connects
to those platforms" (privacy:71, data-deletion:34), which the publishing step of `content-repost` (`T12`) will make
untrue (ISSUES `ME-90`). Needed: data per kind; purposes (the service, and an optional improvement); basis and role
per purpose; AI providers and their locations; retention per kind; objection and withdrawal; in the terms, a
separate optional licence for derived data and opted-in examples, the consent warranties, and "platform data never
trains shared models"; a data processing agreement with sub-processors; withdrawal from the pool on the deletion
page. Tracked as ISSUES `PRD-24`.

## (e) For the lawyer

1. Controller or processor, per kind of data? Is the customer's opt-in enough, or must the people shown consent?
2. Egypt: does "not for profit" bar commercial improvement? Licences and transfers under the data protection
   centre? Which executive regulations apply?
3. Meta: are we a Tech Provider? Is uploaded content Platform Data? Does the permissions page outweigh 5.b.ii?
4. TikTok: is training "developing … your Applications"; does III.3(h) "content" cover a training set?
5. YouTube: are our scopes sensitive under Limited Use; may captions fetched through the API serve as labels?
6. Anthropic: ask for authorization; do judge filters or rubrics written by Claude count as training on outputs?
7. Gemini: does a narrow clip editor "compete with the Services"?
8. EU users, when the terms choose Egyptian law (terms:76)?

**Not read (UNVERIFIED):** the Official Gazette; PDPL Arts. 1, 2, 12 and 14; TikTok's terms for other products; the
full EDPB opinion; Meta's §3.e page; YouTube's scope classes; where DeepSeek keeps API inputs.

## Sources (read 2026-11-12)

- Y1 https://developers.google.com/youtube/terms/developer-policies (re-read by the main session)
- Y2 https://developers.google.com/youtube/terms/derived-metrics-policy
- Y3 https://developers.google.com/youtube/terms/api-services-terms-of-service
- G1 https://developers.google.com/terms/api-services-user-data-policy
- M1 https://developers.facebook.com/terms/ (2026-02-03)
- M2 https://developers.facebook.com/devpolicy/
- M3 https://developers.facebook.com/docs/permissions/
- T1 https://www.tiktok.com/legal/page/global/tik-tok-developer-terms-of-service/en (2025-12-26)
- T2 https://developers.tiktok.com/doc/our-guidelines-developer-guidelines
- E1 https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016R0679
- E2 https://www.edpb.europa.eu/news/news/2024/edpb-opinion-ai-models-gdpr-principles-support-responsible-ai_en
- EG1 https://www.youm7.com/story/2020/8/3/4-شروط-لمعالجة-البيانات-الشخصية-إلكترونيا-اعرف-التفاصيل/4909906
- EG2 https://www.parlmany.com/News/7/613209/12-التزاما-لحماية-البيانات-الشخصية-يفرضها-القانون-على-المعالج
- A1 https://www.anthropic.com/legal/commercial-terms
- A2 https://www.anthropic.com/legal/aup (re-read: effective 2026-11-12)
- A3 https://support.claude.com/en/articles/12326764-can-i-use-my (2026-03-16)
- A4 https://platform.claude.com/docs/en/about-claude/glossary (re-read)
- A5 https://platform.claude.com/docs/en/about-claude/models/overview
- A6 https://platform.claude.com/docs/en/build-with-claude/claude-in-microsoft-foundry
- A7 https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview
- B1 https://docs.aws.amazon.com/bedrock/latest/userguide/custom-model-supported.html
- B2 https://docs.aws.amazon.com/bedrock/latest/userguide/model-lifecycle-legacy.html
- B3 https://docs.aws.amazon.com/bedrock/latest/userguide/prequisites-model-distillation.html
- V1 https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/tune-models
- F1 https://learn.microsoft.com/en-us/azure/foundry/fine-tuning/overview (2026-10-29)
- GM https://aistudio.google.com/docs/terms (2026-03-23)
- D1 https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html (2026-04-29): §4.2(3) allows "training other models (such as model distillation)"
- D2 https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html
- AP https://www.apache.org/licenses/LICENSE-2.0
