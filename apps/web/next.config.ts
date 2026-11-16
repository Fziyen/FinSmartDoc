import type { NextConfig } from 'next';

const apiUrl = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
const maxUploadBytes = Number(process.env.MAX_UPLOAD_BYTES ?? 25 * 1024 * 1024);

const nextConfig: NextConfig = {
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
