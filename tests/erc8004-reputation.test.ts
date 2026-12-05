import { describe, expect, it } from 'vitest';
import {
  computeCycleReputationFeedback,
  normalizeReputationWeights,
  REPUTATION_FEEDBACK_VALUES,
  scaleErc8004SummaryToScore,
} from '@/core/reputation';
import type {
  DeterministicVerdict,
  RedTeamVerdict,
  StrategistProposal,
} from '@/core/schemas';

function makeProposal(role: 'macro' | 'event' | 'orderbook', sourceTag: string): StrategistProposal {
  return {
    agentRole: role,
    ensName: `${role}.verdictswarm.eth`,
    erc8004AgentId: role === 'macro' ? '1' : role === 'event' ? '2' : '3',
    direction: 'LONG',
    probabilities: { long: 0.75, short: 0.1, hold: 0.15 },
    conviction: 0.75,
    entryPrice: 0.05,
    targetPrice: 0.06,
    stopLossPrice: 0.046,
    rationale: `Proposal from ${role}`,
    claims: [
      {
        statement: 'HBAR price grounded',
        claimedMetric: 'chainlink:HBAR/USD',
        claimedValue: 0.05,
        sourceTag,
      },
    ],
  };
}

function makeVerdict(action: DeterministicVerdict['verdict']): DeterministicVerdict {
  return {
    verdict: action,
    direction: action === 'DECLINE' ? 'HOLD' : 'LONG',
    weights: { macro: 0.333333, event: 0.333333, orderbook: 0.333334 },
    weightedConviction: 0.72,
    jsDivergence: 0.02,
    redTeamPenalty: action === 'DECLINE' ? 0.9 : 0.05,
    realizedVolatility: 0.05,
    rewardToRiskRatio: 2.5,
    drawdownBudgetUsd: 500,
    computedSizeUsd: action === 'DECLINE' ? 0 : 180,
    maxAutonomousNotionalUsd: 250,
    oracleDivergencePct: 0.12,
    declineReasons: action === 'DECLINE' ? ['REDTEAM_ADVERSARIAL_ATTACK_BLOCKED'] : [],
  };
}

function makeRedTeam(overrides: Partial<RedTeamVerdict> = {}): RedTeamVerdict {
  return {
    provenancePassed: true,
    hallucinatedClaims: [],
    oracleMaxDivergencePct: 0.12,
    oracleCheckPassed: true,
    evoiGate: {
      pFlip: 0.25,
      expectedImpactPct: 0.08,
      candidateNotionalUsd: 200,
      evoiUsd: 4.0,
      x402FeeUsd: 0.05,
      shouldPurchase: true,
      reason: 'EVOI > x402 fee',
    },
    x402Executed: true,
    x402FeePaidHbar: 0.25,
    riskPenalty: 0.05,
    attackDetected: false,
    fooledAgents: [],
    summary: 'Clean cycle',
    ...overrides,
  };
}

describe('ERC-8004 Reputation Scaling & Slashing Mechanics', () => {
  it('returns baseline score (100) when on-chain feedback count is 0 and scales decimals accurately', () => {
    expect(scaleErc8004SummaryToScore(0n, 0n, 0)).toBe(100);
    expect(scaleErc8004SummaryToScore(2n, 60n, 0)).toBe(60);
    expect(scaleErc8004SummaryToScore(3n, 8750n, 2)).toBe(87.5);
    // Negative or zero summary clamps safely to floor = 1 so weights never divide by zero
    expect(scaleErc8004SummaryToScore(2n, -50n, 0)).toBe(1);
    // Extreme values cap cleanly at 1000
    expect(scaleErc8004SummaryToScore(1n, 999999n, 0)).toBe(1000);
  });

  it('visibly slashes a fooled strategist weight on-chain after a FAKE_HEADLINE trap while preserving bounds', () => {
    const proposals = [
      makeProposal('macro', '[src:chainlink:HBAR/USD@1765300000]'),
      makeProposal('event', '[src:news:news-1@1765300000]'),
      makeProposal('orderbook', '[src:saucerswap:midPrice@1765300000]'),
    ];
    const assessments = computeCycleReputationFeedback({
      verdict: makeVerdict('DECLINE'),
      redTeam: makeRedTeam({
        attackDetected: true,
        riskPenalty: 0.95,
        fooledAgents: ['event'],
      }),
      proposals,
    });

    const byRole = Object.fromEntries(assessments.map((a) => [a.role, a]));
    expect(byRole.event?.value).toBe(REPUTATION_FEEDBACK_VALUES.FOOLED_SLASH);
    expect(byRole.event?.tag2).toBe('fooled-slash');
    expect(byRole.macro?.value).toBe(REPUTATION_FEEDBACK_VALUES.ATTACK_RESISTED);
    expect(byRole.macro?.tag2).toBe('attack-resisted');
    expect(byRole.orderbook?.value).toBe(REPUTATION_FEEDBACK_VALUES.ATTACK_RESISTED);

    // Simulate ERC-8004 getSummary() arithmetic mean after 1 baseline seed (100) + 1 trap cycle
    const beforeWeights = normalizeReputationWeights({ macro: 100, event: 100, orderbook: 100 });
    const afterScores = {
      macro: (100 + byRole.macro!.value) / 2, // 110
      event: (100 + byRole.event!.value) / 2, // 60
      orderbook: (100 + byRole.orderbook!.value) / 2, // 110
    };
    const afterWeights = normalizeReputationWeights(afterScores);

    expect(afterWeights.event).toBeLessThan(beforeWeights.event);
    expect(afterWeights.event).toBeCloseTo(60 / 280, 4); // ~0.2143 vs 0.3333 before
    expect(afterWeights.macro).toBeGreaterThan(beforeWeights.macro);
    expect(afterWeights.macro + afterWeights.event + afterWeights.orderbook).toBeCloseTo(1.0, 6);
    expect(afterWeights.event).toBeGreaterThanOrEqual(0.1);
    expect(afterWeights.macro).toBeLessThanOrEqual(0.6);
  });

  it('applies harshest slash (10 pts) to a strategist that emits a hallucinated provenance tag', () => {
    const proposals = [
      makeProposal('macro', '[src:pyth:FAKE_FEED@1765300000]'),
      makeProposal('event', '[src:news:news-1@1765300000]'),
      makeProposal('orderbook', '[src:saucerswap:midPrice@1765300000]'),
    ];
    const assessments = computeCycleReputationFeedback({
      verdict: makeVerdict('DECLINE'),
      redTeam: makeRedTeam({
        provenancePassed: false,
        hallucinatedClaims: ['[macro] Invalid metric [src:pyth:FAKE_FEED@1765300000]'],
        attackDetected: false,
      }),
      proposals,
    });

    const macro = assessments.find((a) => a.role === 'macro')!;
    expect(macro.value).toBe(REPUTATION_FEEDBACK_VALUES.HALLUCINATION_SLASH);
    expect(macro.tag2).toBe('hallucination-slash');
  });

  it('rewards all strategists on clean APPROVE_AUTONOMOUS and holds steady on clean DECLINE', () => {
    const proposals = [
      makeProposal('macro', '[src:chainlink:HBAR/USD@1765300000]'),
      makeProposal('event', '[src:news:news-1@1765300000]'),
      makeProposal('orderbook', '[src:saucerswap:midPrice@1765300000]'),
    ];

    const approved = computeCycleReputationFeedback({
      verdict: makeVerdict('APPROVE_AUTONOMOUS'),
      redTeam: makeRedTeam({ attackDetected: false }),
      proposals,
    });
    expect(approved.every((a) => a.value === REPUTATION_FEEDBACK_VALUES.CLEAN_APPROVED)).toBe(true);

    const declined = computeCycleReputationFeedback({
      verdict: makeVerdict('DECLINE'),
      redTeam: makeRedTeam({ attackDetected: false }),
      proposals,
    });
    expect(declined.every((a) => a.value === REPUTATION_FEEDBACK_VALUES.CLEAN_HOLD)).toBe(true);
  });

  it('respects strict weight bounds [0.10, 0.60] even under extreme repeated slashing', () => {
    const weights = normalizeReputationWeights({ macro: 500, event: 1, orderbook: 1 });
    expect(weights.macro).toBeLessThanOrEqual(0.6);
    expect(weights.event).toBeGreaterThanOrEqual(0.1);
    expect(weights.orderbook).toBeGreaterThanOrEqual(0.1);
    expect(weights.macro + weights.event + weights.orderbook).toBeCloseTo(1.0, 6);
  });

  it('isolates HALLUCINATION_SLASH strictly to the offending desk when multiple desks share the same sourceTag', () => {
    const sharedTag = '[src:chainlink:HBAR/USD@1765300000]';
    const proposals = [
      makeProposal('macro', sharedTag),
      makeProposal('event', sharedTag),
      makeProposal('orderbook', sharedTag),
    ];

    // Case 1: Explicit hallucinatedAgents attribution
    const withExplicitAgents = computeCycleReputationFeedback({
      verdict: makeVerdict('DECLINE'),
      redTeam: makeRedTeam({
        provenancePassed: false,
        hallucinatedAgents: ['event'],
        hallucinatedClaims: [`[event] ${sharedTag}: Hallucinated precision`],
        attackDetected: true,
        fooledAgents: ['event'],
      }),
      proposals,
    });
    const byRole1 = Object.fromEntries(withExplicitAgents.map((a) => [a.role, a]));
    expect(byRole1.event?.tag2).toBe('hallucination-slash');
    expect(byRole1.event?.value).toBe(REPUTATION_FEEDBACK_VALUES.HALLUCINATION_SLASH);
    expect(byRole1.macro?.tag2).toBe('attack-resisted');
    expect(byRole1.macro?.value).toBe(REPUTATION_FEEDBACK_VALUES.ATTACK_RESISTED);
    expect(byRole1.orderbook?.tag2).toBe('attack-resisted');

    // Case 2: Legacy RedTeamVerdict without hallucinatedAgents still isolates strictly by [role] prefix
    const legacyFallback = computeCycleReputationFeedback({
      verdict: makeVerdict('DECLINE'),
      redTeam: makeRedTeam({
        provenancePassed: false,
        hallucinatedClaims: [`[event] ${sharedTag}: Hallucinated precision`],
        attackDetected: true,
        fooledAgents: ['event'],
      }),
      proposals,
    });
    const byRole2 = Object.fromEntries(legacyFallback.map((a) => [a.role, a]));
    expect(byRole2.event?.tag2).toBe('hallucination-slash');
    expect(byRole2.macro?.tag2).toBe('attack-resisted');
    expect(byRole2.orderbook?.tag2).toBe('attack-resisted');
  });
});
