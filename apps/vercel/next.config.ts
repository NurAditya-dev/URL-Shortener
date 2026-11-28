import type { NextConfig } from 'next';
import path from 'node:path';

const csp = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'",
  "font-src 'self'", "connect-src 'self'", "frame-ancestors 'none'", "object-src 'none'",
  "form-action 'self'", "base-uri 'none'"
].join('; ');

const config: NextConfig = {
  poweredByHeader: false,
  turbopack: { root: path.resolve(__dirname) },
  async rewrites() { return [{ source: '/', destination: '/index.html' }]; },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'Content-Security-Policy', value: csp },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'Strict-Transport-Security', value: 'max-age=31536000' }
    ] }];
  }
};
export default config;
