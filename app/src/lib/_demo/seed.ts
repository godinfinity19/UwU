/**
 * ⚠️ DEMO DATA / DEMO LOGIC — NOT the application's data layer.
 *
 * This file arrived with the transplanted design system. It exists so the landing
 * page's hero can render a miniature dashboard with live-looking numbers, and so
 * the shell components have something to bind to. Every number it produces is
 * invented.
 *
 * The REAL data layer is Supabase, reached from Server Components and Server
 * Actions via app/src/lib/data/* and app/src/lib/supabase/*. If you are looking
 * for clips, posts, sources or settings, this is not it.
 *
 * Never import this from a dashboard route.
 */
/**
 * The seed keeps a FROZEN instant, unlike the rest of the product.
 *
 * Its only consumer is the landing page's miniature dashboard, whose numbers must
 * be byte-stable so the marketing screenshot never drifts. Pointing it at the live
 * request stamp would make the mock's "2h ago" labels move for no reason.
 */
const NOW = new Date('2026-07-27T09:40:00.000Z');
import {
  studioDataSchema,
  type Clip,
  type ClipStatus,
  type Platform,
  type Post,
  type SourceVideo,
  type StudioData,
} from '@/lib/types';

/**
 * The seed.
 *
 * Internally consistent *by construction*, not by proof-reading. Every count on
 * every screen is bucketed from these rows: the KPIs, the fourteen-day trend,
 * the four goal rings, the platform table, the clip counters and the best-time
 * heat map all read the same arrays. There is no second place where a total is
 * written down, so there is nowhere for two numbers to disagree.
 *
 * Deterministic throughout — one LCG, no `Math.random()`, no `Date.now()`.
 */

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MIN = 60_000;

/** Lehmer / Park–Miller — small, seeded, stable across machines and builds */
function lcg(seed: number) {
  let s = seed % 2_147_483_647;
  if (s <= 0) s += 2_147_483_646;
  return () => (s = (s * 16_807) % 2_147_483_647) / 2_147_483_647;
}
const rnd = lcg(20_260_727);

const pick = <T,>(list: readonly T[], r: number): T => list[Math.floor(r * list.length) % list.length] as T;
const iso = (ms: number) => new Date(ms).toISOString();
const ago = (days: number, hours = 0, mins = 0) => NOW.getTime() - days * DAY - hours * HOUR - mins * MIN;
const ahead = (days: number, hours = 0, mins = 0) => NOW.getTime() + days * DAY + hours * HOUR + mins * MIN;

/* ── source videos ───────────────────────────────────────────────────────────
   Twenty-eight finished over ninety days — roughly two a week, which is the
   cadence the goals are set against. Then one mid-run, one failed and one
   queued, because those three states each need a population to render:
   the mid-run row carries `claimedAt` so the atomic-claim surface has something
   real to show, and the failed row carries the worker's own words rather than
   a generic string. */

const SOURCE_TITLES = [
  'How to Build a Reading Habit in 30 Days',
  'Open Session: Follower Q&A on Freelancing',
  'Book Review: "Atomic Habits"',
  'Full Day in the Life of a Remote Software Engineer',
  'The Difference Between Saving and Investing',
  'Conversation with a Startup Founder',
  'How to Study with Deep Focus',
  'Common Mistakes Every Beginner Photographer Makes',
  'Why Most Projects Fail in Their First Two Years',
  'Workshop: Planning a Full Month of Content',
  'How to Deal with Burnout',
  'AI and the Future of Work',
  'Introduction to Data Analysis for Non-Specialists',
  'Time Management for Students — Complete System',
] as const;

const TINTS = ['#D9542B', '#2C6EA8', '#B0810E', '#0E7C5A', '#7A4B8F'] as const;

/** ninety days back to two, ~3.2 days apart */
const DONE_DAYS = [
  90, 87, 84, 80, 77, 74, 70, 67, 64, 60, 57, 54, 50, 47, 44, 40, 37, 34, 30, 27, 24, 20, 17, 14, 10, 7, 4, 2,
] as const;

const FRAMES: [number, number][] = [
  [1920, 1080],
  [2560, 1440],
  [1280, 720],
];

export const sources: SourceVideo[] = (() => {
  const out: SourceVideo[] = [];

  DONE_DAYS.forEach((days, i) => {
    const n = i + 1;
    const round = Math.floor(i / SOURCE_TITLES.length);
    const stem = SOURCE_TITLES[i % SOURCE_TITLES.length] as string;
    const frame = FRAMES[i % FRAMES.length] as [number, number];
    out.push({
      id: `src-${String(n).padStart(2, '0')}`,
      platformVideoId: `yt_${(1_000_000 + n * 7_919).toString(36)}`,
      title: round === 0 ? stem : `${stem} — Part ${round + 1}`,
      url: `https://www.youtube.com/watch?v=${(1_000_000 + n * 7_919).toString(36)}`,
      durationSec: 1_800 + Math.floor(rnd() * 3_600),
      width: frame[0],
      height: frame[1],
      status: 'done',
      claimedAt: null,
      error: null,
      createdAt: iso(ago(days, Math.floor(rnd() * 9))),
      tint: TINTS[i % TINTS.length] as string,
    });
  });

  out.push({
    id: 'src-29',
    platformVideoId: 'yt_live_run',
    title: 'Workshop: From Idea to Published in Two Hours',
    url: 'https://www.youtube.com/watch?v=yt_live_run',
    durationSec: 4_260,
    width: 1920,
    height: 1080,
    status: 'processing',
    // this is what makes a crashed run recoverable instead of eternal
    claimedAt: iso(ago(0, 0, 8)),
    error: null,
    createdAt: iso(ago(0, 0, 9)),
    tint: TINTS[3] as string,
  });

  out.push({
    id: 'src-30',
    platformVideoId: 'yt_failed_dl',
    title: 'Live Stream: July Q&A',
    url: 'https://www.youtube.com/watch?v=yt_failed_dl',
    durationSec: 5_400,
    width: null,
    height: null,
    status: 'error',
    claimedAt: null,
    error:
      'yt-dlp: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication.',
    createdAt: iso(ago(1, 2)),
    tint: TINTS[4] as string,
  });

  out.push({
    id: 'src-31',
    platformVideoId: 'yt_queued',
    title: 'Weekly Episode: Tool Stack Review',
    url: 'https://www.youtube.com/watch?v=yt_queued',
    durationSec: 2_940,
    width: null,
    height: null,
    status: 'queued',
    claimedAt: null,
    error: null,
    createdAt: iso(ago(0, 0, 2)),
    tint: TINTS[1] as string,
  });

  return out;
})();

/* ── clips ───────────────────────────────────────────────────────────────────
   Three per finished source — that is a frozen rule of the pipeline — except
   src-12, which produced two: the third encode failed and the run still counted
   as a success. "Survivors only" is a real behaviour of this system, so the data
   carries it instead of pretending every source yields a clean three.

   Status follows age, because that is what actually happens: everything older
   than two weeks has been through review, and the last fortnight is the working
   set. Assigning statuses any other way would put the pipeline page and the
   trend chart in disagreement. */

const CAPTIONS = [
  'What nobody tells you about starting out',
  'The real difference between those who succeed and those who quit',
  'Try this method for just one week',
  'The real reason behind your procrastination',
  'The most common mistakes to avoid',
  'One focused step beats ten scattered ones',
  'It is not about time — it is about priorities',
  'If I could start over, I would do this first',
  'One small shift that changed my entire workflow',
  'Start here if you are building from scratch',
  'This is not theory — it is from real experience',
  'The first 30 days determine everything',
] as const;

const TAGS = [
  ['self_improvement', 'habits', 'productivity'],
  ['freelancing', 'skills', 'getting_started'],
  ['reading', 'books', 'summaries'],
  ['coding', 'remote_work', 'tech'],
  ['finance', 'investing', 'saving'],
  ['entrepreneurship', 'startups', 'funding'],
] as const;

/**
 * The working set — the last four sources, laid out so every state has a
 * population.
 *
 * Kept to four deliberately. Any more and the most recent *published* clip ends
 * up two weeks old, which empties the fourteen-day trend and drags the measured
 * daily rate toward zero — and a rate near zero makes the "your ceiling is far
 * above your real pace" rule fire on an artefact of the fixture rather than on
 * anything true.
 */
const RECENT_LADDER: Record<number, ClipStatus[]> = {
  24: ['published', 'approved', 'rejected'],
  25: ['published', 'approved', 'scheduled'],
  26: ['approved', 'scheduled', 'draft'],
  27: ['draft', 'draft', 'approved'],
};

const doneSources = sources.filter((s) => s.status === 'done');

export const clips: Clip[] = (() => {
  const out: Clip[] = [];
  let k = 0;

  doneSources.forEach((src, si) => {
    const yieldCount = src.id === 'src-12' ? 2 : 3;
    const base = new Date(src.createdAt).getTime();
    const ladder = RECENT_LADDER[si];

    for (let c = 0; c < yieldCount; c += 1) {
      const status: ClipStatus = ladder?.[c] ?? 'published';
      const startSec = 240 + c * 620 + Math.floor(rnd() * 180);
      const lengthSec = 95 + Math.floor(rnd() * 26); // the 95–120s window
      const createdAt = base + 2 * HOUR + c * 4 * MIN;

      out.push({
        id: `clip-${String(k + 1).padStart(3, '0')}`,
        sourceId: src.id,
        title: `${src.title} · Clip ${c + 1}`,
        caption: pick(CAPTIONS, rnd()),
        hashtags: pick(TAGS, rnd()).slice(),
        startSec,
        endSec: startSec + lengthSec,
        viralityScore: 52 + Math.floor(rnd() * 46),
        status,
        storageKey: `clips/${src.id}/${c + 1}.mp4`,
        hasThumbnail: rnd() > 0.12,
        hasCaptions: rnd() > 0.3,
        createdAt: iso(createdAt),
        updatedAt: iso(createdAt + 30 * MIN),
        publishingSince: null,
      });
      k += 1;
    }
  });

  /* One clip claimed by a publish run forty minutes ago, against an expected
     ninety seconds. This is the row the reconciler exists for — and the row the
     honest-failure panel renders. Without it that surface would be designed
     blind, against an empty state that never occurs in practice. */
  const stuck = out.find((c) => c.status === 'scheduled');
  if (stuck) stuck.publishingSince = iso(ago(0, 0, 40));

  /* Three high-scoring drafts nobody has reviewed — the opportunity engine
     reads exactly this and it must have something to find. */
  out
    .filter((c) => c.status === 'draft')
    .slice(0, 3)
    .forEach((c, i) => {
      c.viralityScore = 88 + i * 3;
    });

  return out;
})();

/* ── posts — the per-platform truth ──────────────────────────────────────────
   Publish times lean toward the evening with real noise, so the best-time
   algorithm has an actual signal to find rather than a flat grid where any
   ranking would be an artefact of the sort.

   Metrics follow what each platform genuinely returns:
     · YouTube  — views, likes, comments
     · Facebook — likes and comments only. `views` is null, and null is a real
                  answer here, never a zero
     · TikTok / Instagram / Snapchat — no analytics wired at all */

/**
 * The publish-hour distribution.
 *
 * Weighted, not uniform: 21:00 appears most, the 19–22 band dominates, and the
 * two daytime slots are rare. A flat spread would leave the best-time ranking
 * picking whichever cell the RNG happened to favour, which is exactly the
 * small-sample artefact the Laplace smoothing exists to suppress — a fixture
 * that produces it is testing the wrong thing.
 */
const EVENING = [21, 21, 21, 21, 20, 20, 20, 22, 22, 19, 19, 18, 14, 9] as const;

function metricsFor(platform: Platform, r1: number, r2: number, r3: number) {
  if (platform === 'youtube') {
    const views = 1_800 + Math.floor(r1 * 46_000);
    return { views, likes: Math.floor(views * (0.02 + r2 * 0.05)), comments: Math.floor(views * (0.001 + r3 * 0.004)) };
  }
  if (platform === 'facebook') {
    return { views: null, likes: 40 + Math.floor(r1 * 900), comments: 2 + Math.floor(r2 * 70) };
  }
  return { views: null, likes: null, comments: null };
}

const SLOT_ORDER: Platform[] = ['youtube', 'facebook', 'tiktok', 'instagram', 'snapchat'];

export const posts: Post[] = (() => {
  const out: Post[] = [];
  let n = 0;

  const add = (p: Omit<Post, 'id'>) => {
    n += 1;
    out.push({ id: `post-${String(n).padStart(3, '0')}`, ...p });
  };

  for (const clip of clips) {
    const created = new Date(clip.createdAt).getTime();

    if (clip.status === 'published') {
      // two to four platforms, always drawn in the fixed slot order
      const count = 2 + Math.floor(rnd() * 3);
      for (const platform of SLOT_ORDER.slice(0, count)) {
        const hour = pick(EVENING, rnd());
        const at = created + (1 + Math.floor(rnd() * 3)) * DAY;
        const d = new Date(at);
        d.setUTCHours(hour - 3, Math.floor(rnd() * 60), 0, 0); // Cairo is UTC+3 in summer
        const m = metricsFor(platform, rnd(), rnd(), rnd());
        add({
          clipId: clip.id,
          platform,
          title: rnd() > 0.62 ? `${clip.caption} — Full episode in description` : null,
          hashtags: clip.hashtags,
          scheduledAt: null,
          publishedAt: d.toISOString(),
          status: 'published',
          externalPostId: `${platform.slice(0, 2)}_${Math.floor(rnd() * 9_000_000 + 1_000_000)}`,
          error: null,
          ...m,
        });
      }
    }

    if (clip.status === 'scheduled') {
      (['youtube', 'tiktok', 'facebook'] as Platform[]).forEach((platform, i) => {
        add({
          clipId: clip.id,
          platform,
          title: null,
          hashtags: clip.hashtags,
          scheduledAt: iso(ahead(1 + i * 2, 8 + i)),
          publishedAt: null,
          // the single row a publish run has already claimed
          status: clip.publishingSince && i === 0 ? 'publishing' : 'scheduled',
          externalPostId: null,
          error: null,
          views: null,
          likes: null,
          comments: null,
        });
      });
    }
  }

  /* A failure the platform explained in its own words. Generic copy here
     ("something went wrong") is the least useful thing a pipeline can say, so
     the message is carried through verbatim. */
  const failedClip = clips.find((c) => c.status === 'approved');
  add({
    clipId: failedClip?.id ?? clips[0]?.id ?? 'clip-001',
    platform: 'instagram',
    title: null,
    hashtags: [],
    scheduledAt: iso(ago(0, 5)),
    publishedAt: null,
    status: 'failed',
    externalPostId: null,
    error: 'Media container failed: the video file could not be fetched from the provided URL (code 2207026).',
    views: null,
    likes: null,
    comments: null,
  });

  /* Scheduled work across the next three weeks so the calendar renders a month
     with real density, rather than four items stacked on a single day. */
  clips
    .filter((c) => c.status === 'approved')
    .forEach((clip, i) => {
      const platforms: Platform[] = i % 2 === 0 ? ['youtube', 'facebook'] : ['tiktok', 'instagram'];
      platforms.forEach((platform, j) => {
        add({
          clipId: clip.id,
          platform,
          title: null,
          hashtags: clip.hashtags,
          scheduledAt: iso(ahead(1 + i * 2 + j, 17 + j, 30)),
          publishedAt: null,
          status: 'scheduled',
          externalPostId: null,
          error: null,
          views: null,
          likes: null,
          comments: null,
        });
      });
    });

  /* One scheduled post whose moment has already passed. The calendar has to say
     so out loud — a missed slot that still renders as "pending" is the calendar
     lying about the state of the queue. */
  add({
    clipId: clips.find((c) => c.status === 'approved')?.id ?? 'clip-001',
    platform: 'facebook',
    title: null,
    hashtags: [],
    scheduledAt: iso(ago(0, 3, 20)),
    publishedAt: null,
    status: 'scheduled',
    externalPostId: null,
    error: null,
    views: null,
    likes: null,
    comments: null,
  });

  return out;
})();

/* ── connections ─────────────────────────────────────────────────────────── */

export const connections: StudioData['connections'] = [
  {
    platform: 'youtube',
    status: 'connected',
    accountName: '@uwumat9',
    connectedAt: iso(ago(48)),
    expiresAt: iso(ahead(0, 4, 12)),
    renewal: 'fixed',
    appConfigured: true,
    blockedBy: null,
  },
  {
    platform: 'tiktok',
    status: 'expired',
    accountName: '@uwumat9',
    connectedAt: iso(ago(61)),
    expiresAt: iso(ago(0, 6)),
    renewal: 'rotating',
    appConfigured: true,
    blockedBy: {
      reasonKey: 'blk.expired',
      reasonParams: { name: 'platform.tiktok' },
      fixHref: '/connections',
      fixLabelKey: 'action.reconnect',
    },
  },
  {
    platform: 'facebook',
    status: 'connected',
    accountName: 'UwUMat9 Page',
    // Meta has no refresh: this date is a wall, not a renewal point
    connectedAt: iso(ago(17)),
    expiresAt: iso(ahead(43)),
    renewal: 'manual-only',
    appConfigured: true,
    blockedBy: null,
  },
  {
    platform: 'instagram',
    status: 'disconnected',
    accountName: null,
    connectedAt: null,
    expiresAt: null,
    renewal: 'manual-only',
    appConfigured: true,
    blockedBy: {
      reasonKey: 'blk.notConnected',
      reasonParams: { name: 'platform.instagram' },
      fixHref: '/connections',
      fixLabelKey: 'action.connect',
    },
  },
  {
    platform: 'snapchat',
    status: 'disconnected',
    accountName: null,
    connectedAt: null,
    expiresAt: null,
    renewal: 'fixed',
    appConfigured: false,
    blockedBy: {
      reasonKey: 'blk.noAppCredentials',
      reasonParams: { name: 'platform.snapchat' },
      fixHref: '/connections',
      fixLabelKey: 'action.enterCredentials',
    },
  },
];

export const n8n: StudioData['n8n'] = {
  url: 'n8n.srv1818288.hstgr.cloud',
  connected: true,
  workflowInstalled: true,
  lastPulse: iso(NOW.getTime() - 4_000),
  failedRuns: 2,
};

/* ── runs ────────────────────────────────────────────────────────────────── */

export const runs: StudioData['runs'] = [
  {
    id: 'run-01',
    kind: 'produce',
    subject: 'Workshop: From Idea to Published in Two Hours',
    startedAt: iso(ago(0, 0, 8)),
    status: 'running',
    message: null,
  },
  { id: 'run-02', kind: 'publish', subject: 'Publish to TikTok', startedAt: iso(ago(0, 0, 40)), status: 'running', message: null },
  { id: 'run-03', kind: 'finder', subject: 'Latest video from channel', startedAt: iso(ago(0, 1, 12)), status: 'done', message: null },
  {
    id: 'run-04',
    kind: 'publish',
    subject: 'Publish to Instagram',
    startedAt: iso(ago(0, 5)),
    status: 'failed',
    message: 'Media container failed: the video file could not be fetched (2207026).',
  },
  {
    id: 'run-05',
    kind: 'produce',
    subject: 'Live Stream: July Q&A',
    startedAt: iso(ago(1, 2)),
    status: 'failed',
    message: 'yt-dlp: Sign in to confirm you’re not a bot.',
  },
];

/* ── ideas ───────────────────────────────────────────────────────────────── */

export const ideas: StudioData['ideas'] = [
  {
    id: 'idea-habits',
    title: '"2-Minute Habit" Series',
    hook: 'One habit, explained in 90 seconds, tested for a week.',
    summary:
      'A short-form series where every episode covers one immediately actionable habit. Fixed structure: the problem, the habit, the experiment, the result — keeping viewers coming back for the next episode.',
    benefit: 'Highest save rate in short-form content — people save what they can apply.',
    bestWindow: 'Sun & Tue 21:00',
    costMinUsd: 0,
    costMaxUsd: 40,
    platforms: [
      { platform: 'youtube', format: 'Shorts', lengthSec: 90, share: 40, bestHour: 21 },
      { platform: 'tiktok', format: 'Vertical', lengthSec: 75, share: 35, bestHour: 20 },
      { platform: 'instagram', format: 'Reels', lengthSec: 75, share: 25, bestHour: 22 },
    ],
  },
  {
    id: 'idea-mistakes',
    title: 'Beginner Mistakes',
    hook: 'One mistake per episode — and the fix.',
    summary:
      'Corrective content built from real audience questions. Every episode opens with the mistake, explains why it happens, and closes with the alternative.',
    benefit: 'Drives high comment volume because viewers recognize their own habits.',
    bestWindow: 'Thu 20:00',
    costMinUsd: 0,
    costMaxUsd: 15,
    platforms: [
      { platform: 'tiktok', format: 'Vertical', lengthSec: 60, share: 50, bestHour: 20 },
      { platform: 'facebook', format: 'Reels', lengthSec: 90, share: 50, bestHour: 19 },
    ],
  },
  {
    id: 'idea-toolkit',
    title: 'The Work Toolkit',
    hook: 'The tool, its price, and the free alternative.',
    summary:
      'Each episode covers one tool with its real cost and free alternative. Turns into evergreen reference content people return to months later.',
    benefit: 'Longest shelf life — continues drawing views months after publishing.',
    bestWindow: 'Sat 14:00',
    costMinUsd: 10,
    costMaxUsd: 90,
    platforms: [
      { platform: 'youtube', format: 'Shorts', lengthSec: 110, share: 60, bestHour: 14 },
      { platform: 'instagram', format: 'Reels', lengthSec: 60, share: 40, bestHour: 21 },
    ],
  },
  {
    id: 'idea-behind',
    title: 'Behind the Scenes',
    hook: 'How the episode itself is made.',
    summary: 'Transparent look at the workflow — from idea to published post. Builds trust and closes the distance with your audience.',
    benefit: 'Increases the share of casual viewers who convert into loyal followers.',
    bestWindow: 'Fri 22:00',
    costMinUsd: 0,
    costMaxUsd: 0,
    platforms: [{ platform: 'snapchat', format: 'Spotlight', lengthSec: 55, share: 100, bestHour: 22 }],
  },
  {
    id: 'idea-qa',
    title: 'Quick Q&A',
    hook: 'One question from the comments, answered in a minute.',
    summary: 'Lowest production cost and highest engagement: pick a question from the comments and reply in a standalone clip.',
    benefit: 'Zero production cost and feeds the algorithm with comment activity.',
    bestWindow: 'Daily 19:00',
    costMinUsd: 0,
    costMaxUsd: 0,
    platforms: [
      { platform: 'tiktok', format: 'Vertical', lengthSec: 45, share: 45, bestHour: 19 },
      { platform: 'youtube', format: 'Shorts', lengthSec: 55, share: 30, bestHour: 21 },
      { platform: 'facebook', format: 'Reels', lengthSec: 60, share: 25, bestHour: 19 },
    ],
  },
];

/* ── tools ───────────────────────────────────────────────────────────────── */

type ToolSeed = [string, string, string, string, string, number, number, string, string | null, string[], boolean];

const TOOL_SEED: ToolSeed[] = [
  ['gemini', 'Google Gemini', 'AI', 'Selecting moments and writing captions', 'Every production run', 0, 12, 'monthly', 'Free tier covers up to ~30 videos/month', ['OpenAI GPT', 'Claude', 'Local Llama'], true],
  ['r2', 'Cloudflare R2', 'Storage', 'Storing finished clips', 'Always', 0, 15, 'monthly', 'Zero egress fees — the primary advantage', ['Backblaze B2', 'AWS S3', 'Wasabi'], true],
  ['supabase', 'Supabase', 'Database', 'Postgres + Auth + RLS', 'Always', 0, 25, 'monthly', null, ['Neon', 'PlanetScale', 'Managed Postgres'], true],
  ['n8n', 'n8n', 'Automation', 'All workflow runs and webhooks', 'Always', 0, 20, 'monthly', 'Self-hosted on the same server', ['Make', 'Zapier', 'Temporal'], true],
  ['hostinger', 'Hostinger VPS', 'Hosting', 'The server running everything', 'Always', 8, 24, 'monthly', '2 vCPU — why the encode lock exists', ['Hetzner', 'DigitalOcean', 'Contabo'], true],
  ['ffmpeg', 'ffmpeg', 'Video', 'Cutting, encoding, and audio normalization', 'Every clip', 0, 0, 'free', 'Open source', [], true],
  ['ytdlp', 'yt-dlp', 'Video', 'Downloading source video', 'Every run', 0, 0, 'free', 'Requires periodic updates', [], true],
  ['traefik', 'Traefik', 'Infrastructure', 'TLS certificates and routing', 'Always', 0, 0, 'free', 'Binds ports 80/443 on the server', ['Caddy', 'nginx'], true],
  ['docker', 'Docker', 'Infrastructure', 'Containers and deployment', 'Always', 0, 0, 'free', null, [], true],
  ['cfpages', 'Cloudflare Pages', 'Hosting', 'Marketing website', 'Always', 0, 20, 'monthly', null, ['Vercel', 'Netlify'], true],
  ['bgutil', 'bgutil PO-token', 'Video', 'Bypassing YouTube bot checks', 'On download', 0, 0, 'free', 'One of three fallback layers', [], true],
  ['chromium', 'Persistent Chromium', 'Video', 'Signed-in session cookies', 'On download', 0, 0, 'free', 'Uses memory even when idle', [], true],
  ['whisper', 'Whisper', 'Audio', 'Transcription and captioning', 'Optional', 0, 30, 'monthly', 'Can run locally', ['Deepgram', 'AssemblyAI'], false],
  ['elevenlabs', 'ElevenLabs', 'Audio', 'Generated voiceover', 'Optional', 5, 99, 'monthly', null, ['PlayHT', 'Azure TTS'], false],
  ['canva', 'Canva', 'Design', 'Thumbnails and templates', 'Weekly', 0, 15, 'monthly', null, ['Figma', 'Photopea', 'GIMP'], false],
  ['figma', 'Figma', 'Design', 'Interface design', 'As needed', 0, 15, 'per editor/month', null, ['Penpot', 'Sketch'], false],
  ['capcut', 'CapCut', 'Video', 'Manual editing when needed', 'Rarely', 0, 8, 'monthly', null, ['DaVinci Resolve', 'Shotcut'], false],
  ['descript', 'Descript', 'Video', 'Text-based video editing', 'Optional', 12, 24, 'monthly', null, ['Riverside', 'Kapwing'], false],
  ['opus', 'Opus Clip', 'Video', 'Turnkey auto-clipping', 'Alternative to this entire product', 19, 95, 'monthly', 'Direct commercial competitor', ['Vizard', 'Klap'], false],
  ['buffer', 'Buffer', 'Publishing', 'Multi-platform scheduling', 'Partial alternative', 6, 120, 'monthly', null, ['Later', 'Hootsuite'], false],
  ['metricool', 'Metricool', 'Analytics', 'Unified cross-platform analytics', 'Optional', 0, 45, 'monthly', 'Solves the 3-platform analytics gap', ['Sprout Social', 'Iconosquare'], false],
  ['sentry', 'Sentry', 'Monitoring', 'Error tracking', 'Recommended', 0, 26, 'monthly', 'No error tracking wired currently', ['Highlight', 'Rollbar'], false],
  ['uptime', 'UptimeRobot', 'Monitoring', 'Uptime monitoring', 'Recommended', 0, 7, 'monthly', null, ['BetterStack', 'Pingdom'], false],
  ['redis', 'Redis / Upstash', 'Infrastructure', 'Cross-instance rate limiting', 'When scaling', 0, 10, 'monthly', 'Rate limit is currently in-memory', ['Valkey', 'Memcached'], false],
  ['backup', 'Encrypted Backups', 'Security', 'Vault secrets and database backups', 'Urgent', 0, 6, 'monthly', 'No automated backup currently', ['restic + R2', 'Borg'], false],
  ['1password', '1Password', 'Security', 'Secrets management', 'Recommended', 3, 8, 'monthly', null, ['Bitwarden', 'Doppler'], false],
  ['cloudflare', 'Cloudflare DNS', 'Infrastructure', 'DNS and protection', 'Always', 0, 20, 'monthly', 'Proxy must be OFF for Traefik TLS', ['Route 53', 'DNSimple'], true],
  ['godaddy', 'GoDaddy', 'Infrastructure', 'Domain registration', 'Yearly', 12, 20, 'yearly', 'Primary domain is registered here', ['Namecheap', 'Porkbun'], true],
  ['posthog', 'PostHog', 'Analytics', 'Product analytics', 'Recommended', 0, 30, 'monthly', null, ['Plausible', 'Umami'], false],
  ['github', 'GitHub', 'Development', 'Repository and CI', 'Always', 0, 4, 'per user/month', null, ['GitLab', 'Gitea'], true],
  ['claude', 'Claude Code', 'Development', 'Writing and reviewing code', 'Daily', 20, 100, 'monthly', null, ['Cursor', 'Copilot'], false],
  ['vscode', 'VS Code', 'Development', 'Code editor', 'Daily', 0, 0, 'free', null, ['Neovim', 'Zed'], true],
  ['mailer', 'Resend', 'Communications', 'Transactional product emails', 'When scaling', 0, 20, 'monthly', 'No email transport wired currently', ['Postmark', 'SES'], false],
];

export const tools: StudioData['tools'] = TOOL_SEED.map(
  ([id, name, category, purpose, whenNeeded, priceMinUsd, priceMaxUsd, unit, note, alternatives, inUse]) => ({
    id,
    name,
    category,
    purpose,
    whenNeeded,
    priceMinUsd,
    priceMaxUsd,
    unit,
    note,
    url: null,
    alternatives,
    inUse,
  }),
);

export const scenarios: StudioData['scenarios'] = [
  {
    id: 'sc-zero',
    name: 'Lean Baseline',
    blurb: 'Everything on free tiers + a single VPS. This is what runs today.',
    monthlyUsd: 14,
    toolIds: ['hostinger', 'ffmpeg', 'ytdlp', 'n8n', 'supabase', 'r2', 'gemini', 'github', 'vscode'],
  },
  {
    id: 'sc-safe',
    name: 'Production Safe',
    blurb: 'Same core + monitoring, backups, and secrets management. Only $25 more.',
    monthlyUsd: 39,
    toolIds: ['hostinger', 'supabase', 'r2', 'gemini', 'sentry', 'uptime', 'backup', '1password'],
  },
  {
    id: 'sc-growth',
    name: 'Growth Stack',
    blurb: 'Higher volume + unified analytics closing the 3-platform gap + Redis for scale.',
    monthlyUsd: 118,
    toolIds: ['hostinger', 'supabase', 'r2', 'gemini', 'metricool', 'redis', 'whisper', 'sentry', 'posthog'],
  },
  {
    id: 'sc-buy',
    name: 'Buy vs. Build',
    blurb: 'Honest comparison: off-the-shelf SaaS tools instead of this pipeline — pricier and less control.',
    monthlyUsd: 214,
    toolIds: ['opus', 'buffer', 'metricool', 'canva', 'descript'],
  },
];

/* ── the rest ────────────────────────────────────────────────────────────── */

export const profile: StudioData['profile'] = {
  domain: 'Self-Improvement & Productivity',
  description:
    'Practical content on habits, productivity, and freelancing. Calm, direct style without hype or grand promises, grounded in personal experience rather than theory.',
  mainGoal: 'Reach 100K subscribers on YouTube within a year, with steady sponsorship revenue.',
  audience: 'Young professionals and students aged 20–35 across MENA.',
  monthlyBudgetUsd: 60,
  device: 'iPhone 15 + lapel mic + natural lighting',
  plan: 'Growth Plan',
  languages: ['Arabic', 'English'],
  tone: 'Calm · Direct · No hype · Respectful',
  cadencePerWeek: 6,
  notes:
    'Strictly prohibited: hate speech, racism, profanity, insults, or belittling anyone. Keep critique constructive without naming or attacking individuals.',
};

export const settings: StudioData['settings'] = {
  automationLevel: 'review',
  dailyPostLimit: 12,
  defaultPlatforms: ['youtube', 'tiktok', 'facebook'],
  timezone: 'Africa/Cairo',
  aiPrimary: 'gemini',
  aiFallback: 'gemini',
  requirePublishConfirmation: true,
  // The mock shows the protected posture, which is also the product default.
  allowPublishWithoutReview: false,
  // The landing page's mock shows the paid tier — it is a shop window, and the
  // plate is one of the things it is showing off.
  tier: 'creator',
};

export const members: StudioData['members'] = [
  {
    id: 'mem-owner',
    name: 'Mohamed Salah',
    email: 'owner@uwumat9.com',
    handle: 'mohamed',
    avatarUrl: null,
    role: 'owner',
    joinedAt: iso(ago(210)),
  },
  {
    id: 'mem-admin',
    name: 'Sara Abdelrahman',
    email: 'sara@uwumat9.com',
    handle: 'sara',
    avatarUrl: null,
    role: 'admin',
    joinedAt: iso(ago(38)),
  },
  // A third row so the shop window shows a role that is NOT authority — a mock
  // where everybody can do everything teaches the wrong thing about the product.
  {
    id: 'mem-viewer',
    name: 'Karim Fouad',
    email: 'karim@uwumat9.com',
    handle: null,
    avatarUrl: null,
    role: 'viewer',
    joinedAt: iso(ago(9)),
  },
];

/**
 * Targets and windows only — `achieved` is counted from published clips, never
 * stored. Set so exactly one period is behind pace: a dashboard where every
 * gauge is green teaches the reader to stop looking at the gauges.
 */
export const goals: StudioData['goals'] = [
  { id: 'g-month', period: 'month', labelKey: 'ov.goal.period.month', target: 22, startsAt: iso(Date.UTC(2026, 6, 1)), endsAt: iso(Date.UTC(2026, 7, 1)) },
  { id: 'g-quarter', period: 'quarter', labelKey: 'ov.goal.period.quarter', target: 40, startsAt: iso(Date.UTC(2026, 6, 1)), endsAt: iso(Date.UTC(2026, 9, 1)) },
  { id: 'g-half', period: 'half', labelKey: 'ov.goal.period.half', target: 75, startsAt: iso(Date.UTC(2026, 6, 1)), endsAt: iso(Date.UTC(2027, 0, 1)) },
  { id: 'g-year', period: 'year', labelKey: 'ov.goal.period.year', target: 110, startsAt: iso(Date.UTC(2026, 0, 1)), endsAt: iso(Date.UTC(2027, 0, 1)) },
];

export const plans: StudioData['plans'] = [
  {
    id: 'plan-security',
    title: 'Close security gaps before any new feature work',
    basedOn: 'Public signup grants full ownership · leaked secrets need rotation',
    horizon: 'This week',
    budgetUsd: 6,
    steps: [
      { label: 'Change default role in handle_new_user to member', done: false },
      { label: 'Lock public signup temporarily', done: true },
      { label: 'Rotate encryption key alongside disconnect fix', done: false },
      { label: 'Rotate service-role key', done: false },
      { label: 'Set up encrypted backup for vault secrets', done: false },
    ],
  },
  {
    id: 'plan-calendar',
    title: 'Wire calendar UI to existing scheduling backend',
    basedOn: 'Scheduling works in the backend while the UI was empty',
    horizon: '2 weeks',
    budgetUsd: 0,
    steps: [
      { label: 'Monthly view from scheduled post rows', done: true },
      { label: 'Drag-and-drop rescheduling', done: true },
      { label: 'Filter by platform', done: true },
      { label: 'Highlight overdue scheduled posts', done: true },
      { label: 'Connect best-time suggestions', done: false },
    ],
  },
  {
    id: 'plan-analytics',
    title: 'Close the 3-platform analytics gap',
    basedOn: 'Instagram, TikTok, and Snapchat have no analytics data wired',
    horizon: 'Next month',
    budgetUsd: 45,
    steps: [
      { label: 'Evaluate Metricool as a unified layer', done: false },
      { label: 'Connect Instagram analytics via Graph API', done: false },
      { label: 'Show "Unavailable" instead of zero in the UI', done: true },
      { label: 'Refresh OAuth tokens inside the analytics path too', done: false },
    ],
  },
];

export const usage: StudioData['usage'] = [
  { id: 'u-gemini', label: 'Gemini API calls', vendor: 'Google', used: 412, included: 1_500, unit: 'call', unitCostUsd: 0.0021 },
  { id: 'u-r2-store', label: 'R2 storage', vendor: 'Cloudflare', used: 38.4, included: 10, unit: 'GB', unitCostUsd: 0.015 },
  { id: 'u-r2-ops', label: 'R2 write operations', vendor: 'Cloudflare', used: 9_240, included: 1_000_000, unit: 'op', unitCostUsd: 0.0000045 },
  { id: 'u-egress', label: 'Signed URL egress', vendor: 'Cloudflare', used: 126, included: 99_999, unit: 'GB', unitCostUsd: 0 },
  { id: 'u-vps', label: 'VPS instance', vendor: 'Hostinger', used: 1, included: 1, unit: 'instance', unitCostUsd: 13.99 },
  { id: 'u-supabase', label: 'Database storage', vendor: 'Supabase', used: 0.42, included: 0.5, unit: 'GB', unitCostUsd: 0 },
];

/* ── parsed once, at the seam ────────────────────────────────────────────── */

export const SEED: StudioData = studioDataSchema.parse({
  sources,
  clips,
  posts,
  connections,
  n8n,
  runs,
  ideas,
  tools,
  scenarios,
  profile,
  settings,
  members,
  goals,
  plans,
  usage,
});

export { NOW };
