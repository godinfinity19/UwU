# UwUMat9 — the automation control plane

The control plane lets a business run automations without understanding the engines underneath: it connects or provides the engine, installs a workflow, asks for the permissions the workflow needs, and gives the owner one simple place to control it.

## Language

### The product

**Control plane**:
The product: the layer that connects, installs, controls and watches a customer's automations across engines, and needs no engine to run itself.
_Avoid_: broker, سمسار, platform

**Customer**:
A business (a store, a company, a content creator) that subscribes to the control plane.
_Avoid_: client, user

**Organization**:
The workspace a customer's people share; everything the control plane keeps belongs to exactly one.
_Avoid_: tenant, account, team

**Member**:
A person in an organization, holding one role: owner, admin, member or viewer.
_Avoid_: user, seat

**Account**:
A person's sign-in to the control plane. One account can be a member of several organizations.
_Avoid_: user, profile, login

**Erasure**:
What a person asks for with "Delete my account": the account goes, with every organization it alone is a member of. An organization others share is left to them, and one whose last owner the account is waits until another member owns it. One of its own that keeps a record kept for good, such as rights it was granted, is held until the owner decides what an erased organization keeps.
_Avoid_: wipe, reset (those belong to a server's return to managed mode), purge

**Platform administrator**:
A person who runs the installation itself, with powers over every organization that no organization role grants.
_Avoid_: super admin, owner

### Engines and workflows

**Engine**:
An external automation platform the control plane drives through its public API: n8n and Make today, Zapier and Albato later.
_Avoid_: provider, integration, tool

**Connection**:
An organization's link to one account on one engine.
_Avoid_: integration, account, credential

**Template**:
A workflow from the catalogue that a customer can install.
_Avoid_: recipe, blueprint, scenario

**Install**:
One template placed on one connection or allocation for an organization; one that was sold is held under the grant that admitted it.
_Avoid_: deployment, instance

**Run**:
One execution of an installed workflow, known only by its metadata; its payload stays in the engine.
_Avoid_: execution, job

**Stage**:
One named part of a run that its workflow reports as it works, such as measuring the encoder or rendering a clip.
_Avoid_: step (that is a node in a workflow's shape), phase

**Run progress**:
What is known of a run's stages at its last report: which are done, which is running and how far, and how long each is expected to take.
_Avoid_: percentage, status

**Owner record**:
What YouTube said of a video its owner's own sign-in read (ADR-173): its channel, its original file's name, size and length, when it went up and who may watch. A YouTube run starts only with one, and the file its owner brings is matched to it.
_Avoid_: rights, proof, the checkbox

**File door**:
One way a source video's file reaches a run: an upload, a connected cloud folder, Takeout, or Data Portability (ADR-173). A YouTube link never is one: it only names which video.
_Avoid_: door alone (the code's `Door` is an engine's webhook), source (the platform the video is on), import

**Capability slot**:
A permission a template needs, such as mail, storage, a social account or an accounting system, which any of several interchangeable providers can fill.
_Avoid_: integration, scope

**Provider**:
A company whose service fills a capability slot: Google Cloud, Microsoft, Amazon, Meta, TikTok, Notion, or an ERP, accounting or point-of-sale system.
_Avoid_: engine, vendor

### Servers

**Managed server**:
A server the company rents for one customer from its own hosting account, month by month, to run an engine.
_Avoid_: VPS, instance, box

**Managed mode**:
The company installs the engine on the customer's server and keeps it closed; the customer sees settings, status and insights through the control plane, never the inside of a workflow.

**Self-managed mode**:
The customer installs the engine on a fresh server the company provides, and can revoke the company's access.

**Hosting provider**:
The company that servers are rented from; Contabo first.
_Avoid_: provider (that word belongs to capability slots)

**Allocation**:
One server slot an organization holds, ordered once and ended once; products are installed onto it and share it while it has room.
_Avoid_: subscription, plan (a server is not a product)

**Desired state**:
What the product wants of an allocation, a server running or no server. It holds only while the management it was decided under lasts: once the server passes to self-managed mode, or back, it is decided again.
_Avoid_: wish, target status, order (an order is what the provider is asked for)

**Return**:
A self-managed server given back to the company at its owner's approval: its provider reinstalls it, the company sets it up clean, and its owner resumes it.
_Avoid_: rollback, restore from backup (nothing that was on the server comes back)

**Reinstall**:
The hosting provider wiping a server and installing its system anew, on the same server and contract.
_Avoid_: reboot, reset, rebuild (that is the company's setup after it)

**Agent**:
The company's own program on a managed server: it asks the product what the server should run and applies it, and answers no one who calls. It is gone once the server passes to self-managed mode.
_Avoid_: daemon, worker, bot

**Server release**:
The whole of what one managed server is to run from now on, signed for that server alone under a number of its own; a product's Release is another thing.
_Avoid_: update, deployment

**Stack document**:
What a server release holds: each component's images, each named by its digest, and nothing of how they are run.
_Avoid_: compose file, manifest

**Admission**:
One host let in as a server's agent, opened by a token good for one use and ended when the server passes to its customer or another host takes its place.
_Avoid_: registration, pairing, login

**Room**:
What is left of an allocation's processor, memory, scratch space and simultaneous stages after the products installed on it; a product fits only where every one of them has room.
_Avoid_: quota, capacity plan

**Add-on**:
A heavy tool, such as video processing or a headless browser, installed on a customer's server only when one of its workflows needs it.
_Avoid_: plugin, extension

**Media service**:
The add-on that does a run's heavy media work on the customer's server and reports its stages.
_Avoid_: media-worker (the clip era's), worker

**Server check**:
The media service's run that tests whether a server can do a template's media work and measures how fast it does it.
_Avoid_: benchmark, calibration

**Testbed**:
A server where the company plays a test customer to validate templates and engines.

**Production**:
The deployment the public uses, on the brand's hosts, with the customers' data. Only `main` reaches it.
_Avoid_: live (also said of a run), prod in prose

**Development environment**:
The second deployment of the control plane, with an address, a database and secrets of its own, where any commit is tried before a merge.
_Avoid_: staging, test site, preview (a Cloudflare feature of another shape)

**Customer zero**:
The owner's own channel, served exactly as any other customer is.

### Publishing

**Clip**:
One short video a run made, kept in the run's folder on the customer's server; the control plane streams it and never keeps it.
_Avoid_: reel, short (each is one platform's kind of post), video

**Story** (StoryX, «القصص إكس»):
A clip made for a platform's stories: thirty seconds at most, from a run asked for stories, and sent only as a story.
_Avoid_: قصص alone, reel

**Hook line**:
The short line burned into a clip under its captions, written by the writer from the clip alone, or a plain line when the writer's is held.
_Avoid_: caption (the clip's own words, said), title

**Publishing platform**:
A service a clip is published to through its owner's documented API: Facebook, Instagram, YouTube, TikTok, Snapchat, X, Pinterest and Vimeo today.
_Avoid_: channel (the code's word for one platform's publishing), social network, provider

**Publishing account**:
One place on a publishing platform an organization publishes to: a Page, an Instagram account, a channel, a profile, a board's owner.
_Avoid_: destination in prose, connection (an engine's), integration

**Publication**:
One clip on its way to, or at, one publishing account; there is at most one for each clip and account.
_Avoid_: post (what the platform makes of it), upload

**Draft**:
A clip's words and choices kept for a person to read and send, when an automation may not send it alone.
_Avoid_: pending, queued

**Goes alone**:
Said of a clip an automation sends with nobody pressing for it; a platform whose rules ask a person to choose each post (Pinterest) is never sent one alone, and the clip waits for its owner as a draft.
_Avoid_: auto-post, unattended

**Timeline**:
An automation's spacing of its clips across time, one slot after another, the same across every video it takes.
_Avoid_: schedule (one publication's own time), queue

**Kept cover**:
A cover image waiting with its publication until the platform takes it, then deleted, however the publication ends.
_Avoid_: thumbnail store, saved image

**Writer**:
The model in the editor's seat that writes a clip's words from the clip alone, on the control plane's own key, read a second time before anything is shown.
_Avoid_: AI, assistant, the model's vendor name

**Send**:
One request the publish window makes: one of a clip's accounts, whose clip the server uploads alone (ADR-170).
_Avoid_: batch, job

**Limit**:
A platform's refusal that frees by itself: too many calls or posts within a window its own page states, often with the time it may be asked again.
_Avoid_: quota error or rate-limit error without saying whose

**Waits once**:
What a publication the control plane holds does when its platform refuses it for a limit: it goes back to wait for the time the platform named, once; a person's own send is told at once.
_Avoid_: retry, back-off

**Poster**:
The one picture a clip shows before it plays, taken at the moment its presenter looks best; a cover is what a platform is given, and a poster is not one.
_Avoid_: thumbnail, cover

### Rights

**Grant**:
The record that gives an organization the products it names, a package's choice of them, or both, with where it came from and when it ends; it is kept after it ends or is revoked, so its history stays.
_Avoid_: licence, purchase, subscription

**Right**:
An organization's use of one product at one moment, held through a grant that names it or the package it was installed under, unrevoked and not yet ended; a product two grants name keeps its right when one of them goes.
_Avoid_: access, permission (permissions belong to roles)

**Standalone product**:
A product sold alone: a grant that names it, installed once, outside any package's ceiling and allowance.
_Avoid_: add-on (an add-on is a server tool), one-off

**Bundle**:
A grant that names several products at once; revoking it leaves the products another grant covers.
_Avoid_: package (a package lets the organization choose), tier

**Tier**:
The rank the company gives a workflow by how deep and heavy it is, basic, medium or high; it sets how many units the workflow holds from a package.
_Avoid_: level, class, plan

**Package**:
A grant that lets an organization choose its own workflows: any the company has ranked up to its ceiling, as many as its allowance holds; it may also name products it gives outright.
_Avoid_: plan, subscription, bundle (a bundle names its products)

**Ceiling**:
The highest tier a package opens; a workflow above it needs a larger package or a grant that names it.
_Avoid_: max tier, level

**Allowance**:
A package's number of units; an installed workflow holds its tier's units for as long as it stays installed, running or paused, and gives them back when it is removed.
_Avoid_: credits (credits are spent by each run), quota, balance

**Change of terms**:
A grant's products and allowance from a moment on: a smaller package from the end of the period already paid for, or a larger one at once; the last change recorded wins from its own moment.
_Avoid_: migration, plan switch

**Paused install**:
An install its grant does not let run at this moment: it stays installed with its settings and keeps its units, and runs again when the organization moves to a package that holds it or removes others to make room.
_Avoid_: suspended, disabled, uninstalled

**Revoke**:
What a refund, a chargeback or the company's withdrawal does to one grant: it stops giving rights and stays on record with its reason; it never touches a server and never another organization's grant.
_Avoid_: delete, cancel (a cancelled grant still runs to its end)

### Products

**Release**:
One version of one product, whole: what it is, what it needs and may do, and its artifacts, known by its digest; a later version is another release and never changes it.
_Avoid_: version (a number names no release), build

**Edition**:
Who a release exists for: everyone, or one organization it was made for; a private one is the same product under the same right.
_Avoid_: variant, plan, custom version

**Placement**:
An install on an allocation, with the release it runs and the room it keeps while installed, running or paused.
_Avoid_: deployment, instance

**Managed build**:
The product as the company runs it, tied to the dashboard.
_Avoid_: cloud version, SaaS version

**Portable build**:
The same product as it is handed over: it runs on its owner's engine with their own connections and asks the company nothing.
_Avoid_: export, lite version, offline version

**Point**:
One of the five places where the two builds may differ: the trigger, the delivery, the publisher, who the company is to the product, and how a release arrives.
_Avoid_: hook, plugin, extension

**Copy's gap**:
What a portable build goes without, said in its release with the reason; the code calls it a limit, and it has nothing to do with a platform's Limit.
_Avoid_: missing feature, bug

**Receipt**:
The destination's own proof that it holds what was delivered; without one a delivery is unknown, never done.
_Avoid_: log line, confirmation

**Vault function**:
A function the company runs for a consumer and charges by the call, never installed on a customer's server.
_Avoid_: API, plugin, tool

**Consumer grant**:
A consumer's own right to one version of one Vault function, with a budget and an end; managing a server never gives it, and losing the server never takes it.
_Avoid_: API key, licence

**Unresolved call**:
A function call nobody knows the end of; it keeps its units until evidence says what happened.
_Avoid_: failed call, timeout

**Plan** (of the workflow builder):
A workflow described as steps from the capability catalogue, before anything runs; a pricing plan is a Package.
_Avoid_: draft, blueprint

**Capability** (of the workflow builder):
One thing a plan's step may do, from the closed catalogue; a permission a template needs is a Capability slot.
_Avoid_: node, action, tool

### States

**Soon**:
The state of anything not built yet: shown, locked and badged, never presented as working and never hidden.
_Avoid_: coming soon, beta, disabled
