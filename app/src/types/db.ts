/**
 * Hand-written database types for the tables the product reads today.
 * Keep in sync with /supabase/migrations — this file is a promise about the
 * schema, and `lib/workspace/map.ts` re-checks every row at runtime because a
 * promise is not a proof.
 *
 * Legacy tables from the clip-factory era (ideas, clips, posts, sources,
 * platform_accounts, settings, …) still exist in the database and are not
 * typed here on purpose: no code reads them any more (ADR-061; the code that
 * did lives on the `archive/reels-factory` branch), except an account's
 * erasure, which lets go of a clip's files before its rows (`ClipFileRow`,
 * 0038). Dropping them is an owner decision recorded in docs/OWNER_TASKS.md,
 * not something a migration here does.
 *
 * NOTE: row shapes are `type` aliases (not `interface`) on purpose — interfaces
 * are not assignable to `Record<string, unknown>`, which breaks supabase-js
 * `GenericSchema` inference and silently degrades every row to `any`.
 */

export type UserRole = 'owner' | 'member'
export type MemberRoleName = 'owner' | 'admin' | 'member' | 'viewer'

export type Profile = {
  id: string
  /** the user's DEFAULT org. Since 0013 this is a preference, not the tenancy
      truth — `memberships` decides what a person may reach. Null once that
      organization is erased (0038). */
  org_id: string | null
  user_id: string
  display_name: string | null
  /** the person's own custom identifier — unique, url-safe, lower-case (0013) */
  handle: string | null
  full_name: string | null
  email: string | null
  avatar_url: string | null
  role: UserRole
  created_at: string
  updated_at: string
}

export type OrgSecret = {
  id: string
  org_id: string
  key: string
  value_ciphertext: string
  meta: Record<string, unknown>
  created_at: string
  updated_at: string
}

/* ── tenancy (migration 0013) ─────────────────────────────────────────────── */

export type Organization = {
  id: string
  name: string
  /** the workspace's custom identifier — unique, url-safe, lower-case */
  slug: string
  avatar_url: string | null
  created_by: string | null
  /** the key of the request that made it, so that request asked again answers with it — see 0037 */
  request_key: string | null
  created_at: string
  updated_at: string
}

export type Membership = {
  id: string
  org_id: string
  user_id: string
  role: MemberRoleName
  created_at: string
}

export type Invitation = {
  id: string
  org_id: string
  email: string
  role: MemberRoleName
  /** single-use capability; 24 random bytes, base64url */
  token: string
  invited_by: string | null
  accepted_at: string | null
  accepted_by: string | null
  revoked_at: string | null
  expires_at: string
  created_at: string
}

/* ── the workspace core (migration 0016) ──────────────────────────────────── */

export type EngineName = 'n8n' | 'make' | 'zapier' | 'albato'
export type EngineConnectionStatus = 'untested' | 'connected' | 'error'

export type EngineConnectionRow = {
  id: string
  org_id: string
  engine: EngineName
  label: string
  base_url: string
  /** AES-256-GCM envelope — decrypted by server actions only */
  api_key_ciphertext: string
  webhook_secret_ciphertext: string | null
  status: EngineConnectionStatus
  last_tested_at: string | null
  last_error: string | null
  workflow_count: number | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export type WorkflowInstallStatus = 'installing' | 'active' | 'inactive' | 'error' | 'removed'

export type WorkflowInstallRow = {
  id: string
  org_id: string
  connection_id: string
  template_id: string
  template_version: number
  engine_workflow_id: string | null
  status: WorkflowInstallStatus
  config: Record<string, unknown>
  last_error: string | null
  installed_by: string | null
  installed_at: string
  updated_at: string
}

export type WorkflowRunStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'

export type WorkflowRunRow = {
  id: string
  org_id: string
  connection_id: string
  install_id: string | null
  engine_run_id: string
  engine_workflow_id: string
  workflow_name: string | null
  status: WorkflowRunStatus
  started_at: string | null
  finished_at: string | null
  error: string | null
  synced_at: string
  /** the newest progress report (0019); untrusted until `readRunProgress` has read it */
  progress?: unknown
  /** what the run was asked to do (0021); untrusted until `readRunRequest` has read it */
  request?: unknown
}

export type ManagedServerStatus = 'requested' | 'provisioning' | 'ready' | 'error' | 'suspended' | 'retired'

export type ManagedServerRow = {
  id: string
  org_id: string
  provider: string
  region: string | null
  plan: string | null
  status: ManagedServerStatus
  hostname: string | null
  connection_id: string | null
  requested_by: string | null
  requested_at: string
  ready_at: string | null
  last_error: string | null
  updated_at: string
}

/* ── publishing (migration 0020, ADR-108) ─────────────────────────────────── */

/** 0020's two, 0024's YouTube and TikTok (ADR-118), 0025's Snapchat (ADR-119), X (ADR-120) and Pinterest (ADR-121), and 0027's Vimeo (ADR-136) */
export type PublishingPlatform = 'facebook' | 'instagram' | 'youtube' | 'tiktok' | 'snapchat' | 'x' | 'pinterest' | 'vimeo'
export type PublishingAccountStatus = 'connected' | 'error'

export type PublishingAccountRow = {
  id: string
  org_id: string
  platform: PublishingPlatform
  external_id: string
  name: string
  handle: string | null
  /** the Page an Instagram account publishes through; null for a Page */
  parent_id: string | null
  /** AES-256-GCM envelope — decrypted by server actions only */
  token_ciphertext: string
  token_expires_at: string | null
  /** the refresh token a short access token is renewed from (Google, TikTok; 0024), sealed the same way; null for Meta and Vimeo, whose tokens last */
  refresh_ciphertext: string | null
  /** when the refresh token ends: TikTok's 180 days; null for Google's, which has no fixed end */
  refresh_expires_at: string | null
  status: PublishingAccountStatus
  last_error: string | null
  connected_by: string | null
  connected_at: string
  updated_at: string
  /** a YouTube channel's picture address, on YouTube's picture hosts only (0030); read by the control plane alone */
  picture_url: string | null
  /** when the name, handle and picture were last read from the platform (0030): read again before 30 days */
  identity_at: string | null
  /** when the sign-in stopped being accepted (status 'error', 0030); null while it works */
  error_since: string | null
}

/** 0020's five, and 0023's three: waiting for its time, in an A/B test, called off before its time (ADR-117) */
export type PublicationStatus = 'scheduled' | 'uploading' | 'processing' | 'testing' | 'published' | 'draft' | 'failed' | 'cancelled'

export type PublicationRow = {
  id: string
  org_id: string
  account_id: string
  run_id: string
  clip_number: number
  status: PublicationStatus
  /** the platform's own id: Facebook's video, Instagram's media once published */
  external_id: string | null
  /** Instagram's container while the platform processes it */
  container_id: string | null
  permalink: string | null
  caption: string
  /** what the publish window asked, per platform (0023); untrusted until a schema has read it */
  options?: unknown
  /** when it goes out (0023) */
  scheduled_for: string | null
  /** the Facebook A/B test it runs in (0023) */
  ab_test_id: string | null
  error: string | null
  published_by: string | null
  created_at: string
  updated_at: string
  published_at: string | null
}

/** A YouTube channel chosen as full automation's source (0028, PRD-31). */
export type SourceChannelRow = {
  id: string
  org_id: string
  /** the YouTube publishing account it is read through */
  account_id: string
  channel_id: string
  uploads_playlist: string
  /** where reading the uploads list stopped; null before the second page and once it is complete */
  next_page_token: string | null
  list_complete: boolean
  first_page_at: string | null
  /** until when one request holds the right to ask YouTube for the next page */
  reading_until: string | null
  websub_secret_ciphertext: string | null
  websub_lease_until: string | null
  created_at: string
  updated_at: string
}

export type ChannelVideoState = 'listed' | 'removed'

/** One video of a source channel, once (0028): what decides whether it is worked on, and the run made of it. */
export type ChannelVideoRow = {
  id: string
  org_id: string
  source_id: string
  video_id: string
  title: string
  published_at: string
  /** the publication instant as `toISOString` writes it, `|`, and the id: the list's order as one text */
  list_key: string
  seconds: number | null
  privacy: string | null
  upload_status: string | null
  live: string | null
  eligibility: string | null
  facts_at: string | null
  state: ChannelVideoState
  run_id: string | null
  worked_at: string | null
  created_at: string
  updated_at: string
}

/** What full automation does with a source, per install and kind of run (0028, ADR-139). */
export type AutomationRow = {
  id: string
  org_id: string
  install_id: string
  source_id: string | null
  format: 'clips' | 'stories'
  /** the choices and destinations; untrusted until a schema has read it */
  settings: unknown
  enabled: boolean
  rights_by: string | null
  rights_at: string | null
  rights_version: string | null
  /** when it was last turned on: the videos it works on by itself are the ones published from then */
  enabled_at: string | null
  /** the latest time one of its publications was set for, so one timeline runs across videos */
  last_slot_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export type AutomationStep = 'start' | 'make' | 'write' | 'burn' | 'schedule' | 'done' | 'failed'

/**
 * One video through the pipeline (0028, 0029): started by an automation's loop (it belongs to the automation and the
 * listed video) or by a person's pasted link (it carries its install, its run and its own plan); its step, its runs,
 * its attempts, and when it moves next.
 */
/** Where the automation watch stopped reading (migration 0032, W-216): one row. */
export type AutomationWatchRow = {
  id: number
  last_id: string
  moved_at: string
}

export type AutomationJobRow = {
  id: string
  org_id: string
  trigger: 'loop' | 'manual'
  automation_id: string | null
  video_row_id: string | null
  install_id: string | null
  /** a pasted link's plan (`lib/automation/settings.ts` jobPlanSchema); null for a job of the loop */
  settings: unknown
  step: AutomationStep
  run_id: string | null
  burn_run_id: string | null
  attempts: number
  next_at: string
  /** until when one delivery of the minute holds it */
  claimed_until: string | null
  /** our word for why it stopped or waits: a message key, never a platform's or a writer's words */
  last_error: string | null
  created_at: string
  updated_at: string
}

export type ClipDraftStatus = 'ready' | 'sent' | 'discarded'

/** One clip's publish request prepared by the pipeline, once per clip of a run, waiting for a person's go (0029). */
export type ClipDraftRow = {
  id: string
  org_id: string
  run_id: string
  job_id: string | null
  clip: number
  /** the request as the publish window sends it, read again with the server's schema before anything is sent */
  request: unknown
  /** whether the writer wrote its words; our plain words stood in otherwise */
  written: boolean
  /** what the writer's second reader found the clip touches, which is why it waits for a person */
  sensitive: string[]
  status: ClipDraftStatus
  sent_at: string | null
  created_at: string
  updated_at: string
}

/**
 * One event of the record rights are folded from (0034, ADR-189): the server adds rows and never changes or erases
 * one. `body` is the rest of the event, read again with the record's own schema (`lib/entitlements/store.ts`).
 */
export type GrantEventRow = {
  id: number
  key: string
  org_id: string
  grant_id: string
  kind: 'granted' | 'changed' | 'revoked'
  body: unknown
  recorded_at: string
}

/**
 * What an organization has installed under which grant (0052, W-222), written only through `product_install` and
 * `product_uninstall`; a removed one keeps its row. `revision` is the organization's write that touched the row last,
 * and the highest is the version of its installs.
 */
export type ProductInstallRow = {
  id: string
  org_id: string
  product: string
  grant_id: string
  tier: string | null
  units: number
  revision: number
  installed_at: string
  removed_at: string | null
}
export type ProductInstallVerdict = 'installed' | 'stale' | 'ungranted' | 'taken'
export type ProductUninstallVerdict = 'removed' | 'missing'

/* ── the clip era's files (migration 0006), read only by an account's erasure (0038, PRD-61) ── */

/** What an erasure reads of a clip: the files it kept in the private bucket `clips`, deleted before its rows. */
export type ClipFileRow = {
  id: string
  org_id: string
  /** the 9:16 file's key */
  storage_path: string | null
  /** its thumbnail's key */
  thumb_storage_path: string | null
}

/** What becomes of one organization of an account when the account is erased (`erasure_plan`, 0038). */
export type ErasureFate = 'erase' | 'held' | 'leave' | 'refuse'

/* ── Rust Ops' journal (migration 0033, ADR-180): the server reads it, Rust Ops writes it through its doors ── */

export type OpsAllocationRow = {
  server_id: string
  org_id: string
  /** where the server stands between the company and its owner, and the revision each move adds one to (0039) */
  stage: string
  revision: number
  generation: number
  moved_at: string
}

export type OpsIntentRow = {
  id: number
  org_id: string
  server_id: string
  generation: number
  /** a reinstall is a command of the handover back to the company, under one generation (0048) */
  kind: 'create' | 'cancel' | 'reinstall'
  attempt: number
  outcome: 'reserved' | 'unknown' | 'accepted' | 'refused'
  /** the provider's own id for the server, once an order was accepted */
  provider_ref: string | null
  holder: string
  claim_version: number
  leased_until: string
  reserved_at: string
  settled_at: string | null
  /** of a reinstall nobody answered for, the platform administrator who looked at the server (0051) */
  found_by: string | null
}

/** What the hosting door's receipt says of a command (`ops_dispatch_once`, migration 0035, ADR-190). */
export type OpsDispatchVerdict = 'dispatch' | 'repeat' | 'stale' | 'unreserved'

/** Whether a start of work on a managed server may go, and what its lease's end found (migration 0043, ADR-199). */
export type OpsStartVerdict = 'open' | 'held' | 'unadopted'
export type OpsStartEnd = 'closed' | 'missing'
export type OpsStartKind = 'run' | 'publication' | 'change'

/** What becomes of a host that brings its server's token (migration 0047, ADR-206); a generation comes with `enrolled` alone. */
export type OpsAgentVerdict = 'enrolled' | 'later' | 'unknown' | 'spent' | 'ended' | 'expired' | 'stale' | 'reused'

/** A start's lease: on its way until `expires_at`, and nobody's to know after it (`unknown_at` when its door said so) */
export type OpsStartRow = {
  id: string
  server_id: string
  org_id: string
  generation: number
  kind: OpsStartKind
  opened_at: string
  expires_at: string
  unknown_at: string | null
}

/** What the product reports of its part of a server's handover (migration 0042), a person's word at its review (0045), and the journal's word for each (0043). */
export type OpsFact = 'intake_frozen' | 'drained' | 'reviewed'
export type OpsReportVerdict = 'written' | 'starting' | 'stale' | 'unadopted'
/** A release of a managed server (migrations 0053, 0054 and 0060): its number given, then what was signed kept under it, then how it ended. */
export type OpsReleaseRow = {
  server_id: string
  org_id: string
  sequence: number
  generation: number
  reserved_at: string
  /** what was signed, all four or none */
  manifest: string | null
  signature: string | null
  artifact: string | null
  kept_at: string | null
  /** the number of the release it was told to go back to, as its own was given; none when its host had none */
  way_back: number | null
  /** its operator's word, given as it was issued, that it is offered whatever work of the customer's it stops */
  over_work: boolean
  /** since when the server's engine has not answered while this release waits; none once it did */
  unheard_since: string | null
  /** in its host's word, or `customer_busy` for one the product put off */
  ended: 'healthy' | 'rolled_back' | 'stuck' | 'refused' | 'customer_busy' | null
  /** why its host would not begin it, of one that ended `refused` */
  refusal: string | null
  reported_at: string | null
  /** when a person was told that its host had been given it and never ended it */
  told_at: string | null
}

/** What the journal says to a host's word on how a release ended — see 0053 and 0054. */
export type OpsReleaseReportVerdict = 'written' | 'settled' | 'unknown' | 'refused'
export type OpsReviewVerdict = Exclude<OpsReportVerdict, 'starting'>
/** The journal's word for an operator's on a step that failed, or on a reinstall nobody answered for (migration 0051, ADR-221) */
export type OpsResumeVerdict = 'moved' | 'stale' | 'unadopted'
export type OpsReinstallFoundVerdict = 'written' | 'settled' | 'stale' | 'unadopted'
/** Whether what a server's owner takes away was verified, given up in writing, or is not there yet. */
export type OpsExport = 'verified' | 'waived' | 'missing'

/** One fact at one revision of a server; the last two are a drain's alone */
export type OpsReportRow = {
  server_id: string
  org_id: string
  revision: number
  fact: OpsFact
  unknown_effects: number | null
  export: OpsExport | null
  /** of a review, the platform administrator who looked (0045); null for the product's own facts */
  reviewed_by: string | null
  reported_at: string
}

/* ── exports of a person's own videos from Google (migration 0049) ─────────── */

/** A person's consent to export one channel's public videos, apart from the channel's publishing account. */
export type PortabilityGrantRow = {
  id: string
  org_id: string
  channel_id: string
  granted_by: string
  /** AES-256-GCM envelopes, both — decrypted server-side only */
  token_ciphertext: string
  token_expires_at: string
  refresh_ciphertext: string
  /** when Google ends the grant; null when its answer named no end */
  grant_ends_at: string | null
  created_at: string
  updated_at: string
}

/** `asked` is wanted and not accepted by Google yet; the rest are Google's own states */
export type PortabilityExportState = 'asked' | 'in-progress' | 'complete' | 'failed' | 'cancelled'

/** One export asked for under a grant; one at a time runs per grant. */
export type PortabilityExportRow = {
  id: string
  org_id: string
  grant_id: string
  state: PortabilityExportState
  /** Google's job, and when Google accepted it; a try again is a new job */
  job_id: string | null
  job_at: string | null
  /** when Google was asked to start it (the first ask, if one went unanswered): a video made public later is taken not to be in it */
  asked_at: string
  /** when Google last said how it stands */
  checked_at: string | null
  /** how often it was tried again after it failed, three at most */
  tries: number
  /** before Google accepted it, when it may be asked to start it; after, when the next export may be asked for */
  next_start_at: string
  /** until when one worker holds the right to call Google for it */
  held_until: string | null
  /** the signed addresses of a complete export, as an AES-256-GCM envelope — decrypted server-side only */
  addresses_ciphertext: string | null
  addresses_end_at: string | null
  created_at: string
  updated_at: string
}

// Shape matches supabase-js generated types (Relationships is required for the
// client to infer Row types instead of falling back to `any`).
export type VaultConsumerRow = {
  id: string
  org_id: string
  name: string
  kind: 'server' | 'standalone'
  secret_digest: string
  issued_by: string
  issued_at: string
  revoked_at: string | null
  revision: number
}

export type VaultGrantRow = {
  id: string
  org_id: string
  consumer_id: string
  function_id: string
  version: number
  budget_units: number
  expires_at: string
  issued_by: string
  issued_at: string
  revoked_at: string | null
}

export type VaultInvocationRow = {
  org_id: string
  consumer_id: string
  request_id: string
  fingerprint: string
  grant_id: string
  function_id: string
  version: number
  units: number
  expires_at: string
  state: 'running' | 'unresolved' | 'settled' | 'released' | 'forgotten'
  output: unknown
  why: 'failed' | 'bad-output' | null
  started_at: string
  ended_at: string | null
  resolved_by: string | null
  told_at: string | null
}

type Table<Row> = {
  Row: Row
  Insert: Partial<Row>
  Update: Partial<Row>
  Relationships: []
}

export type Database = {
  public: {
    Tables: {
      organizations: Table<Organization>
      memberships: Table<Membership>
      invitations: Table<Invitation>
      profiles: Table<Profile>
      org_secrets: Table<OrgSecret>
      engine_connections: Table<EngineConnectionRow>
      workflow_installs: Table<WorkflowInstallRow>
      workflow_runs: Table<WorkflowRunRow>
      managed_servers: Table<ManagedServerRow>
      publishing_accounts: Table<PublishingAccountRow>
      publications: Table<PublicationRow>
      source_channels: Table<SourceChannelRow>
      channel_videos: Table<ChannelVideoRow>
      automations: Table<AutomationRow>
      automation_jobs: Table<AutomationJobRow>
      automation_watch: Table<AutomationWatchRow>
      clip_drafts: Table<ClipDraftRow>
      grant_events: Table<GrantEventRow>
      product_installs: Table<ProductInstallRow>
      ops_allocations: Table<OpsAllocationRow>
      ops_intents: Table<OpsIntentRow>
      ops_starts: Table<OpsStartRow>
      ops_reports: Table<OpsReportRow>
      ops_releases: Table<OpsReleaseRow>
      clips: Table<ClipFileRow>
      portability_grants: Table<PortabilityGrantRow>
      portability_exports: Table<PortabilityExportRow>
      vault_consumers: Table<VaultConsumerRow>
      vault_grants: Table<VaultGrantRow>
      vault_invocations: Table<VaultInvocationRow>
    }
    Views: Record<string, never>
    Functions: {
      /** creates the org and its owner membership — see 0013 §11 — once for each request key — see 0037 */
      provision_org: {
        Args: { p_name: string; p_slug: string; p_owner: string; p_request_key?: string }
        Returns: string
      }
      /** the hosting door's receipt for one of Rust Ops' commands, added before the provider is called — see 0035 */
      ops_dispatch_once: {
        Args: { p_server: string; p_generation: number; p_kind: OpsIntentRow['kind']; p_attempt: number }
        Returns: { verdict: OpsDispatchVerdict; intent_id: number | null; org_id: string | null }[]
      }
      /** a start of work on a managed server, allowed under its door's own ticket or held — see 0043 */
      ops_start_open: {
        Args: { p_ticket: string; p_server: string; p_org: string; p_kind: OpsStartKind }
        Returns: OpsStartVerdict
      }
      /** that start's lease let go once it is known what came of it, or kept as unknown — see 0043 */
      ops_start_close: {
        Args: { p_ticket: string; p_org: string; p_outcome: 'settled' | 'unknown' }
        Returns: OpsStartEnd
      }
      /** a fact of the product's part of a handover, at the revision its server was read at — see 0044 */
      ops_report: {
        Args: {
          p_server: string
          p_org: string
          p_seen: number
          p_fact: Exclude<OpsFact, 'reviewed'>
          p_unknown: number | null
          p_export: OpsExport | null
        }
        Returns: OpsReportVerdict
      }
      /** a person's word that ends a drain's review, letting go of the posts they looked at — see 0045 */
      ops_review: {
        Args: { p_server: string; p_org: string; p_seen: number; p_by: string; p_starts: string[] }
        Returns: OpsReviewVerdict
      }
      /** an operator who looked sends a failed step on, its host waited for a day more — see 0051 */
      ops_resume: {
        Args: { p_server: string; p_org: string; p_seen: number; p_by: string }
        Returns: OpsResumeVerdict
      }
      /** what an operator found of a reinstall nobody answered for — see 0051 */
      ops_reinstall_found: {
        Args: { p_server: string; p_org: string; p_seen: number; p_by: string; p_taken: boolean }
        Returns: OpsReinstallFoundVerdict
      }
      /** a one-use token for the next host of a server, said this once, or why there is none — see 0047 */
      ops_agent_open: {
        Args: { p_server: string; p_generation: number; p_minutes: number }
        Returns: { verdict: 'opened' | 'stale' | 'held' | 'unadopted'; token: string | null }[]
      }
      /** the host that brings a server's token let in by its public key, both in hex, or why not — see 0047 */
      ops_agent_enroll: {
        Args: { p_server: string; p_token: string; p_key: string }
        Returns: { verdict: OpsAgentVerdict; generation: number | null }[]
      }
      /** the server a host's public key speaks for and its generation now, or no row — see 0047 */
      ops_agent_standing: {
        Args: { p_key: string }
        Returns: { server_id: string; generation: number }[]
      }
      /** the servers whose token ran out with no host let in, each named once — see 0047 */
      ops_agents_unclaimed: {
        Args: Record<string, never>
        Returns: { server_id: string; org_id: string; generation: number }[]
      }
      /** the hosts that are in and have asked nothing for so many hours, each named once until it asks again — see 0060 */
      ops_agents_silent: {
        Args: { p_hours: number }
        Returns: { server_id: string; org_id: string; silent_since: string }[]
      }
      /** the releases kept so many hours ago that their host, which asked since, has not ended, each named once — see 0060 */
      ops_releases_unended: {
        Args: { p_hours: number }
        Returns: { server_id: string; org_id: string; sequence: number; kept_at: string }[]
      }
      /** a host's generation and the newest release waiting for it, whole or null; no row for a key not in — see 0053 */
      ops_release_newest: {
        Args: { p_key: string }
        Returns: { generation: number; manifest: string | null; signature: string | null; artifact: string | null }[]
      }
      /** how a release ended, in the word of the host that is in — see 0053 */
      ops_release_report: {
        Args: { p_key: string; p_sequence: number; p_ended: 'healthy' | 'rolled_back' | 'stuck' }
        Returns: { verdict: OpsReleaseReportVerdict; generation: number | null }[]
      }
      /** a release the host that is in would not apply, and why, a word of the agent's list — see 0054 */
      ops_release_refuse: {
        Args: { p_key: string; p_sequence: number; p_refusal: string }
        Returns: { verdict: OpsReleaseReportVerdict; generation: number | null }[]
      }
      /** a release that waited for its customer's work as long as it may, ended without being run over it — see 0054 */
      ops_release_put_off: {
        Args: { p_server: string; p_sequence: number }
        Returns: Exclude<OpsReleaseReportVerdict, 'refused'>
      }
      /** whether the server's engine answered as a release waited: the first silence is kept until it does — see 0054 */
      ops_release_unheard: {
        Args: { p_server: string; p_sequence: number; p_unheard: boolean }
        Returns: undefined
      }
      /** one product installed under a grant, while the installs are at the version it was decided from — see 0052 */
      product_install: {
        Args: {
          p_install: string
          p_org: string
          p_seen: number
          p_product: string
          p_grant: string
          p_tier: string | null
          p_units: number
        }
        Returns: ProductInstallVerdict
      }
      /** an install removed, its row kept and its units given back — see 0052 */
      product_uninstall: {
        Args: { p_org: string; p_install: string }
        Returns: ProductUninstallVerdict
      }
      /** what becomes of each organization of an account when it is erased, and what goes first with it — see 0038 */
      erasure_plan: {
        Args: { p_account: string }
        Returns: {
          org_id: string
          name: string
          fate: ErasureFate
          publishing: number | null
          engines: number | null
          clip_files: number | null
          servers: number | null
          export_grants: number | null
        }[]
      }
      /** the account's organizations erased as the confirmed plan says, in one transaction — see 0038 */
      /** one consumer's records, their revision and the moment — see 0055 */
      vault_view: { Args: { p_org: string; p_consumer: string; p_request: string }; Returns: unknown }
      vault_write: { Args: { p_org: string; p_consumer: string; p_seen: number; p_record: unknown }; Returns: string }
      vault_consumer_issue: {
        Args: { p_consumer: string; p_org: string; p_name: string; p_kind: string; p_digest: string; p_by: string }
        Returns: string
      }
      vault_consumer_revoke: { Args: { p_org: string; p_consumer: string }; Returns: string }
      vault_grant_issue: {
        Args: { p_grant: string; p_org: string; p_consumer: string; p_function: string; p_version: number; p_budget: number; p_expires: string; p_by: string }
        Returns: string
      }
      vault_grant_revoke: { Args: { p_org: string; p_grant: string }; Returns: string }
      vault_tell_waiting: {
        Args: { p_releasable: readonly string[]; p_limit: number }
        Returns: { org_id: string; consumer_id: string; request_id: string; function_id: string }[]
      }
      erase_account: {
        Args: { p_account: string; p_erase: string[] }
        Returns: { erased: string[]; left: string[] }
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
