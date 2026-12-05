import { isLocalhostUrl, resolveAppBaseUrl } from '@/core/app-url';
import {
  buildUnderwriteDiscoveryPayload,
  handleUnderwriteRequest,
} from '@/x402/underwrite-handler';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  let baseUrl = resolveAppBaseUrl();
  try {
    const origin = new URL(request.url).origin;
    if (origin && !isLocalhostUrl(origin)) {
      baseUrl = origin;
    }
  } catch {
    // Keep resolveAppBaseUrl() fallback
  }
  return Response.json(buildUnderwriteDiscoveryPayload(baseUrl));
}

export async function POST(request: Request) {
  return handleUnderwriteRequest(request);
}
