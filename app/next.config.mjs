import htmlBots from 'next/dist/shared/lib/router/utils/html-bots.js'

// Readers that take a page's HTML as it arrives and run no script. Next 15
// streams a dynamic page's <title> and <meta> into the BODY for everyone else
// and gives these a complete <head>. Its own list knows the link previews
// (WhatsApp, LinkedIn, X, Slack, Telegram…) but not the AI crawlers a model's
// answer to "what is UwUMat9?" comes from (docs/ISREADY_SPEC.md S6). This
// extends Next's list rather than copying it, so an upgrade that adds a bot
// keeps it — and a Next that moves the file fails the build here, loudly.
const AI_READERS = [
  'GPTBot',
  'ChatGPT-User',
  'OAI-SearchBot',
  'ClaudeBot',
  'Claude-User',
  'Claude-SearchBot',
  'PerplexityBot',
  'Perplexity-User',
  'Amazonbot',
  'meta-externalagent',
  'MistralAI-User',
  'DuckAssistBot',
  'cohere-ai',
  'CCBot',
]
const htmlLimitedBots = new RegExp(`${htmlBots.HTML_LIMITED_BOT_UA_RE.source}|${AI_READERS.join('|')}`, 'i')

// Security headers applied to every response (professional hardening, §8/§9).
//
// The Content Security Policy is not here: it carries a nonce, so it is written
// per request by `src/middleware.ts` (`src/lib/net/csp.ts`, ISSUES `SEC-7`).
// The middleware skips static files, which are this repository's own and
// execute nothing.
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  htmlLimitedBots,
  experimental: {
    serverActions: {
      bodySizeLimit: '2mb',
    },
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        source: '/uwu/loops/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
          {
            key: 'Accept-Ranges',
            value: 'bytes',
          },
        ],
      },
      {
        source: '/uwu/uwu-status.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=86400, stale-while-revalidate=604800',
          },
        ],
      },
    ]
  },
}

export default nextConfig
