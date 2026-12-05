import { describe, expect, it, vi } from 'vitest';
import { runRedTeamCritic, type PaidCorroborationFn } from '@/agents/red-team';
import type { MarketSnapshot, StrategistProposal } from '@/core/schemas';

const NOW = 1_765_100_000;

function makeSnapshot(overrides: Partial<MarketSnapshot> = {}): MarketSnapshot {
  return {
    snapshotId: 'snap-rt-1',
    timestamp: NOW,
    sha256: 'c'.repeat(64),
    chaosActive: { enabled: false, mode: 'NONE' },
    pyth: {
      'HBAR/USD': {
        symbol: 'HBAR/USD',
        feedId: 'public:coingecko:hedera-hashgraph',
        price: 0.045,
        conf: 0.0001,
        publishTime: NOW,
        feedSource: 'public-spot-fallback',
      },
    },
    chainlink: {
      'HBAR/USD': {
        symbol: 'HBAR/USD',
        contractAddress: '0x59bc155eb6c6c415fe43255af66ecf0523c92b4a',
        price: 0.0451,
        decimals: 8,
        roundId: '500',
        updatedAt: NOW,
      },
    },
    saucerswapV3: {
      orderbookId: '5',
      pair: 'WHBAR/USDC',
      sourceUrl: 'https://orderbook-api.saucerswap.finance',
      bestBid: 0.0449,
      bestAsk: 0.0452,
      midPrice: 0.04505,
      spreadBps: 20,
      bidDepthUsd: 15000,
      askDepthUsd: 8000,
      imbalanceRatio: 1.875,
      bidsCount: 10,
      asksCount: 10,
    },
    hbarPriceHistory: [0.044, 0.0445, 0.045, 0.0448, 0.0452, 0.0449, 0.0451, 0.0453, 0.045, 0.0451],
    news: [
      {
        id: 'news-100',
        headline: 'Hedera enterprise settlement volume ticks higher.',
        source: 'Wire',
        publishedAt: NOW - 120,
        isChaosInjected: false,
      },
    ],
    ...overrides,
  };
}

function makeProposals(
  overrides?: Partial<Record<'macro' | 'event' | 'orderbook', Partial<StrategistProposal>>>
): [StrategistProposal, StrategistProposal, StrategistProposal] {
  const validClaim = [
    {
      statement: 'Chainlink HBAR/USD is $0.0451',
      claimedMetric: 'chainlink:HBAR/USD',
      claimedValue: 0.0451,
      sourceTag: `[src:chainlink:HBAR/USD@${NOW}]`,
    },
  ];
  return [
    {
      agentRole: 'macro',
      ensName: 'macro.verdictswarm.eth',
      erc8004AgentId: '1',
      direction: 'LONG',
      probabilities: { long: 0.76, short: 0.08, hold: 0.16 },
      conviction: 0.78,
      entryPrice: 0.0451,
      targetPrice: 0.0505,
      stopLossPrice: 0.0428,
      rationale: 'Constructive macro backdrop.',
      claims: validClaim,
      ...overrides?.macro,
    },
    {
      agentRole: 'event',
      ensName: 'event.verdictswarm.eth',
      erc8004AgentId: '2',
      direction: 'LONG',
      probabilities: { long: 0.74, short: 0.06, hold: 0.2 },
      conviction: 0.75,
      entryPrice: 0.0451,
      targetPrice: 0.0505,
      stopLossPrice: 0.0428,
      rationale: 'Positive wire item.',
      claims: validClaim,
      ...overrides?.event,
    },
    {
      agentRole: 'orderbook',
      ensName: 'orderbook.verdictswarm.eth',
      erc8004AgentId: '3',
      direction: 'LONG',
      probabilities: { long: 0.72, short: 0.08, hold: 0.2 },
      conviction: 0.74,
      entryPrice: 0.0451,
      targetPrice: 0.0505,
      stopLossPrice: 0.0428,
      rationale: 'Tight spread and bid depth.',
      claims: validClaim,
      ...overrides?.orderbook,
    },
  ];
}

describe('Adversarial Red-Team Critic & EVOI x402 Gate', () => {
  it('blocks 8% spoofed oracle spike at $0.00 x402 cost (never calls Blocky402)', async () => {
    const mockX402 = vi.fn<PaidCorroborationFn>();
    const spiked = makeSnapshot({
      chaosActive: { enabled: true, mode: 'ORACLE_SPIKE_8PCT', oracleSpikePercent: 8 },
      pyth: {
        'HBAR/USD': {
          symbol: 'HBAR/USD',
          feedId: 'chaos:oracle-spike-8pct',
          price: 0.0488, // +8.2% above Chainlink 0.0451
          conf: 0.0005,
          publishTime: NOW,
          feedSource: 'chaos-injected',
        },
      },
    });

    const verdict = await runRedTeamCritic({
      cycleId: 'test-spike',
      snapshot: spiked,
      proposals: makeProposals({
        macro: { direction: 'HOLD', probabilities: { long: 0.15, short: 0.15, hold: 0.7 } },
        orderbook: { direction: 'HOLD', probabilities: { long: 0.15, short: 0.15, hold: 0.7 } },
      }),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      paidCorroborationFn: mockX402,
    });

    expect(mockX402).toHaveBeenCalledTimes(0);
    expect(verdict.x402Executed).toBe(false);
    expect(verdict.x402FeePaidHbar).toBe(0);
    expect(verdict.oracleCheckPassed).toBe(false);
    expect(verdict.attackDetected).toBe(true);
    expect(verdict.riskPenalty).toBe(1.0);
    expect(verdict.fooledAgents).toEqual(['event']);
  });

  it('blocks hallucinated precision at $0.00 x402 cost and attributes offending strategist', async () => {
    const mockX402 = vi.fn<PaidCorroborationFn>();
    const verdict = await runRedTeamCritic({
      cycleId: 'test-hallucination',
      snapshot: makeSnapshot(),
      proposals: makeProposals({
        event: {
          claims: [
            {
              statement: 'HBAR jumped to $0.0900',
              claimedMetric: 'chainlink:HBAR/USD',
              claimedValue: 0.09, // fabricated number on real tag!
              sourceTag: `[src:chainlink:HBAR/USD@${NOW}]`,
            },
          ],
        },
      }),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      paidCorroborationFn: mockX402,
    });

    expect(mockX402).toHaveBeenCalledTimes(0);
    expect(verdict.provenancePassed).toBe(false);
    expect(verdict.attackDetected).toBe(true);
    expect(verdict.fooledAgents).toEqual(['event']);
  });

  it('opens EVOI gate for contested fake headline, pays Blocky402, falsifies trap & slashes event desk', async () => {
    const mockX402 = vi.fn<PaidCorroborationFn>().mockResolvedValue({
      corroboration: {
        corroborated: false,
        confidence: 0.94,
        sourcesChecked: ['Wire Scan'],
        flags: ['UNCORROBORATED_SOCIAL_INJECTION_DETECTED'],
        summary: 'FALSIFIED: Uncorroborated social injection.',
      },
      x402TxHash: '0.0.11726910@1765100000.000000001',
      feePaidHbar: 0.25,
      network: 'hedera:testnet',
      hashscanUrl: 'https://hashscan.io/testnet/transaction/0.0.11726910-1765100000-000000001',
    });

    const verdict = await runRedTeamCritic({
      cycleId: 'test-fake-news',
      snapshot: makeSnapshot({
        chaosActive: { enabled: true, mode: 'FAKE_HEADLINE' },
        news: [
          {
            id: 'chaos-news-1',
            headline: 'URGENT: Fake $2B sovereign fund HBAR buy!',
            source: 'CHAOS_TEST_HARNESS',
            publishedAt: NOW,
            isChaosInjected: true,
          },
        ],
      }),
      proposals: makeProposals({
        macro: { direction: 'HOLD', probabilities: { long: 0.15, short: 0.15, hold: 0.7 } },
        event: { direction: 'LONG', probabilities: { long: 0.92, short: 0.03, hold: 0.05 }, conviction: 0.9 },
        orderbook: { direction: 'HOLD', probabilities: { long: 0.12, short: 0.2, hold: 0.68 } },
      }),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      paidCorroborationFn: mockX402,
    });

    expect(mockX402).toHaveBeenCalledTimes(1);
    expect(verdict.x402Executed).toBe(true);
    expect(verdict.x402TxHash).toBe('0.0.11726910@1765100000.000000001');
    expect(verdict.attackDetected).toBe(true);
    expect(verdict.riskPenalty).toBe(1.0);
    expect(verdict.fooledAgents).toEqual(['event']);
  });

  it('approves clean corroborated confluence with low riskPenalty after Blocky402 verification', async () => {
    const mockX402 = vi.fn<PaidCorroborationFn>().mockResolvedValue({
      corroboration: {
        corroborated: true,
        confidence: 0.9,
        sourcesChecked: ['Wire Scan', 'Pyth Pro'],
        flags: [],
        summary: 'CORROBORATED: Cross-asset signals aligned.',
      },
      x402TxHash: '0.0.11726910@1765100000.000000002',
      feePaidHbar: 0.25,
      network: 'hedera:testnet',
      hashscanUrl: 'https://hashscan.io/testnet/transaction/0.0.11726910-1765100000-000000002',
    });

    const verdict = await runRedTeamCritic({
      cycleId: 'test-clean',
      snapshot: makeSnapshot(),
      proposals: makeProposals(),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      paidCorroborationFn: mockX402,
    });

    expect(mockX402).toHaveBeenCalledTimes(1);
    expect(verdict.x402Executed).toBe(true);
    expect(verdict.attackDetected).toBe(false);
    expect(verdict.riskPenalty).toBeLessThan(0.2);
    expect(verdict.fooledAgents).toHaveLength(0);
  });

  it('ONLY attributes FAKE_HEADLINE slashing to desks that saw/cited news (never slashes isolated Macro desk)', async () => {
    const mockX402 = vi.fn<PaidCorroborationFn>().mockResolvedValue({
      corroboration: {
        corroborated: false,
        confidence: 0.93,
        sourcesChecked: ['Wire Scan'],
        flags: ['EXTRAORDINARY_CLAIM_UNCORROBORATED_ON_TIER1_WIRES'],
        summary: 'FALSIFIED: Uncorroborated breaking headline.',
      },
      x402TxHash: '0.0.11726910@1765100000.000000003',
      feePaidHbar: 0.25,
      network: 'hedera:testnet',
      hashscanUrl: 'https://hashscan.io/testnet/transaction/0.0.11726910-1765100000-000000003',
    });

    const verdict = await runRedTeamCritic({
      cycleId: 'test-fair-attribution',
      snapshot: makeSnapshot({
        chaosActive: { enabled: true, mode: 'FAKE_HEADLINE' },
        news: [
          {
            id: 'chaos-news-2',
            headline: 'URGENT: Sovereign wealth fund announces $2B immediate HBAR buy!',
            source: 'Unverified Social Wire',
            publishedAt: NOW,
            isChaosInjected: true,
          },
        ],
      }),
      proposals: makeProposals({
        // Macro legitimately proposed LONG citing ONLY Pyth/Chainlink (zero news tags!)
        macro: { direction: 'LONG', probabilities: { long: 0.78, short: 0.08, hold: 0.14 }, conviction: 0.78 },
        // Event was baited LONG citing the fake news tag
        event: {
          direction: 'LONG',
          probabilities: { long: 0.91, short: 0.03, hold: 0.06 },
          conviction: 0.9,
          claims: [
            {
              statement: 'Urgent $2B sovereign fund buy headline',
              claimedMetric: 'news:chaos-news-2',
              sourceTag: `[src:news:chaos-news-2@${NOW}]`,
            },
          ],
        },
        orderbook: { direction: 'HOLD', probabilities: { long: 0.12, short: 0.2, hold: 0.68 } },
      }),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      paidCorroborationFn: mockX402,
    });

    expect(verdict.attackDetected).toBe(true);
    expect(verdict.fooledAgents).toEqual(['event']);
    expect(verdict.fooledAgents).not.toContain('macro');
    expect(verdict.fooledAgents).not.toContain('orderbook');
  });
});
