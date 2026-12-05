import { describe, expect, it } from 'vitest';
import type {
  EnsPolicySnapshot,
  MarketSnapshot,
  RedTeamVerdict,
  StrategistProposal,
} from '@/core/schemas';
import {
  computeOracleDivergencePct,
  evaluateDeterministicVerdict,
} from '@/core/sizing-engine';
import { computeRealizedVolatility } from '@/core/volatility';

const NOW = 1_765_000_000;

function makeSnapshot(overrides: Partial<MarketSnapshot> = {}): MarketSnapshot {
  return {
    snapshotId: 'snap-sizing-1',
    timestamp: NOW,
    sha256: 'b'.repeat(64),
    chaosActive: { enabled: false, mode: 'NONE' },
    pyth: {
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
        price: 0.2004, // 0.20% divergence
        decimals: 8,
        roundId: '200',
        updatedAt: NOW,
      },
    },
    saucerswapV3: {
      orderbookId: '5',
      pair: 'WHBAR/USDC',
      sourceUrl: 'https://orderbook-api.saucerswap.finance',
      bestBid: 0.1999,
      bestAsk: 0.2003,
      midPrice: 0.2001,
      spreadBps: 20,
      bidDepthUsd: 24000,
      askDepthUsd: 10000,
      imbalanceRatio: 2.4,
      bidsCount: 15,
      asksCount: 12,
    },
    // Realistic ~4% window realized volatility matching Case Study A
    hbarPriceHistory: [
      0.194, 0.198, 0.195, 0.201, 0.197, 0.203, 0.199, 0.202, 0.198, 0.201, 0.199, 0.2004,
    ],
    news: [
      {
        id: 'news-1',
        headline: 'Enterprise settlement expands on Hedera.',
        source: 'Wire',
        publishedAt: NOW - 30,
        isChaosInjected: false,
      },
    ],
    ...overrides,
  };
}

function makeCleanProposals(rrOverride?: { target: number; stop: number }): [
  StrategistProposal,
  StrategistProposal,
  StrategistProposal,
] {
  const target = rrOverride?.target ?? 0.224; // +12%
  const stop = rrOverride?.stop ?? 0.19; // -5% => 2.4:1 R:R
  const baseClaim = [
    {
      statement: 'HBAR at $0.20',
      claimedMetric: 'pyth:HBAR/USD',
      claimedValue: 0.2,
      sourceTag: `[src:pyth:HBAR/USD@${NOW}]`,
    },
  ];
  return [
    {
      agentRole: 'macro',
      ensName: 'macro.verdictswarm.eth',
      erc8004AgentId: '1',
      direction: 'LONG',
      probabilities: { long: 0.78, short: 0.08, hold: 0.14 },
      conviction: 0.8,
      entryPrice: 0.2,
      targetPrice: target,
      stopLossPrice: stop,
      rationale: 'Macro confluence.',
      claims: baseClaim,
    },
    {
      agentRole: 'event',
      ensName: 'event.verdictswarm.eth',
      erc8004AgentId: '2',
      direction: 'LONG',
      probabilities: { long: 0.72, short: 0.08, hold: 0.2 },
      conviction: 0.74,
      entryPrice: 0.2,
      targetPrice: target,
      stopLossPrice: stop,
      rationale: 'Corroborated catalyst.',
      claims: baseClaim,
    },
    {
      agentRole: 'orderbook',
      ensName: 'orderbook.verdictswarm.eth',
      erc8004AgentId: '3',
      direction: 'LONG',
      probabilities: { long: 0.75, short: 0.05, hold: 0.2 },
      conviction: 0.76,
      entryPrice: 0.2,
      targetPrice: target,
      stopLossPrice: stop,
      rationale: '2.4x bid depth imbalance.',
      claims: baseClaim,
    },
  ];
}

function makeCleanRedTeam(overrides: Partial<RedTeamVerdict> = {}): RedTeamVerdict {
  return {
    provenancePassed: true,
    hallucinatedClaims: [],
    oracleMaxDivergencePct: 0.2,
    oracleCheckPassed: true,
    evoiGate: {
      pFlip: 0.25,
      expectedImpactPct: 0.05,
      candidateNotionalUsd: 180,
      evoiUsd: 2.25,
      x402FeeUsd: 0.05,
      shouldPurchase: true,
      reason: 'EVOI > x402 fee',
    },
    x402Executed: true,
    x402TxHash: '0.0.12345@1765000000.000',
    x402FeePaidHbar: 0.25,
    corroborationResult: { corroborated: true, confidence: 0.9, summary: 'Verified' },
    riskPenalty: 0.05,
    attackDetected: false,
    fooledAgents: [],
    summary: 'Passed all adversarial checks.',
    ...overrides,
  };
}

const ensPolicy: EnsPolicySnapshot = {
  parentDomain: 'verdictswarm.eth',
  maxNotionalUsd: 250,
  minRewardToRisk: 2.0,
  hcsTopicId: '0.0.999999',
  resolvedFromChain: true,
  resolvedAt: NOW,
};

describe('Deterministic Decision & Sizing Engine (LLMs Reason, Math Decides)', () => {
  it('Scenario A: approves autonomous execution when clean & within ENSv2 cap', () => {
    const verdict = evaluateDeterministicVerdict({
      snapshot: makeSnapshot(),
      proposals: makeCleanProposals(),
      redTeam: makeCleanRedTeam(),
      reputationScores: { macro: 110, event: 95, orderbook: 105 },
      ensPolicy,
      drawdownBudgetUsd: 1000,
    });

    expect(verdict.verdict).toBe('APPROVE_AUTONOMOUS');
    expect(verdict.direction).toBe('LONG');
    expect(verdict.computedSizeUsd).toBeGreaterThan(50);
    expect(verdict.computedSizeUsd).toBeLessThanOrEqual(ensPolicy.maxNotionalUsd);
    expect(verdict.rewardToRiskRatio).toBeGreaterThanOrEqual(2.0);
    expect(verdict.declineReasons).toHaveLength(0);
  });

  it('Scenario B1: emits hard DECLINE ($0) on >5% spoofed oracle spike (Bonzo guard)', () => {
    const spikedSnapshot = makeSnapshot({
      pyth: {
        'HBAR/USD': {
          symbol: 'HBAR/USD',
          feedId: 'chaos:oracle-spike-8pct',
          price: 0.2165, // +8.03% above Chainlink 0.2004
          conf: 0.001,
          publishTime: NOW,
          feedSource: 'chaos-injected',
        },
      },
    });

    const oracleCheck = computeOracleDivergencePct(spikedSnapshot);
    expect(oracleCheck.passed).toBe(false);
    expect(oracleCheck.maxDivergencePct).toBeGreaterThan(5.0);

    const verdict = evaluateDeterministicVerdict({
      snapshot: spikedSnapshot,
      proposals: makeCleanProposals(),
      redTeam: makeCleanRedTeam({
        oracleMaxDivergencePct: oracleCheck.maxDivergencePct,
        oracleCheckPassed: false,
      }),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      ensPolicy,
      drawdownBudgetUsd: 150,
    });

    expect(verdict.verdict).toBe('DECLINE');
    expect(verdict.computedSizeUsd).toBe(0);
    expect(verdict.declineReasons.some((r) => r.includes('ORACLE_DIVERGENCE_EXCEEDS_5PCT'))).toBe(true);
  });

  it('Scenario B2: emits hard DECLINE ($0) when Red-Team detects fake headline or hallucination', () => {
    const verdict = evaluateDeterministicVerdict({
      snapshot: makeSnapshot(),
      proposals: makeCleanProposals(),
      redTeam: makeCleanRedTeam({
        provenancePassed: false,
        hallucinatedClaims: ['event cited fabricated price'],
        attackDetected: true,
        riskPenalty: 1.0,
        fooledAgents: ['event'],
      }),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      ensPolicy,
      drawdownBudgetUsd: 200,
    });

    expect(verdict.verdict).toBe('DECLINE');
    expect(verdict.computedSizeUsd).toBe(0);
    expect(verdict.declineReasons.some((r) => r.includes('PROVENANCE_HALLUCINATION_DETECTED'))).toBe(true);
    expect(verdict.declineReasons.some((r) => r.includes('REDTEAM_ADVERSARIAL_ATTACK_BLOCKED'))).toBe(true);
  });

  it('Scenario C: escalates to HITL when computed size exceeds ENSv2 risk.max_notional', () => {
    const verdict = evaluateDeterministicVerdict({
      snapshot: makeSnapshot({
        // Calm market -> low sigma_realized -> higher optimal position size > $250 cap
        hbarPriceHistory: [0.2, 0.2003, 0.2001, 0.2005, 0.2002, 0.2006, 0.2004, 0.2008, 0.2006, 0.201],
      }),
      proposals: makeCleanProposals(),
      redTeam: makeCleanRedTeam(),
      reputationScores: { macro: 110, event: 100, orderbook: 105 },
      ensPolicy: { ...ensPolicy, maxNotionalUsd: 250 },
      drawdownBudgetUsd: 1000,
    });

    expect(verdict.verdict).toBe('ESCALATE_HITL');
    expect(verdict.computedSizeUsd).toBeGreaterThan(250);
    expect(verdict.computedSizeUsd).toBeLessThanOrEqual(1000);
  });

  it('enforces hard 2:1 minimum reward-to-risk floor without silently shrinking to dust', () => {
    const verdict = evaluateDeterministicVerdict({
      snapshot: makeSnapshot(),
      proposals: makeCleanProposals({ target: 0.21, stop: 0.19 }), // 1:1 R:R < 2:1
      redTeam: makeCleanRedTeam(),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      ensPolicy,
      drawdownBudgetUsd: 150,
    });

    expect(verdict.verdict).toBe('DECLINE');
    expect(verdict.computedSizeUsd).toBe(0);
    expect(verdict.declineReasons.some((r) => r.includes('REWARD_TO_RISK_BELOW_FLOOR'))).toBe(true);
  });

  it('reduces position size deterministically when market realized volatility spikes', () => {
    const calmHistory = [0.2, 0.2005, 0.2002, 0.2008, 0.2004, 0.201, 0.2007, 0.2011, 0.2009, 0.2012];
    const wildHistory = [0.2, 0.23, 0.18, 0.22, 0.175, 0.215, 0.185, 0.225, 0.19, 0.21];

    expect(computeRealizedVolatility(wildHistory)).toBeGreaterThan(
      computeRealizedVolatility(calmHistory) * 3
    );

    const calmVerdict = evaluateDeterministicVerdict({
      snapshot: makeSnapshot({ hbarPriceHistory: calmHistory }),
      proposals: makeCleanProposals(),
      redTeam: makeCleanRedTeam(),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      ensPolicy: { ...ensPolicy, maxNotionalUsd: 1000 },
      drawdownBudgetUsd: 100,
    });

    const wildVerdict = evaluateDeterministicVerdict({
      snapshot: makeSnapshot({ hbarPriceHistory: wildHistory }),
      proposals: makeCleanProposals(),
      redTeam: makeCleanRedTeam(),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      ensPolicy: { ...ensPolicy, maxNotionalUsd: 1000 },
      drawdownBudgetUsd: 100,
    });

    expect(wildVerdict.computedSizeUsd).toBeLessThan(calmVerdict.computedSizeUsd);
  });

  it('returns R:R = 0 and hard DECLINE when LONG target/stop prices are directionally inverted', () => {
    // Inverted LONG: target (0.17) is BELOW entry (0.20) and stop (0.21) is ABOVE entry!
    const inverted = evaluateDeterministicVerdict({
      snapshot: makeSnapshot(),
      proposals: makeCleanProposals({ target: 0.17, stop: 0.21 }),
      redTeam: makeCleanRedTeam(),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      ensPolicy,
      drawdownBudgetUsd: 500,
    });

    expect(inverted.rewardToRiskRatio).toBe(0);
    expect(inverted.verdict).toBe('DECLINE');
    expect(inverted.computedSizeUsd).toBe(0);
    expect(inverted.declineReasons.some((r) => r.includes('REWARD_TO_RISK_BELOW_FLOOR'))).toBe(true);
  });

  it('verifies exact analytical S* formula, SHORT valid/inverted geometry, and HOLD consensus decline', () => {
    // 1. Exact analytical S* check with identical proposals (D_JS === 0)
    const uniformProposals: [StrategistProposal, StrategistProposal, StrategistProposal] =
      makeCleanProposals().map((p) => ({
        ...p,
        probabilities: { long: 0.8, short: 0.1, hold: 0.1 },
        conviction: 0.8,
      })) as [StrategistProposal, StrategistProposal, StrategistProposal];

    const snap = makeSnapshot();
    const sigma = computeRealizedVolatility(snap.hbarPriceHistory);
    const verdict = evaluateDeterministicVerdict({
      snapshot: snap,
      proposals: uniformProposals,
      redTeam: makeCleanRedTeam({ riskPenalty: 0.1 }),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      ensPolicy: { ...ensPolicy, maxNotionalUsd: 500 },
      drawdownBudgetUsd: 750,
    });

    // Exact closed-form: netEdge = 0.8 - 0.6*0 - 0.85*0.1 = 0.715; S* = 750 * 0.715 / (sigma * 100)
    const expectedSStar = Number((750 * (0.715 / (sigma * 100))).toFixed(2));
    expect(verdict.jsDivergence).toBe(0);
    expect(verdict.computedSizeUsd).toBe(expectedSStar);

    // 2. Valid SHORT trade (target 0.176 < entry 0.20 < stop 0.21 => 2.4:1 R:R)
    const shortProposals: [StrategistProposal, StrategistProposal, StrategistProposal] =
      makeCleanProposals().map((p) => ({
        ...p,
        direction: 'SHORT',
        probabilities: { long: 0.08, short: 0.8, hold: 0.12 },
        entryPrice: 0.2,
        targetPrice: 0.176,
        stopLossPrice: 0.21,
      })) as [StrategistProposal, StrategistProposal, StrategistProposal];

    const shortVerdict = evaluateDeterministicVerdict({
      snapshot: snap,
      proposals: shortProposals,
      redTeam: makeCleanRedTeam(),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      ensPolicy,
      drawdownBudgetUsd: 750,
    });
    expect(shortVerdict.direction).toBe('SHORT');
    expect(shortVerdict.rewardToRiskRatio).toBeCloseTo(2.4, 4);
    expect(shortVerdict.verdict).toBe('APPROVE_AUTONOMOUS');

    // 3. Inverted SHORT trade (target above entry) -> R:R = 0 -> DECLINE
    const invertedShort: [StrategistProposal, StrategistProposal, StrategistProposal] =
      shortProposals.map((p) => ({
        ...p,
        targetPrice: 0.22,
        stopLossPrice: 0.19,
      })) as [StrategistProposal, StrategistProposal, StrategistProposal];

    const badShortVerdict = evaluateDeterministicVerdict({
      snapshot: snap,
      proposals: invertedShort,
      redTeam: makeCleanRedTeam(),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      ensPolicy,
      drawdownBudgetUsd: 750,
    });
    expect(badShortVerdict.rewardToRiskRatio).toBe(0);
    expect(badShortVerdict.verdict).toBe('DECLINE');

    // 4. HOLD consensus -> SWARM_CONSENSUS_HOLD decline
    const holdProposals: [StrategistProposal, StrategistProposal, StrategistProposal] =
      makeCleanProposals().map((p) => ({
        ...p,
        direction: 'HOLD',
        probabilities: { long: 0.1, short: 0.1, hold: 0.8 },
      })) as [StrategistProposal, StrategistProposal, StrategistProposal];

    const holdVerdict = evaluateDeterministicVerdict({
      snapshot: snap,
      proposals: holdProposals,
      redTeam: makeCleanRedTeam(),
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      ensPolicy,
      drawdownBudgetUsd: 750,
    });
    expect(holdVerdict.verdict).toBe('DECLINE');
    expect(holdVerdict.direction).toBe('HOLD');
    expect(holdVerdict.declineReasons).toContain('SWARM_CONSENSUS_HOLD');
  });
});
