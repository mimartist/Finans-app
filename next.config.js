/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-XSS-Protection', value: '1; mode=block' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=self, microphone=(), geolocation=()' },
]

const nextConfig = {
  reactStrictMode: true,
  // Her derlemede sabit bir değere inlining yapılsın: canlıda 'false' olduğu için
  // lib/supabase.ts'teki sahte veritabanı dalı ve test verisi pakete hiç girmez.
  env: { NEXT_PUBLIC_MOCK_DB: process.env.NEXT_PUBLIC_MOCK_DB === 'true' ? 'true' : 'false' },
  async headers() {
    return [
      { source: '/(.*)', headers: [...securityHeaders, { key: 'Cache-Control', value: 'no-cache, must-revalidate' }] },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }] },
      { source: '/_next/static/(.*)', headers: [{ key: 'Cache-Control', value: 'no-cache, must-revalidate' }] },
    ]
  },
}

module.exports = nextConfig
