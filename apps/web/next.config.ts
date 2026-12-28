import type { NextConfig } from 'next';
import { contentSecurityPolicy } from './lib/csp';

const always = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  // Pages get a stricter one, with a code for each response, from the middleware.
  'Content-Security-Policy': contentSecurityPolicy(process.env.NODE_ENV === 'production'),
};

const config: NextConfig = {
  headers: async () => [
    { source: '/(.*)', headers: Object.entries(always).map(([key, value]) => ({ key, value })) },
    // Each font's file never changes; a new one would get a new name.
    { source: '/fonts/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
  ],
};

export default config;
