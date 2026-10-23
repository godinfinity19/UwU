/** @type {import('next').NextConfig} */

// Security headers applied to every response (professional hardening, §8/§9).
//
// The CSP names only what the broker loads (ISSUES `SEC-35`, 2026-10-23). The
// clip era's origins — YouTube/Meta thumbnail CDNs, R2 and Supabase signed
// media, Google Fonts — are gone with the code that needed them: fonts are
// self-hosted by next/font, and nothing streams media but the mascot's loops.
//
// `img-src https:` is deliberate: an avatar is a URL a member types (account
// settings), and a list of hosts would silently break every other one. The cost
// is that the image host sees the viewer's address; when avatars are uploaded
// to our own storage this narrows to 'self'.
//
// 'unsafe-eval' exists for development only (webpack HMR); production Next does
// not evaluate strings. 'unsafe-inline' stays for Next's inline bootstrap and
// the style attributes motion writes — a nonce-based policy is the next step.
const isDev = process.env.NODE_ENV !== 'production'

const ContentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "img-src 'self' data: blob: https:",
  "media-src 'self'",
  "font-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  // The browser talks to its own origin only: every Supabase call is server-side.
  "connect-src 'self'",
  ...(isDev ? [] : ['upgrade-insecure-requests']),
].join('; ')

const securityHeaders = [
  { key: 'Content-Security-Policy', value: ContentSecurityPolicy },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
]

const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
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
