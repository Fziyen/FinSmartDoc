import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// Read at build time: Next bakes rewrites and headers into the build output, so the
// production image is built with API_INTERNAL_URL pointing at the API container.
const apiUrl = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
const maxUploadBytes = Number(process.env.MAX_UPLOAD_BYTES ?? 25 * 1024 * 1024);

const isDev = process.env.NODE_ENV === 'development';

// On Vercel (ADR 0012) the browser uploads files straight to the Blob store's API.
const blobUploads = process.env.VERCEL === '1' ? ' https://vercel.com/api/blob' : '';

// Next injects inline bootstrap scripts, so without nonces 'unsafe-inline' is needed for
// scripts; React's dev build also needs eval. Everything else is locked to this origin.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  // Local AI runs on the user's own computer and is called from the browser
  // (LM Studio, Ollama, other OpenAI-compatible servers). Loopback only.
  `connect-src 'self' http://localhost:* http://127.0.0.1:*${blobUploads}`,
  // The PDF preview is an iframe of /api/documents/:id/file on this same origin.
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // No upgrade-insecure-requests: it would rewrite http://localhost model calls to https.
  // HSTS keeps the site itself on HTTPS.
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  ...(isDev
    ? []
    : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Self-contained server bundle for the Docker image (node apps/web/server.js).
  output: 'standalone',
  // Trace files from the monorepo root so workspace packages are included.
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  // Workspace package shipped as TypeScript source.
  transpilePackages: ['@finsmartdoc/local-ai'],
  headers() {
    // Pages only: /api/* responses keep the API's own headers (its PDF route must be
    // frameable by this origin, which frame-ancestors 'none' here would forbid).
    return Promise.resolve([{ source: '/((?!api/).*)', headers: securityHeaders }]);
  },
  // Browser calls /api/* on the Next origin; Next proxies to Fastify (no CORS needed).
  rewrites() {
    return Promise.resolve([{ source: '/api/:path*', destination: `${apiUrl}/:path*` }]);
  },
  experimental: {
    // Next truncates proxied request bodies at 10 MB by default, which breaks uploads
    // between 10 MB and the API's limit. Allow the API limit plus multipart overhead;
    // the API stays the authority and answers 413 above its own limit.
    proxyClientMaxBodySize: maxUploadBytes + 1024 * 1024,
  },
};

export default nextConfig;
