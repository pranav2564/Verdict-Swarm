import { resolveAppBaseUrl } from '@/core/app-url';
import {
  buildUnderwriteDiscoveryPayload,
  handleUnderwriteRequest,
} from '@/x402/underwrite-handler';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  return Response.json(buildUnderwriteDiscoveryPayload(resolveAppBaseUrl()));
}

export async function POST(request: Request) {
  return handleUnderwriteRequest(request);
}
