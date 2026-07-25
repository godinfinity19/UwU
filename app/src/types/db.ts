/**
 * Hand-written database types for the tables used in Phase 1.
 * Later phases (clips, posts, metrics, jobs, agent_*) extend this as they land.
 * Keep in sync with /supabase/migrations.
 *
 * NOTE: row shapes are `type` aliases (not `interface`) on purpose — interfaces
 * are not assignable to `Record<string, unknown>`, which breaks supabase-js
 * `GenericSchema` inference and silently degrades every row to `any`.
 */

export type Platform = 'youtube' | 'tiktok' | 'facebook' | 'snapchat' | 'instagram'
export type Device = 'phone' | 'computer' | 'both'
export type AutomationLevel = 'manual' | 'review' | 'auto'
export type AiProvider = 'nim' | 'ollama' | 'gemini'
export type IdeaStatus = 'new' | 'active' | 'paused' | 'archived'
export type UserRole = 'owner' | 'member'
export type N8nStatus = 'disconnected' | 'connected' | 'error'

export type IdeaPlatformDetails = {
  format?: string
  length?: string
  quota?: string
  best_time?: string
  [key: string]: unknown
}

export type CostScenarioItem = {
  label: string
  low: number
  high: number
}

export type Profile = {
  id: string
  org_id: string
  user_id: string
  display_name: string | null
  email: string | null
  avatar_url: string | null
  role: UserRole
  created_at: string
  updated_at: string
}

export type ContentProfile = {
  id: string
  org_id: string
  niche: string | null
  content_description: string | null
  main_goal: string | null
  target_audience: string | null
  budget_monthly: number | null
  device: Device | null
  current_plan: string | null
  languages: string | null
  tone: string | null
  posting_frequency: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export type Settings = {
  id: string
  org_id: string
  automation_level: AutomationLevel
  daily_post_limit: number
  default_platforms: Platform[]
  timezone: string
  ai_primary_provider: AiProvider
  ai_fallback_provider: AiProvider
  require_publish_confirmation: boolean
  created_at: string
  updated_at: string
}

export type Idea = {
  id: string
  org_id: string
  title: string
  tag: string | null
  emoji: string | null
  summary: string | null
  benefit: string | null
  timing: string | null
  cost_low: number | null
  cost_high: number | null
  status: IdeaStatus
  created_at: string
  updated_at: string
}

export type IdeaPlatform = {
  id: string
  org_id: string
  idea_id: string
  platform: Platform
  details: IdeaPlatformDetails
  created_at: string
  updated_at: string
}

export type Tool = {
  id: string
  org_id: string
  name: string
  category: string | null
  purpose: string | null
  when_needed: string | null
  price_low: number | null
  price_high: number | null
  unit: string | null
  note: string | null
  url: string | null
  alts: string[]
  created_at: string
  updated_at: string
}

export type CostScenario = {
  id: string
  org_id: string
  name: string
  low: number
  high: number
  items: CostScenarioItem[]
  description: string | null
  created_at: string
  updated_at: string
}

export type N8nConnection = {
  id: string
  org_id: string
  base_url: string | null
  secret_ciphertext: string | null
  api_key_ciphertext: string | null
  workflows_installed: boolean
  workflows_installed_at: string | null
  status: N8nStatus
  last_tested_at: string | null
  last_error: string | null
  created_at: string
  updated_at: string
}

export type ClipStatus = 'draft' | 'approved' | 'scheduled' | 'published' | 'failed' | 'rejected'

export type SourceVideo = {
  id: string
  org_id: string
  source_id: string | null
  platform_video_id: string | null
  title: string | null
  url: string | null
  duration_s: number | null
  downloaded: boolean
  storage_path: string | null
  status: string
  created_at: string
  updated_at: string
}

export type Clip = {
  id: string
  org_id: string
  source_video_id: string | null
  title: string | null
  start_s: number | null
  end_s: number | null
  duration_s: number | null
  vertical_path: string | null
  thumb_path: string | null
  storage_path: string | null
  thumb_storage_path: string | null
  virality_score: number | null
  caption: string | null
  hashtags: string[]
  status: ClipStatus
  created_at: string
  updated_at: string
}

export type Post = {
  id: string
  org_id: string
  clip_id: string | null
  platform: Platform
  platform_account_id: string | null
  scheduled_at: string | null
  published_at: string | null
  external_post_id: string | null
  /** Per-platform title override (else derived from the clip caption). */
  title: string | null
  /** Per-platform hashtags (owner-editable in the publish modal). */
  hashtags: string[]
  status: string
  error: string | null
  created_at: string
  updated_at: string
}

// Encrypted secrets vault (service-role only). `value_ciphertext` is AES-256-GCM.
export type OrgSecret = {
  id: string
  org_id: string
  key: string
  value_ciphertext: string
  meta: Record<string, unknown>
  created_at: string
  updated_at: string
}

// Shape matches supabase-js generated types (Relationships is required for the
// client to infer Row types instead of falling back to `any`).
type Table<Row> = {
  Row: Row
  Insert: Partial<Row>
  Update: Partial<Row>
  Relationships: []
}

export type Database = {
  public: {
    Tables: {
      profiles: Table<Profile>
      content_profile: Table<ContentProfile>
      settings: Table<Settings>
      ideas: Table<Idea>
      idea_platforms: Table<IdeaPlatform>
      tools: Table<Tool>
      cost_scenarios: Table<CostScenario>
      n8n_connections: Table<N8nConnection>
      org_secrets: Table<OrgSecret>
      source_videos: Table<SourceVideo>
      clips: Table<Clip>
      posts: Table<Post>
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
