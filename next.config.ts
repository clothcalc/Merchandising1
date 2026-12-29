import type { NextConfig } from 'next';
import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Generated SQLite/D1 Prisma client lives in node_modules as its own package
  // so Next.js leaves it external; OpenNext then resolves its workerd/wasm
  // build when bundling the Worker.
  serverExternalPackages: ['gmms-prisma-sqlite'],
  experimental: { webpackBuildWorker: false }
};

export default nextConfig;

// Makes Cloudflare bindings available while running `next dev`. Skipped for
// production builds so `next build` does not start the local Workers runtime.
if (process.env.NODE_ENV === 'development' && process.env.SKIP_CF_DEV_BINDINGS !== '1') {
  initOpenNextCloudflareForDev();
}
