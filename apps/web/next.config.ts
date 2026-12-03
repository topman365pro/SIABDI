import path from 'node:path';
import type { NextConfig } from 'next';

const buildId = process.env.GIT_SHA?.slice(0, 12) || Date.now().toString(36);
const workspaceRoot = path.resolve(import.meta.dirname, '../..');

const nextConfig: NextConfig = {
  generateBuildId: async () => buildId,
  env: { SIABDI_BUILD_ID: buildId },
  outputFileTracingRoot: workspaceRoot,
  transpilePackages: ['@siabdi/core', '@siabdi/db'],
  serverExternalPackages: ['better-sqlite3', 'exceljs', 'pg'],
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: '/models/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
