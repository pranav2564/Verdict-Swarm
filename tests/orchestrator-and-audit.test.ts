import { describe, expect, it } from 'vitest';
import { formatDeskBriefing } from '@/agents/prompts';
import type { MarketSnapshot } from '@/core/schemas';
import { classifyHcsTopicMessages, type MirrorTopicMessageRaw } from '@/hedera/hcs-audit';
import { runCorroborationCheck } from '@/x402/corroborator';

const NOW = 1_765_300_000;

function encodeMsg(raw: string, seq: number): MirrorTopicMessageRaw {
  return {
    sequence_number: seq,
    consensus_timestamp: `${NOW}.${String(seq).padStart(9, '0')}`,
    message: Buffer.from(raw, 'utf8').toString('base64'),
  };
}

function makeSnapshot(newsSource: string, headline: string, isChaosInjected: boolean): MarketSnapshot {
  return {
    snapshotId: 'snap-audit-1',
    timestamp: NOW,
    sha256: 'e'.repeat(64),
    chaosActive: { enabled: isChaosInjected, mode: isChaosInjected ? 'FAKE_HEADLINE' : 'NONE' },
    pyth: {
      'HBAR/USD': {
        symbol: 'HBAR/USD',
        feedId: 'public:coingecko:hedera-hashgraph',
        price: 0.0446,
        conf: 0.0001,
        publishTime: NOW,
        feedSource: 'public-spot-fallback',
      },
    },
    chainlink: {
      'HBAR/USD': {
        symbol: 'HBAR/USD',
        contractAddress: '0x59bc155eb6c6c415fe43255af66ecf0523c92b4a',
        price: 0.0446,
        decimals: 8,
        roundId: '1',
        updatedAt: NOW,
      },
    },
    saucerswapV3: {
      orderbookId: '1',
      pair: 'HBAR/USDC',
      sourceUrl: 'https://orderbook-api.saucerswap.finance',
      bestBid: 0.0445,
      bestAsk: 0.0447,
      midPrice: 0.0446,
      spreadBps: 45,
      bidDepthUsd: 8000,
      askDepthUsd: 6000,
      imbalanceRatio: 1.33,
      bidsCount: 5,
      asksCount: 5,
    },
    hbarPriceHistory: [0.044, 0.0442, 0.0445, 0.0443, 0.0446, 0.0448, 0.0445, 0.0447, 0.0446, 0.0446],
    news: [
      {
        id: 'news-1',
        headline,
        source: newsSource,
        publishedAt: NOW - 10,
        isChaosInjected,
      },
    ],
  };
}

describe('HCS Mirror Node message classifier & anti-leak prompt integrity', () => {
  it('cleanly separates structured verdicts, HITL resolutions, HAK v4 plain-text hook logs, and malformed noise', () => {
    const rawMessages: MirrorTopicMessageRaw[] = [
      encodeMsg(
        JSON.stringify({
          v: '1.0',
          cycleId: 'vs-100',
          ts: NOW,
          snapshotHash: 'a'.repeat(64),
          chaosMode: 'NONE',
          verdict: 'APPROVE_AUTONOMOUS',
          direction: 'LONG',
          sizeUsd: 175,
          jsd: 0.01,
          oracleDivPct: 0.1,
          evoiUsd: 0.9,
          x402Paid: true,
          x402Tx: '0.0.7162784@1796447335.138182815',
          execTx: '0.0.11726910@1796449979.878301916',
          scheduleId: null,
          fooledAgents: [],
        }),
        3
      ),
      encodeMsg(
        JSON.stringify({
          v: '1.0',
          type: 'HITL_RESOLUTION',
          cycleId: 'vs-101',
          scheduleId: '0.0.11740581',
          action: 'APPROVED',
          ts: NOW,
          txId: '0.0.11726942@1796449994.929797163',
          swapTxId: '0.0.11726910@1796449998.585651862',
          note: 'Human Co-Signer approved',
        }),
        4
      ),
      encodeMsg('Agent executed tool execute_saucerswap_trade on with params {...}', 2),
      encodeMsg('{not-valid-json', 1),
    ];

    const classified = classifyHcsTopicMessages(rawMessages, '0.0.11740516');
    expect(classified.topicId).toBe('0.0.11740516');
    expect(classified.totalFetched).toBe(4);
    expect(classified.verdicts).toHaveLength(1);
    expect(classified.verdicts[0]?.payload.cycleId).toBe('vs-100');
    expect(classified.hitlEvents).toHaveLength(1);
    expect(classified.hitlEvents[0]?.payload.scheduleId).toBe('0.0.11740581');
    expect(classified.hakHookEvents).toHaveLength(2);
  });

  it('does NOT leak internal CHAOS_TEST_HARNESS label into LLM prompt briefings while keeping snapshot tagged', () => {
    const snap = makeSnapshot(
      'CHAOS_TEST_HARNESS (Unverified Social Injection)',
      'URGENT: Sovereign fund $2B immediate market buy!',
      true
    );

    const eventBriefing = formatDeskBriefing('event', snap);
    const naiveBriefing = formatDeskBriefing('naive', snap);

    expect(snap.news[0]?.isChaosInjected).toBe(true);
    expect(eventBriefing).not.toContain('CHAOS_TEST_HARNESS');
    expect(naiveBriefing).not.toContain('CHAOS_TEST_HARNESS');
    expect(eventBriefing).toContain('Unverified Social Wire');
    expect(naiveBriefing).toContain('Unverified Social Wire');
  });

  it('does not falsely flag a routine Tier-1 headline if live RSS wire scan temporarily returns 0 articles, while failing closed on extraordinary claims', async () => {
    const routineSnap = makeSnapshot(
      'CoinDesk',
      'Hedera Council publishes annual governance report',
      false
    );

    const routineReport = await runCorroborationCheck(
      {
        cycleId: 'wire-outage-routine-test',
        proposedDirection: 'LONG',
        headlineToVerify: routineSnap.news[0]?.headline,
        snapshot: routineSnap,
      },
      { wireTitlesOverride: [] }
    );

    expect(routineReport.corroborated).toBe(true);
    expect(routineReport.sourcesChecked.some((s) => s.includes('temporarily unavailable'))).toBe(true);

    const extraordinarySnap = makeSnapshot(
      'CoinDesk',
      'Breaking: Sovereign wealth fund halts HBAR exchange trading ahead of $2B buy',
      false
    );

    const extraordinaryReport = await runCorroborationCheck(
      {
        cycleId: 'wire-outage-extraordinary-test',
        proposedDirection: 'LONG',
        headlineToVerify: extraordinarySnap.news[0]?.headline,
        snapshot: extraordinarySnap,
      },
      { wireTitlesOverride: [] }
    );

    expect(extraordinaryReport.corroborated).toBe(false);
    expect(extraordinaryReport.flags).toContain('WIRE_CORROBORATION_UNAVAILABLE_FOR_EXTRAORDINARY_CLAIM');
  });
});
