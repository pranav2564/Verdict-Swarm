import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ChaosModeSchema } from '@/core/schemas';
import { runVerdictCycle } from '@/orchestrator/run-cycle';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const RunCycleRequestSchema = z.object({
  chaosMode: ChaosModeSchema.default('NONE'),
  injectedHeadline: z.string().max(300).optional(),
  oracleSpikePercent: z.number().min(0).max(100).optional(),
  drawdownBudgetUsd: z.number().positive().max(10_000).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => ({}));
    const parsed = RunCycleRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Invalid cycle request payload',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const result = await runVerdictCycle({
      chaosMode: parsed.data.chaosMode,
      injectedHeadline: parsed.data.injectedHeadline,
      oracleSpikePercent: parsed.data.oracleSpikePercent,
      drawdownBudgetUsd: parsed.data.drawdownBudgetUsd,
    });

    return NextResponse.json({
      ok: true,
      result,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'Verdict Swarm cycle execution failed',
      },
      { status: 500 }
    );
  }
}
