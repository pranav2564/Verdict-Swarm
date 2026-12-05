import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resolveEnsGovernancePolicy } from '@/ens/resolver';
import { approveHitlEscalation } from '@/hedera/hitl';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ApproveHitlSchema = z.object({
  scheduleId: z.string().regex(/^0\.0\.\d+$/, 'scheduleId must be a valid Hedera ID (0.0.xxxxxx)'),
  executeSwapAfterSign: z.boolean().optional().default(true),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = ApproveHitlSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Invalid HITL approve payload',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const ensPolicy = await resolveEnsGovernancePolicy();

    const result = await approveHitlEscalation({
      scheduleId: parsed.data.scheduleId,
      executeSwapAfterSign: parsed.data.executeSwapAfterSign,
      hcsTopicId: ensPolicy.hcsTopicId,
      maxAutonomousNotionalUsd: ensPolicy.maxNotionalUsd,
      minRewardToRisk: ensPolicy.minRewardToRisk,
    });

    return NextResponse.json(
      {
        ok: result.approved,
        result,
        ensPolicy,
      },
      { status: result.approved ? 200 : 422 }
    );
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'HITL approval failed',
      },
      { status: 500 }
    );
  }
}
