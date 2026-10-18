-- ============================================================================
-- UwUMat9 — seed data for the demo org (single-tenant v1).
-- Safe to re-run: content_profile/settings use ON CONFLICT DO NOTHING; ideas,
-- tools and scenarios are cleared for the demo org then re-inserted.
-- Demo org id: 00000000-0000-0000-0000-000000000001
-- ============================================================================

-- ---- content profile (example defaults; the owner edits these) --------------
insert into public.content_profile
  (org_id, niche, content_description, main_goal, target_audience, budget_monthly,
   device, current_plan, languages, tone, posting_frequency, notes)
values
  ('00000000-0000-0000-0000-000000000001',
   'Long-form YouTube to Short-form Vertical Automation',
   'Automatically extract high-retention vertical clips optimized for each platform and publish on schedule.',
   'Grow followers and cross-platform reach',
   'Creators and audiences aged 18–35 interested in fast-paced insights',
   50,
   'both',
   'Transitioning from manual posting to full end-to-end automation',
   'English, Arabic',
   'Direct, fast-paced, and engaging',
   '3 clips per day',
   'Focus on a strong hook in the first 3 seconds and clear captions.')
on conflict (org_id) do nothing;

-- ---- settings ---------------------------------------------------------------
insert into public.settings
  (org_id, automation_level, daily_post_limit, default_platforms, timezone,
   ai_primary_provider, ai_fallback_provider, require_publish_confirmation)
values
  ('00000000-0000-0000-0000-000000000001', 'review', 5,
   '["youtube","tiktok","facebook"]'::jsonb, 'Africa/Cairo',
   'nim', 'gemini', true)
on conflict (org_id) do nothing;

-- ---- reset demo-org catalog rows before re-seeding --------------------------
delete from public.idea_platforms where org_id = '00000000-0000-0000-0000-000000000001';
delete from public.ideas          where org_id = '00000000-0000-0000-0000-000000000001';
delete from public.tools          where org_id = '00000000-0000-0000-0000-000000000001';
delete from public.cost_scenarios where org_id = '00000000-0000-0000-0000-000000000001';

-- ---- ideas ------------------------------------------------------------------
insert into public.ideas (id, org_id, title, tag, emoji, summary, benefit, timing, cost_low, cost_high, status) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001',
   'Turn Long YouTube Videos into Shorts', 'Repurposing', '✂️',
   'Slice each long-form video into 5–10 high-retention vertical clips.',
   'High-frequency daily output with minimal effort — dozens of clips from a single video.',
   'Ongoing — on every new video', 0, 30, 'active'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001',
   'Podcast Peak Moments', 'Podcast', '🎙️',
   'Extract the strongest insights from podcast episodes as standalone vertical clips.',
   'Highlights your best ideas and drives new listeners to the full episode.',
   'After every episode', 0, 25, 'active'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001',
   'Daily Quick Actionable Tips', 'Educational', '💡',
   'One short clip delivering a single immediately actionable tip every day.',
   'Builds a daily viewing habit and boosts save/share rates.',
   'Daily', 0, 10, 'new'),
  ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001',
   'Top 5 Rankings & Lists', 'Engaging', '🏆',
   'Fast-paced "Top 5" breakdowns in your niche.',
   'High shareability, bookmarks, and comment debates.',
   'Weekly', 0, 15, 'new'),
  ('10000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000001',
   'Trend & Breaking News Reactions', 'Trending', '🔥',
   'Rapid commentary clip reacting to a breaking trend or news item in your space.',
   'Captures trend velocity for rapid organic reach.',
   'Immediate when a trend breaks', 0, 12, 'new');

-- ---- idea_platforms ---------------------------------------------------------
insert into public.idea_platforms (org_id, idea_id, platform, details) values
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'youtube',
   '{"format":"9:16 Shorts","lengthSec":60,"share":40,"bestHour":20}'::jsonb),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'tiktok',
   '{"format":"9:16 Vertical","lengthSec":60,"share":35,"bestHour":19}'::jsonb),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'facebook',
   '{"format":"Reels 9:16","lengthSec":90,"share":25,"bestHour":21}'::jsonb),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'youtube',
   '{"format":"9:16 Shorts","lengthSec":60,"share":50,"bestHour":20}'::jsonb),
  ('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'tiktok',
   '{"format":"9:16 Vertical","lengthSec":60,"share":50,"bestHour":21}'::jsonb),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 'tiktok',
   '{"format":"9:16 Vertical","lengthSec":30,"share":55,"bestHour":11}'::jsonb),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 'youtube',
   '{"format":"Shorts","lengthSec":30,"share":45,"bestHour":12}'::jsonb),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000004', 'youtube',
   '{"format":"Shorts","lengthSec":60,"share":100,"bestHour":18}'::jsonb),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000005', 'tiktok',
   '{"format":"9:16 Vertical","lengthSec":45,"share":100,"bestHour":20}'::jsonb);

-- ---- tools (33) -------------------------------------------------------------
insert into public.tools (org_id, name, category, purpose, when_needed, price_low, price_high, unit, note, url, alts) values
  ('00000000-0000-0000-0000-000000000001', 'yt-dlp', 'Download & Media', 'Download source videos from YouTube and other platforms.', 'At the start of every clipping job.', 0, 0, 'free', 'Open source — core ingestion tool.', 'https://github.com/yt-dlp/yt-dlp', '["youtube-dl"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'FFmpeg', 'Download & Media', 'Trim video, convert to 9:16 vertical, and normalize audio.', 'On every cut and reframe job.', 0, 0, 'free', 'Core media processing engine in the worker.', 'https://ffmpeg.org', '["HandBrake"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Whisper (Local)', 'AI', 'Speech-to-text transcription.', 'For accurate captions and transcript-based moment selection.', 0, 0, 'free', 'Runs locally — requires compute resources.', 'https://github.com/openai/whisper', '["faster-whisper","Deepgram"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Supabase', 'Infrastructure', 'Postgres database, authentication, and storage with RLS.', 'Primary data backbone of the platform.', 0, 25, 'monthly', 'Free tier covers initial workloads.', 'https://supabase.com', '["Neon","Firebase"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Contabo / Hostinger VPS', 'Infrastructure', 'Host all Docker services and workers.', 'Running the app, n8n, and media worker.', 6, 30, 'monthly', 'Cost-effective dedicated VPS compute.', 'https://contabo.com', '["Hetzner","DigitalOcean"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Docker', 'Infrastructure', 'Run services in isolated containers.', 'Production deployment and local development.', 0, 0, 'free', 'Docker Compose orchestrates all services.', 'https://docker.com', '["Podman"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Caddy / Traefik', 'Infrastructure', 'Reverse proxy with automatic HTTPS.', 'Serving the application over TLS.', 0, 0, 'free', 'Automatic SSL certificate management.', 'https://caddyserver.com', '["Nginx","Traefik"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'n8n', 'Automation', 'Orchestrate production and publishing workflows.', 'Connecting clipping, AI scoring, and publishing.', 0, 20, 'monthly', 'Free when self-hosted.', 'https://n8n.io', '["Make","Zapier"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Cloudflare R2', 'Infrastructure', 'Object storage for source videos and finished clips.', 'Storing large media files with zero egress fees.', 0, 15, 'monthly', 'Zero egress bandwidth charges.', 'https://cloudflare.com/products/r2', '["Backblaze B2","AWS S3"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'NVIDIA NIM', 'AI', 'Primary OpenAI-compatible LLM inference.', 'Selecting moments and generating captions.', 0, 0, 'free', '~40 req/min — uses automatic backoff.', 'https://build.nvidia.com', '["OpenAI","Anthropic"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Google Gemini', 'AI', 'Primary & fallback multimodal AI provider.', 'Moment selection, scoring, and caption generation.', 0, 12, 'monthly', 'Generous free tier (~1,500 req/day).', 'https://ai.google.dev', '["NVIDIA NIM","OpenAI"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Ollama', 'AI', 'Run local LLM models on your own hardware.', 'Lightweight caption and hashtag tasks at zero cost.', 0, 0, 'free', 'Requires 5–9 GB RAM per model.', 'https://ollama.com', '["LM Studio"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'OpenAI GPT-4o', 'AI', 'High-accuracy commercial LLM alternative.', 'When premium paid reasoning quality is needed.', 5, 50, 'monthly', 'Optional — billed by token usage.', 'https://openai.com', '["Anthropic Claude"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Anthropic Claude', 'AI', 'Alternative LLM for copywriting and analysis.', 'Advanced captioning and editorial tasks.', 5, 50, 'monthly', 'Optional — billed by token usage.', 'https://anthropic.com', '["OpenAI GPT-4o"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Opus Clip', 'Clip Selection', 'Turnkey automatic clipping with virality scoring.', 'Commercial off-the-shelf alternative to the pipeline.', 0, 29, 'monthly', 'Saves setup time at a monthly subscription cost.', 'https://opus.pro', '["Vizard","Klap"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Vizard.ai', 'Clip Selection', 'Repurpose long videos into social-ready shorts.', 'Alternative for automated clipping.', 0, 30, 'monthly', 'Limited free tier available.', 'https://vizard.ai', '["Opus Clip","Klap"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Klap', 'Clip Selection', 'Automated YouTube-to-Shorts/TikTok clipping.', 'Fast commercial alternative for clipping.', 0, 29, 'monthly', 'Limited free tier available.', 'https://klap.app', '["Opus Clip","Vizard"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Submagic', 'Captions', 'Dynamic animated captions and B-roll effects.', 'Enhancing visual hook retention on vertical clips.', 0, 25, 'monthly', 'Tailored for short-form vertical video.', 'https://submagic.co', '["CapCut","Kapwing"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'CapCut', 'Video Editing', 'Fast manual editing and auto-captions.', 'Final manual polish before publishing.', 0, 8, 'monthly', 'Capable free version available.', 'https://capcut.com', '["DaVinci Resolve","Kapwing"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'DaVinci Resolve', 'Video Editing', 'Professional non-linear editing and color grading.', 'Advanced manual post-production.', 0, 0, 'free', 'Free version covers 95% of creator needs.', 'https://blackmagicdesign.com', '["CapCut","Premiere"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Descript', 'Video Editing', 'Edit video and audio by editing text transcripts.', 'Fast filler-word removal and transcript cutting.', 0, 24, 'monthly', 'Limited free tier available.', 'https://descript.com', '["Kapwing"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Kapwing', 'Video Editing', 'Browser-based video editing and subtitling.', 'Lightweight cloud editing.', 0, 24, 'monthly', 'Runs entirely in the browser.', 'https://kapwing.com', '["CapCut","Descript"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'ElevenLabs', 'Audio', 'High-realism AI voiceover and dubbing.', 'Adding AI narration or multilingual voiceovers.', 0, 22, 'monthly', 'Supports multilingual voices.', 'https://elevenlabs.io', '["PlayHT"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'PlayHT', 'Audio', 'AI text-to-speech generation.', 'Alternative for voiceover synthesis.', 0, 39, 'monthly', 'Limited free tier available.', 'https://play.ht', '["ElevenLabs"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Canva', 'Design', 'Design thumbnails, covers, and visual assets.', 'Creating custom reel covers and channel graphics.', 0, 13, 'monthly', 'Free tier is sufficient for most teams.', 'https://canva.com', '["Photopea","Figma"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Photopea', 'Design', 'Free browser-based PSD/image editor.', 'Quick zero-cost image edits.', 0, 0, 'free', 'Runs in the browser.', 'https://photopea.com', '["Canva","GIMP"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Metricool', 'Scheduling & Analytics', 'Cross-platform scheduling and unified analytics.', 'Closing analytics gaps across social platforms.', 0, 18, 'monthly', 'Supports multi-platform reporting.', 'https://metricool.com', '["Buffer","Publer"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Buffer', 'Scheduling & Analytics', 'Clean social media post scheduling.', 'Simple off-the-shelf scheduling alternative.', 0, 6, 'monthly', 'Free tier for up to 3 channels.', 'https://buffer.com', '["Metricool","Publer"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Publer', 'Scheduling & Analytics', 'Multi-platform bulk scheduling and management.', 'Alternative scheduler with bulk workflows.', 0, 12, 'monthly', 'Free tier available.', 'https://publer.io', '["Metricool","Buffer"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'TubeBuddy', 'Analytics', 'YouTube channel optimization and keyword research.', 'Tag, title, and SEO research.', 0, 8, 'monthly', 'Browser extension for YouTube.', 'https://tubebuddy.com', '["VidIQ"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'VidIQ', 'Analytics', 'YouTube growth analytics and topic ideation.', 'Tracking channel velocity and keyword trends.', 0, 10, 'monthly', 'Free tier available.', 'https://vidiq.com', '["TubeBuddy"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Bitwarden', 'Security', 'Team password and API secret management.', 'Storing developer credentials securely.', 0, 3, 'monthly', 'Generous open-source free tier.', 'https://bitwarden.com', '["1Password"]'::jsonb),
  ('00000000-0000-0000-0000-000000000001', 'Cloudflare (DNS/CDN)', 'Infrastructure', 'Global DNS, edge caching, and DDoS protection.', 'Domain routing and edge security.', 0, 20, 'monthly', 'Free tier covers DNS and CDN.', 'https://cloudflare.com', '["Route53"]'::jsonb);

-- ---- cost scenarios (4) -----------------------------------------------------
insert into public.cost_scenarios (org_id, name, low, high, items, description) values
  ('00000000-0000-0000-0000-000000000001', '100% Free Baseline', 0, 0,
   '["yt-dlp","FFmpeg","Ollama","n8n","Supabase","CapCut"]'::jsonb,
   'All open-source and free-tier tools — ideal for testing and initial validation.'),
  ('00000000-0000-0000-0000-000000000001', 'Starter Self-Hosted', 6, 40,
   '["Contabo / Hostinger VPS","Supabase","Cloudflare R2","n8n","Google Gemini"]'::jsonb,
   'Self-hosted automation stack + free AI tiers with dedicated VPS & R2 storage.'),
  ('00000000-0000-0000-0000-000000000001', 'Pro Creator Stack', 40, 120,
   '["Opus Clip","ElevenLabs","Canva","Metricool","Contabo / Hostinger VPS"]'::jsonb,
   'Paid time-saving SaaS tools combined with automated publishing and analytics.'),
  ('00000000-0000-0000-0000-000000000001', 'Agency Scale', 120, 400,
   '["OpenAI GPT-4o","Anthropic Claude","Opus Clip","ElevenLabs","Metricool","Supabase"]'::jsonb,
   'Full commercial APIs and high-volume multi-channel automation for agencies.');
