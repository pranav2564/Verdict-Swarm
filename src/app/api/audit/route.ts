import { NextRequest, NextResponse } from 'next/server';
import type { EnsPolicySnapshot } from '@/core/schemas';
import { resolveEnsGovernancePolicy } from '@/ens/resolver';
import { buildHashScanTopicUrl, getConfiguredHcsTopicId } from '@/hedera/client';
import { readLiveStrategistReputation } from '@/hedera/erc8004';
import { fetchHcsAuditStream } from '@/hedera/hcs-audit';
import { hydrateHitlQueueFromChain } from '@/hedera/hitl';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const rawLimit = Number(searchParams.get('limit') ?? '25');
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 25;
    const queryTopicId = searchParams.get('topicId')?.trim() || '';

    let topicId = queryTopicId;
    let topicSource: 'query' | 'ensv2-sepolia' | 'env' = 'query';
    let parentDomain = process.env.ENS_PARENT_DOMAIN?.trim() || 'verdictswarm.eth';
    let ensPolicy: EnsPolicySnapshot | null = null;

    try {
      ensPolicy = await resolveEnsGovernancePolicy();
      parentDomain = ensPolicy.parentDomain;
      if (!topicId) {
        topicId = ensPolicy.hcsTopicId;
        topicSource = 'ensv2-sepolia';
      }
    } catch {
      if (!topicId) {
        topicId = getConfiguredHcsTopicId();
        topicSource = 'env';
      }
    }

    const hasValidTopic = Boolean(topicId && /^0\.0\.\d+$/.test(topicId));
    const [liveReputation, auditStream] = await Promise.all([
      readLiveStrategistReputation(parentDomain),
      hasValidTopic ? fetchHcsAuditStream(topicId, limit) : Promise.resolve(null),
    ]);

    const hitlQueue = await hydrateHitlQueueFromChain({
      auditStream,
      hcsTopicId: hasValidTopic ? topicId : undefined,
      ensPolicy,
      limit,
    });

    return NextResponse.json({
      ok: true,
      topicId: hasValidTopic ? topicId : null,
      topicSource,
      hashscanTopicUrl: hasValidTopic ? buildHashScanTopicUrl(topicId) : null,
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
