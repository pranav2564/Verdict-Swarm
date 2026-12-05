import { handleCorroborateRequest } from '@/x402/corroborate-handler';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request) {
  return handleCorroborateRequest(request);
}
