import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { executeRogueCapOverrideProof } from '@/ens/eac-proof';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const TestEacRevertBodySchema = z.object({
  attemptedMaxNotionalUsd: z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .refine((v) => /^\d+(\.\d+)?$/.test(v), 'attemptedMaxNotionalUsd must be a positive numeric string')
    .optional(),
  parentDomain: z.string().min(3).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = (await request.json().catch(() => ({}))) as unknown;
    const parsed = TestEacRevertBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: 'Invalid request payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const proof = await executeRogueCapOverrideProof({
      attemptedMaxNotionalUsd: parsed.data.attemptedMaxNotionalUsd,
      parentDomain: parsed.data.parentDomain,
    });

    return NextResponse.json({
      ok: true,
      proof,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : 'Failed to execute Sepolia ENSv2 EAC rogue-override revert proof',
      },
      { status: 500 }
    );
  }
}
