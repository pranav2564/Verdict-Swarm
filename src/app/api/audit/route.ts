import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_STRATEGIST_SCORES, normalizeReputationWeights } from '@/core/reputation';
import { buildHashScanTopicUrl, getConfiguredHcsTopicId } from '@/hedera/client';
import { fetchHcsAuditStream } from '@/hedera/hcs-audit';
import { listHitlRecords } from '@/hedera/hitl-store';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const rawLimit = Number(searchParams.get('limit') ?? '25');
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 25;
    const topicId = searchParams.get('topicId')?.trim() || getConfiguredHcsTopicId();

    const hitlQueue = listHitlRecords();
    const reputationScores = { ...DEFAULT_STRATEGIST_SCORES };
    const normalizedWeights = normalizeReputationWeights(reputationScores);

    if (!topicId || !/^0\.0\.\d+$/.test(topicId)) {
      return NextResponse.json({
        ok: true,
        topicId: null,
        hashscanTopicUrl: null,
        auditStream: null,
        hitlQueue,
        reputation: {
          scores: reputationScores,
          weights: normalizedWeights,
          source: 'default-pre-block4',
        },
      });
    }

    const auditStream = await fetchHcsAuditStream(topicId, limit);

    return NextResponse.json({
      ok: true,
      topicId,
      hashscanTopicUrl: buildHashScanTopicUrl(topicId),
      auditStream,
      hitlQueue,
      reputation: {
        scores: reputationScores,
        weights: normalizedWeights,
        source: 'default-pre-block4',
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'Failed to fetch HCS audit trail',
      },
      { status: 500 }
    );
  }
}
