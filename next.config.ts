import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['@node-rs/argon2'],
  experimental: { webpackBuildWorker: false }
};

export default nextConfig;
