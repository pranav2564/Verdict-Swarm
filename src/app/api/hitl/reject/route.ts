import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resolveEnsGovernancePolicy } from '@/ens/resolver';
import { rejectHitlEscalation } from '@/hedera/hitl';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const RejectHitlSchema = z.object({
  scheduleId: z.string().regex(/^0\.0\.\d+$/, 'scheduleId must be a valid Hedera ID (0.0.xxxxxx)'),
  reason: z.string().max(240).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = RejectHitlSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Invalid HITL reject payload',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const ensPolicy = await resolveEnsGovernancePolicy();

    const result = await rejectHitlEscalation({
      scheduleId: parsed.data.scheduleId,
      reason: parsed.data.reason,
      hcsTopicId: ensPolicy.hcsTopicId,
      maxAutonomousNotionalUsd: ensPolicy.maxNotionalUsd,
      minRewardToRisk: ensPolicy.minRewardToRisk,
    });

    return NextResponse.json(
      {
        ok: result.rejected,
        result,
        ensPolicy,
      },
      { status: result.rejected ? 200 : 422 }
    );
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'HITL rejection failed',
      },
      { status: 500 }
    );
  }
}
