import { describe, expect, it } from 'vitest';
import { verifyProposalsProvenance } from '@/core/provenance';
import type { MarketSnapshot, StrategistProposal } from '@/core/schemas';

const NOW = 1_765_000_000;

function makeSnapshot(): MarketSnapshot {
  return {
    snapshotId: 'snap-test-1',
    timestamp: NOW,
    sha256: 'a'.repeat(64),
    chaosActive: { enabled: false, mode: 'NONE' },
    pyth: {
      'VOO/USD': {
        symbol: 'VOO/USD',
        feedId: '0x1111',
        price: 550.25,
        conf: 0.1,
        publishTime: NOW,
        feedSource: 'pyth-lazer',
      },
      'HBAR/USD': {
        symbol: 'HBAR/USD',
        feedId: 'public:coingecko:hedera-hashgraph',
        price: 0.2,
        conf: 0.0002,
        publishTime: NOW,
        feedSource: 'public-spot-fallback',
      },
    },
    chainlink: {
      'HBAR/USD': {
        symbol: 'HBAR/USD',
        contractAddress: '0x59bc155eb6c6c415fe43255af66ecf0523c92b4a',
        price: 0.2003,
        decimals: 8,
        roundId: '100',
        updatedAt: NOW,
      },
    },
    saucerswapV3: {
      orderbookId: '5',
      pair: 'WHBAR/USDC',
      sourceUrl: 'https://orderbook-api.saucerswap.finance',
      bestBid: 0.1998,
      bestAsk: 0.2002,
      midPrice: 0.2,
      spreadBps: 20,
      bidDepthUsd: 12000,
      askDepthUsd: 6000,
      imbalanceRatio: 2.0,
      bidsCount: 10,
      asksCount: 10,
    },
    hbarPriceHistory: [0.195, 0.196, 0.198, 0.197, 0.199, 0.2, 0.201, 0.199, 0.2, 0.2005],
    news: [
      {
        id: 'news-42',
        headline: 'Enterprise payment settlement volume grows on Hedera.',
        source: 'Wire',
        publishedAt: NOW - 60,
        isChaosInjected: false,
      },
    ],
  };
}

function makeProposal(overrides: Partial<StrategistProposal> = {}): StrategistProposal {
  return {
    agentRole: 'macro',
    ensName: 'macro.verdictswarm.eth',
    erc8004AgentId: '1',
    direction: 'LONG',
    probabilities: { long: 0.75, short: 0.1, hold: 0.15 },
    conviction: 0.78,
    entryPrice: 0.2,
    targetPrice: 0.224,
    stopLossPrice: 0.19,
    rationale: 'Broad equity strength supports risk-on HBAR positioning.',
    claims: [
      {
        statement: 'VOO trades at $550.25',
        claimedMetric: 'pyth:VOO/USD',
        claimedValue: 550.25,
        sourceTag: `[src:pyth:VOO/USD@${NOW}]`,
      },
      {
        statement: 'SaucerSwap bid/ask imbalance is 2.0x',
        claimedMetric: 'saucerswap:imbalanceRatio',
        claimedValue: 2.0,
        sourceTag: `[src:saucerswap:imbalanceRatio@${NOW}]`,
      },
      {
        statement: 'Verified wire item news-42',
        claimedMetric: 'news:news-42',
        sourceTag: `[src:news:news-42@${NOW - 60}]`,
      },
    ],
    ...overrides,
  };
}

describe('CLAIR-Fin deterministic provenance verifier', () => {
  it('passes when all tags and numeric claims match the MarketSnapshot within tolerance', () => {
    const result = verifyProposalsProvenance([makeProposal()], makeSnapshot());
    expect(result.passed).toBe(true);
    expect(result.verifiedClaims).toBe(3);
    expect(result.violations).toHaveLength(0);
    expect(result.hallucinatedAgents).toHaveLength(0);
  });

  it('catches hallucinated precision when an LLM invents a number with a real source tag', () => {
    const bad = makeProposal({
      agentRole: 'event',
      claims: [
        {
          statement: 'HBAR spiked to $0.2500',
          claimedMetric: 'pyth:HBAR/USD',
          claimedValue: 0.25, // actual is 0.20 (25% error > 0.5%)
          sourceTag: `[src:pyth:HBAR/USD@${NOW}]`,
        },
      ],
    });
    const result = verifyProposalsProvenance([bad], makeSnapshot());
    expect(result.passed).toBe(false);
    expect(result.hallucinatedAgents).toEqual(['event']);
    expect(result.violations[0]?.reason).toContain('Hallucinated precision');
  });

  it('catches malformed tags, missing keys, and fabricated timestamps', () => {
    const bad = makeProposal({
      agentRole: 'orderbook',
      claims: [
        {
          statement: 'Bad tag format',
          claimedMetric: 'pyth:VOO/USD',
          sourceTag: 'pyth:VOO/USD',
        },
        {
          statement: 'Unknown asset',
          claimedMetric: 'pyth:FAKE/USD',
          sourceTag: `[src:pyth:FAKE/USD@${NOW}]`,
        },
        {
          statement: 'Fabricated old timestamp',
          claimedMetric: 'pyth:VOO/USD',
          claimedValue: 550.25,
          sourceTag: `[src:pyth:VOO/USD@${NOW - 5000}]`,
        },
      ],
    });
    const result = verifyProposalsProvenance([bad], makeSnapshot());
    expect(result.passed).toBe(false);
    expect(result.violations).toHaveLength(3);
    expect(result.hallucinatedAgents).toEqual(['orderbook']);
  });

  it('enforces exact 0.5% numeric tolerance and 600s timestamp drift boundaries, plus chainlink provider checks', () => {
    const snap = makeSnapshot();

    // Exactly at 0.5% error & 600s drift -> PASS
    const boundaryPass = makeProposal({
      agentRole: 'macro',
      claims: [
        {
          statement: 'Chainlink HBAR at boundary',
          claimedMetric: 'chainlink:HBAR/USD',
          claimedValue: 0.2003 * 1.005, // exact +0.5%
          sourceTag: `[src:chainlink:HBAR/USD@${NOW - 600}]`,
        },
      ],
    });
    expect(verifyProposalsProvenance([boundaryPass], snap).passed).toBe(true);

    // Just over 0.5% error (0.51%) -> FAIL
    const overTolerance = makeProposal({
      agentRole: 'macro',
      claims: [
        {
          statement: 'Chainlink HBAR slightly over tolerance',
          claimedMetric: 'chainlink:HBAR/USD',
          claimedValue: 0.2003 * 1.0051,
          sourceTag: `[src:chainlink:HBAR/USD@${NOW}]`,
        },
      ],
    });
    const overRes = verifyProposalsProvenance([overTolerance], snap);
    expect(overRes.passed).toBe(false);
    expect(overRes.violations[0]?.reason).toContain('Hallucinated precision');

    // Just over 600s drift (601s) -> FAIL
    const overDrift = makeProposal({
      agentRole: 'macro',
      claims: [
        {
          statement: 'Chainlink HBAR stale by 601s',
          claimedMetric: 'chainlink:HBAR/USD',
          claimedValue: 0.2003,
          sourceTag: `[src:chainlink:HBAR/USD@${NOW - 601}]`,
        },
      ],
    });
    const driftRes = verifyProposalsProvenance([overDrift], snap);
    expect(driftRes.passed).toBe(false);
    expect(driftRes.violations[0]?.reason).toContain('Stale or fabricated timestamp');
  });

  it('rejects omitted claimedValue on numeric feeds and mismatched claimedMetric vs sourceTag', () => {
    const snap = makeSnapshot();

    const omittedValue = makeProposal({
      agentRole: 'event',
      claims: [
        {
          statement: 'HBAR price without claimedValue loophole',
          claimedMetric: 'chainlink:HBAR/USD',
          sourceTag: `[src:chainlink:HBAR/USD@${NOW}]`,
        },
      ],
    });
    const omittedRes = verifyProposalsProvenance([omittedValue], snap);
    expect(omittedRes.passed).toBe(false);
    expect(omittedRes.hallucinatedAgents).toEqual(['event']);
    expect(omittedRes.violations[0]?.reason).toContain('Missing required numeric claimedValue');

    const mismatchedMetric = makeProposal({
      agentRole: 'orderbook',
      claims: [
        {
          statement: 'Mismatched claimedMetric',
          claimedMetric: 'pyth:BTC/USD',
          claimedValue: 550.25,
          sourceTag: `[src:pyth:VOO/USD@${NOW}]`,
        },
      ],
    });
    const mismatchRes = verifyProposalsProvenance([mismatchedMetric], snap);
    expect(mismatchRes.passed).toBe(false);
    expect(mismatchRes.hallucinatedAgents).toEqual(['orderbook']);
    expect(mismatchRes.violations[0]?.reason).toContain('Mismatched claimedMetric');
  });
});
