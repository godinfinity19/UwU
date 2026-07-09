/** @type {import('next').NextConfig} */
const nextConfig = {
  // Lean, self-contained server bundle for the Docker image.
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    // Server Actions are stable in Next 14 but we keep the body-size limit explicit.
    serverActions: {
      bodySizeLimit: '2mb',
    },
  },
}

export default nextConfig
