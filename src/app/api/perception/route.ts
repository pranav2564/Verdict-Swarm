import { NextRequest, NextResponse } from 'next/server';
import { ChaosModeSchema } from '@/core/schemas';
import { computeOracleDivergencePct } from '@/core/sizing-engine';
import { computeRealizedVolatility } from '@/core/volatility';
import { buildMarketSnapshot } from '@/perception/snapshot';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const rawMode = searchParams.get('chaosMode') ?? 'NONE';
    const parsedMode = ChaosModeSchema.safeParse(rawMode);
    const mode = parsedMode.success ? parsedMode.data : 'NONE';
    const headline = searchParams.get('headline') ?? undefined;

    const snapshot = await buildMarketSnapshot({
      enabled: mode !== 'NONE',
      mode,
      injectedHeadline: headline,
    });

    const oracleCheck = computeOracleDivergencePct(snapshot);
    const realizedVolatility = computeRealizedVolatility(snapshot.hbarPriceHistory);

    return NextResponse.json({
      ok: true,
      snapshot,
      telemetry: {
        oracleDivergencePct: oracleCheck.maxDivergencePct,
        oracleCheckPassed: oracleCheck.passed,
        comparedPrices: oracleCheck.comparedPrices,
        realizedVolatility,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'Failed to build live MarketSnapshot',
      },
      { status: 500 }
    );
  }
}
