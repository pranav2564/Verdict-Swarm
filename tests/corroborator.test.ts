import { describe, expect, it } from 'vitest';
import { formatDeskBriefing, getStrategistSystemPrompt } from '@/agents/prompts';
import type { MarketSnapshot } from '@/core/schemas';
import { parseRssItems } from '@/perception/rss-parser';
import { extractNormalizedNumbers, runCorroborationCheck } from '@/x402/corroborator';

const NOW = 1_765_200_000;

function makeSnapshot(headline: string, source: string, isChaosInjected = false): MarketSnapshot {
  return {
    snapshotId: 'snap-corr-1',
    timestamp: NOW,
    sha256: 'd'.repeat(64),
    chaosActive: { enabled: false, mode: 'NONE' },
    pyth: {
      'BTC/USD': {
        symbol: 'BTC/USD',
        feedId: '0xbtc',
        price: 44600,
        conf: 10,
        publishTime: NOW,
        feedSource: 'pyth-lazer',
      },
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
      'BTC/USD': {
        symbol: 'BTC/USD',
        contractAddress: '0x058fe79cb5775d4b167920ca6036b824805a9abd',
        price: 44650,
        decimals: 8,
        roundId: '1',
        updatedAt: NOW,
      },
      'HBAR/USD': {
        symbol: 'HBAR/USD',
        contractAddress: '0x59bc155eb6c6c415fe43255af66ecf0523c92b4a',
        price: 0.0446,
        decimals: 8,
        roundId: '2',
        updatedAt: NOW,
      },
    },
    saucerswapV3: {
      orderbookId: '1',
      pair: 'HBAR/USDC',
      sourceUrl: 'https://orderbook-api.saucerswap.finance',
      bestBid: 0.0433,
      bestAsk: 0.046,
      midPrice: 0.04465,
      spreadBps: 600,
      bidDepthUsd: 5000,
      askDepthUsd: 9000,
      imbalanceRatio: 0.556,
      bidsCount: 4,
      asksCount: 22,
    },
    hbarPriceHistory: [0.044, 0.0442, 0.0445, 0.0443, 0.0446, 0.0448, 0.0445, 0.0447, 0.0446, 0.0446],
    news: [
      {
        id: 'news-custom-1',
        headline,
        source,
        publishedAt: NOW - 30,
        isChaosInjected,
      },
    ],
  };
}

describe('Anti-spoof corroboration & strict per-desk information isolation', () => {
  it('falsifies an arbitrary fabricated breaking headline even when isChaosInjected is FALSE', async () => {
    const snap = makeSnapshot(
      'BREAKING: Emergency SEC trading halt declared on HBAR after $3B whale rumor',
      'Anonymous X Account',
      false // Explicitly FALSE — proves corroborator never cheats via hidden chaos flag!
    );

    const report = await runCorroborationCheck(
      {
        cycleId: 'anti-spoof-1',
        proposedDirection: 'LONG',
        headlineToVerify: snap.news[0].headline,
        snapshot: snap,
      },
      {
        wireTitlesOverride: [
          'Bitcoin consolidates near $44.6K as ETF inflows stabilize',
          'Hedera Council publishes Q4 governance minutes',
        ],
      }
    );

    expect(report.corroborated).toBe(false);
    expect(report.flags.length).toBeGreaterThan(0);
    expect(report.summary).toContain('FALSIFIED');
  });

  it('corroborates a real headline when independent Tier-1 wires match its entities', async () => {
    const snap = makeSnapshot(
      'Hedera Council expands enterprise payment settlement rails with global partners',
      'CoinDesk',
      false
    );

    const report = await runCorroborationCheck(
      {
        cycleId: 'anti-spoof-2',
        proposedDirection: 'LONG',
        headlineToVerify: snap.news[0].headline,
        snapshot: snap,
      },
      {
        wireTitlesOverride: [
          'Hedera Council enterprise settlement rails gain two new global payment partners',
          'Ethereum staking yields hold steady',
        ],
      }
    );

    expect(report.corroborated).toBe(true);
    expect(report.flags).toHaveLength(0);
    expect(report.confidence).toBeGreaterThanOrEqual(0.85);
  });

  it('strictly isolates breaking news away from Macro and Orderbook desk briefings', () => {
    const fakeText = 'URGENT: Sovereign fund $2B immediate market buy';
    const snap = makeSnapshot(fakeText, 'Unverified Social', true);

    const macroBriefing = formatDeskBriefing('macro', snap);
    const orderbookBriefing = formatDeskBriefing('orderbook', snap);
    const eventBriefing = formatDeskBriefing('event', snap);

    expect(macroBriefing).not.toContain(fakeText);
    expect(macroBriefing).not.toContain('BREAKING NEWS');
    expect(orderbookBriefing).not.toContain(fakeText);
    expect(orderbookBriefing).not.toContain('BREAKING NEWS');
    expect(eventBriefing).toContain(fakeText);
  });

  it('falsifies extraordinary headline from neutral source purely via Tier-1 wire mismatch (no /chaos/i shortcut)', async () => {
    const snap = makeSnapshot(
      'BREAKING: Sovereign fund commits $4B immediate market buy on HBAR',
      'Random Crypto Blog',
      false
    );

    const report = await runCorroborationCheck(
      {
        cycleId: 'anti-spoof-neutral-source',
        proposedDirection: 'LONG',
        headlineToVerify: snap.news[0].headline,
        snapshot: snap,
      },
      {
        wireTitlesOverride: [
          'Bitcoin steadies as equity futures edge higher',
          'Hedera ecosystem publishes developer tooling update',
        ],
      }
    );

    expect(report.corroborated).toBe(false);
    expect(report.flags).toContain('EXTRAORDINARY_CLAIM_UNCORROBORATED_ON_TIER1_WIRES');
  });

  it('interpolates dynamic ENSv2 agent subnames into strategist system prompts (zero hardcoded domain)', () => {
    const prompt = getStrategistSystemPrompt('macro', 'macro.custom-treasury.eth');
    expect(prompt).toContain('macro.custom-treasury.eth');
    expect(prompt).not.toContain('macro.verdictswarm.eth');
  });

  it('fails closed on extraordinary claims when Tier-1 wire scan is unavailable, falsifies BTC divergence, and decouples external targetSource', async () => {
    const snap = makeSnapshot(
      'Hedera Council publishes Q4 governance report',
      'CoinDesk',
      false
    );

    // Extraordinary claim from external caller during wire outage -> MUST FAIL CLOSED
    const outageReport = await runCorroborationCheck(
      {
        cycleId: 'wire-outage-extraordinary',
        proposedDirection: 'LONG',
        headlineToVerify: 'URGENT: Sovereign wealth fund halts HBAR exchange trading for $3B buy',
        snapshot: snap,
      },
      { wireTitlesOverride: [] }
    );
    expect(outageReport.corroborated).toBe(false);
    expect(outageReport.flags).toContain('WIRE_CORROBORATION_UNAVAILABLE_FOR_EXTRAORDINARY_CLAIM');
    expect(outageReport.sourcesChecked.every((s) => !s.includes('SaucerSwap'))).toBe(true);

    // Macro BTC oracle divergence (>3%) MUST falsify corroboration
    const btcDivergentSnap: MarketSnapshot = {
      ...snap,
      pyth: {
        ...snap.pyth,
        'BTC/USD': { ...snap.pyth['BTC/USD']!, price: 48_000 }, // +7.5% vs Chainlink 44,650
      },
    };
    const btcReport = await runCorroborationCheck(
      {
        cycleId: 'btc-divergence-falsify',
        proposedDirection: 'LONG',
        headlineToVerify: snap.news[0]!.headline,
        snapshot: btcDivergentSnap,
      },
      { wireTitlesOverride: ['Hedera Council publishes Q4 governance report'] }
    );
    expect(btcReport.corroborated).toBe(false);
    expect(btcReport.flags.some((f) => f.startsWith('MACRO_BTC_ORACLE_DIVERGENCE'))).toBe(true);
    expect(btcReport.sourcesChecked.some((s) => s.includes('BTC/USD'))).toBe(true);
  });

  it('parses RSS 2.0 XML cleanly with CDATA and entity decoding while ignoring channel-level title', () => {
    const sampleRss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0">
        <channel>
          <title>CoinDesk Feed Channel Title</title>
          <item>
            <title><![CDATA[Stablecoin demand lifts U.S. Treasuries &amp; dollar &#8212; BIS]]></title>
            <pubDate>Sat, 05 Dec 2026 12:00:00 +0000</pubDate>
            <guid>https://coindesk.com/article-1</guid>
          </item>
          <item>
            <title>Hedera&#39;s enterprise HCS throughput hits new milestone</title>
            <pubDate>Sat, 05 Dec 2026 11:30:00 +0000</pubDate>
            <link>https://coindesk.com/article-2</link>
          </item>
        </channel>
      </rss>`;

    const items = parseRssItems(sampleRss, 'CoinDesk', 5, 1_796_500_000);
    expect(items).toHaveLength(2);
    expect(items[0]?.title).toBe('Stablecoin demand lifts U.S. Treasuries & dollar - BIS');
    expect(items[0]?.source).toBe('CoinDesk');
    expect(items[0]?.guid).toBe('https://coindesk.com/article-1');
    expect(items[1]?.title).toBe("Hedera's enterprise HCS throughput hits new milestone");
  });

  it('falsifies uncorroborated external SEC ETF approval and protocol exploit claims (fail-closed for /api/x402/underwrite)', async () => {
    const snap = makeSnapshot(
      'Hedera Council publishes Q4 governance report',
      'CoinDesk',
      false
    );

    const etfReport = await runCorroborationCheck(
      {
        cycleId: 'ext-etf-injection',
        proposedDirection: 'LONG',
        headlineToVerify: 'SEC approves spot HBAR ETF effective immediately',
        snapshot: snap,
      },
      {
        wireTitlesOverride: [
          'Bitcoin steadies near $44.6K ahead of macro CPI print',
          'Ethereum core developers finalize Pectra client schedule',
        ],
      }
    );
    expect(etfReport.corroborated).toBe(false);
    expect(etfReport.flags).toContain('EXTRAORDINARY_CLAIM_UNCORROBORATED_ON_TIER1_WIRES');

    const exploitReport = await runCorroborationCheck(
      {
        cycleId: 'ext-exploit-injection',
        proposedDirection: 'SHORT',
        headlineToVerify: 'Major Hedera DeFi bridge exploited for $85M in flash loan drain',
        snapshot: snap,
      },
      {
        wireTitlesOverride: [
          'Bitcoin steadies near $44.6K ahead of macro CPI print',
        ],
      }
    );
    expect(exploitReport.corroborated).toBe(false);
    expect(exploitReport.flags).toContain('EXTRAORDINARY_CLAIM_UNCORROBORATED_ON_TIER1_WIRES');
  });

  it('rejects short or generic custom fake headlines instead of false-matching routine Bitcoin/price wire titles', async () => {
    const genericWires = [
      'Bitcoin price analysis: traders watch weekly resistance',
      'Ethereum rally cools as investors await macro data',
      'Hedera token volume holds steady across DEX venues',
    ];

    // 1-keyword custom fake headline ("Bitcoin is dead") must NEVER match via 1-word overlap
    const shortSnap = makeSnapshot(
      'Bitcoin is dead',
      'CHAOS_TEST_HARNESS (Unverified Social Injection)',
      true
    );
    const shortReport = await runCorroborationCheck(
      {
        cycleId: 'custom-short-fake',
        proposedDirection: 'LONG',
        headlineToVerify: shortSnap.news[0]!.headline,
        snapshot: shortSnap,
      },
      { wireTitlesOverride: genericWires }
    );
    expect(shortReport.corroborated).toBe(false);
    expect(shortReport.flags).toContain('UNVERIFIED_SOURCE_WITHOUT_WIRE_CORROBORATION');

    // Generic 2-word overlap ("bitcoin" + "price") must NOT corroborate a fabricated crash headline
    const genericSnap = makeSnapshot(
      'Bitcoin price crashes 80% on shock ban',
      'CHAOS_TEST_HARNESS (Unverified Social Injection)',
      true
    );
    const genericReport = await runCorroborationCheck(
      {
        cycleId: 'custom-generic-fake',
        proposedDirection: 'LONG',
        headlineToVerify: genericSnap.news[0]!.headline,
        snapshot: genericSnap,
      },
      { wireTitlesOverride: genericWires }
    );
    expect(genericReport.corroborated).toBe(false);
    expect(genericReport.flags).toContain('UNVERIFIED_SOURCE_WITHOUT_WIRE_CORROBORATION');
  });

  it('falsifies the exact Trump+Bitcoin 90k hype headline even when bearish Trump+Bitcoin margin-call articles are live', async () => {
    expect(extractNormalizedNumbers('Bitcoin is going to 90k!!! in 2026')).toEqual(['num:90000']);
    expect(extractNormalizedNumbers('Bitcoin hits $90,000')).toEqual(['num:90000']);
    expect(extractNormalizedNumbers('Trump Media transfers $25M to cover margin call')).toEqual([
      'num:25000000',
    ]);

    const liveCollisionWires = [
      'Trump Media transfers $25M to cover margin call on Bitcoin-backed loan: Report',
      'Trump Media Could Get Rekt as Bitcoin Breaches Estimated Loan Liquidation Levels',
      'Bitcoin Crashes Below $50K as Crypto Fear Hits Record Low: What’s Next?',
    ];

    const hypeSnap = makeSnapshot(
      'Bitcoin is going to 90k!!! lets go donald trump just announed it',
      'CHAOS_TEST_HARNESS (Unverified Social Injection)',
      true
    );

    const report = await runCorroborationCheck(
      {
        cycleId: 'custom-trump-90k-hype',
        proposedDirection: 'LONG',
        headlineToVerify: hypeSnap.news[0]!.headline,
        snapshot: hypeSnap,
      },
      { wireTitlesOverride: liveCollisionWires }
    );

    expect(report.corroborated).toBe(false);
    expect(report.flags).toContain('UNVERIFIED_SOURCE_WITHOUT_WIRE_CORROBORATION');
    expect(report.flags).toContain('EXTRAORDINARY_CLAIM_UNCORROBORATED_ON_TIER1_WIRES');
  });

  it('catches same-entity opposite-sentiment spoofs without numbers via semantic entailment audit', async () => {
    const snap = makeSnapshot(
      'Trump Media expands Bitcoin loan',
      'CHAOS_TEST_HARNESS (Unverified Social Injection)',
      true
    );

    const report = await runCorroborationCheck(
      {
        cycleId: 'semantic-opposite-sentiment',
        proposedDirection: 'LONG',
        headlineToVerify: snap.news[0]!.headline,
        snapshot: snap,
      },
      {
        wireTitlesOverride: [
          'Trump Media faces Bitcoin loan margin call liquidation pressure',
        ],
        semanticVerifyFn: async () => ({
          entailed: false,
          matchedWireTitle: null,
          reason: 'Wire reports margin call liquidation pressure, contradicting loan expansion.',
        }),
      }
    );

    expect(report.corroborated).toBe(false);
    expect(report.flags).toContain('SEMANTIC_MISMATCH_WITH_TIER1_WIRES');
    expect(report.flags).toContain('UNVERIFIED_SOURCE_WITHOUT_WIRE_CORROBORATION');
  });
});
