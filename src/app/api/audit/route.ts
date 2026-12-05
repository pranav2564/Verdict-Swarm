import { NextRequest, NextResponse } from 'next/server';
import { resolveEnsGovernancePolicy } from '@/ens/resolver';
import { buildHashScanTopicUrl, getConfiguredHcsTopicId } from '@/hedera/client';
import { readLiveStrategistReputation } from '@/hedera/erc8004';
import { fetchHcsAuditStream } from '@/hedera/hcs-audit';
import { listHitlRecords } from '@/hedera/hitl-store';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const rawLimit = Number(searchParams.get('limit') ?? '25');
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 25;
    const queryTopicId = searchParams.get('topicId')?.trim() || '';

    let topicId = queryTopicId;
    let topicSource: 'query' | 'ensv2-sepolia' | 'env' = 'query';
    let parentDomain = process.env.ENS_PARENT_DOMAIN?.trim() || 'verdictswarm.eth';

    if (!topicId) {
      try {
        const ensPolicy = await resolveEnsGovernancePolicy();
        topicId = ensPolicy.hcsTopicId;
        parentDomain = ensPolicy.parentDomain;
        topicSource = 'ensv2-sepolia';
      } catch {
        topicId = getConfiguredHcsTopicId();
        topicSource = 'env';
      }
    }

    const hitlQueue = listHitlRecords();
    const liveReputation = await readLiveStrategistReputation(parentDomain);

    if (!topicId || !/^0\.0\.\d+$/.test(topicId)) {
      return NextResponse.json({
        ok: true,
        topicId: null,
        topicSource,
        hashscanTopicUrl: null,
        auditStream: null,
        hitlQueue,
        reputation: liveReputation,
      });
    }

    const auditStream = await fetchHcsAuditStream(topicId, limit);

    return NextResponse.json({
      ok: true,
      topicId,
      topicSource,
      hashscanTopicUrl: buildHashScanTopicUrl(topicId),
      auditStream,
      hitlQueue,
      reputation: liveReputation,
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
