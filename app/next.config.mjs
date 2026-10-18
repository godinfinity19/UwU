/** @type {import('next').NextConfig} */

// Security headers applied to every response (professional hardening, §8/§9).
const ContentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  // Clip thumbnails load from the active storage backend (Cloudflare R2 / Supabase);
  // platform-insight thumbnails come from YouTube/Meta CDNs.
  "img-src 'self' data: blob: https://*.supabase.co https://*.r2.cloudflarestorage.com https://*.ytimg.com https://*.fbcdn.net https://*.cdninstagram.com",
  // 9:16 clip previews are streamed from the private bucket via signed URLs (R2/Supabase).
  "media-src 'self' blob: https://*.supabase.co https://*.r2.cloudflarestorage.com",
  "font-src 'self' https://fonts.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  // Next injects inline bootstrap scripts; 'unsafe-eval' is needed in dev/HMR.
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  // Browser only talks to same-origin; Supabase kept for signed-URL media + APIs.
  "connect-src 'self' https://*.supabase.co",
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
