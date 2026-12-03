import { disabledWorkerSource, getWorkerSource } from '@/lib/sw/sw-source';

// Read the kill switch at request time. The build ID is embedded at build time.
export const dynamic = 'force-dynamic';

export function GET() {
  const source = process.env.SIABDI_SW_DISABLED === 'true'
    ? disabledWorkerSource
    : getWorkerSource(process.env.SIABDI_BUILD_ID ?? 'development');

  return new Response(source, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Service-Worker-Allowed': '/',
    },
  });
}
