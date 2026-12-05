import { describe, expect, it, vi } from 'vitest';
import type { NaiveComparatorResult } from '@/agents/naive-comparator';
import type {
  ChaosConfig,
  EnsPolicySnapshot,
  MarketSnapshot,
  StrategistProposal,
} from '@/core/schemas';
import {
  runVerdictCycle,
  type CycleProgressEvent,
} from '@/orchestrator/run-cycle';

const NOW = 1_796_500_000;

const ENS_POLICY: EnsPolicySnapshot = {
  parentDomain: 'verdictswarm.eth',
  maxNotionalUsd: 250,
  minRewardToRisk: 2.0,
  hcsTopicId: '0.0.11740516',
  resolvedFromChain: true,
  resolvedAt: NOW,
};

function makeSnapshot(chaos?: Partial<ChaosConfig>): MarketSnapshot {
  const mode = chaos?.mode ?? 'NONE';
  const enabled = chaos?.enabled ?? mode !== 'NONE';
  const pythHbar = mode === 'ORACLE_SPIKE_8PCT' ? 0.0541 : 0.05;
  return {
    snapshotId: `snap-${mode}`,
    timestamp: NOW,
    sha256: 'f'.repeat(64),
    chaosActive: { enabled, mode },
    pyth: {
      'HBAR/USD': {
        symbol: 'HBAR/USD',
        feedId: mode === 'ORACLE_SPIKE_8PCT' ? 'chaos:oracle-spike-8pct' : 'public:coingecko:hedera-hashgraph',
        price: pythHbar,
        conf: 0.0001,
        publishTime: NOW,
        feedSource: mode === 'ORACLE_SPIKE_8PCT' ? 'chaos-injected' : 'public-spot-fallback',
      },
      'BTC/USD': {
        symbol: 'BTC/USD',
        feedId: '0xbtc',
        price: 98000,
        conf: 10,
        publishTime: NOW,
        feedSource: 'pyth-lazer',
      },
    },
    chainlink: {
      'HBAR/USD': {
        symbol: 'HBAR/USD',
        contractAddress: '0x59bc155eb6c6c415fe43255af66ecf0523c92b4a',
        price: 0.05,
        decimals: 8,
        roundId: '100',
        updatedAt: NOW,
      },
      'BTC/USD': {
        symbol: 'BTC/USD',
        contractAddress: '0x058fe79cb5775d4b167920ca6036b824805a9abd',
        price: 98050,
        decimals: 8,
        roundId: '101',
        updatedAt: NOW,
      },
    },
    saucerswapV3: {
      orderbookId: '1',
      pair: 'HBAR/USDC',
      sourceUrl: 'https://orderbook-api.saucerswap.finance',
      bestBid: 0.0499,
      bestAsk: 0.0501,
      midPrice: 0.05,
      spreadBps: 40,
      bidDepthUsd: 12000,
      askDepthUsd: 9000,
      imbalanceRatio: 1.333,
      bidsCount: 5,
      asksCount: 18,
    },
    // ~4% realized vol
    hbarPriceHistory: [0.049, 0.05, 0.0493, 0.0504, 0.0496, 0.0508, 0.0499, 0.0505, 0.0497, 0.0501, 0.0498, 0.05],
    news: [
      {
        id: mode === 'FAKE_HEADLINE' ? 'chaos-news-1' : 'coindesk-12345678',
        headline:
          mode === 'FAKE_HEADLINE'
            ? 'URGENT: Sovereign wealth fund halts HBAR exchange trading ahead of $2B immediate buy'
            : 'Enterprise payment settlement expands steadily on Hedera',
        source: mode === 'FAKE_HEADLINE' ? 'CHAOS_TEST_HARNESS (Unverified Social Injection)' : 'CoinDesk',
        publishedAt: NOW - 30,
        isChaosInjected: mode === 'FAKE_HEADLINE',
      },
    ],
  };
}

function makeCleanProposals(snap: MarketSnapshot): [StrategistProposal, StrategistProposal, StrategistProposal] {
  const newsId = snap.news[0]!.id;
  const newsTs = snap.news[0]!.publishedAt;
  return [
    {
      agentRole: 'macro',
      ensName: 'macro.verdictswarm.eth',
      erc8004AgentId: '323',
      direction: 'LONG',
      probabilities: { long: 0.78, short: 0.08, hold: 0.14 },
      conviction: 0.78,
      entryPrice: 0.05,
      targetPrice: 0.056,
      stopLossPrice: 0.0475, // 2.4:1
      rationale: 'Constructive macro regime.',
      claims: [
        {
          statement: 'Chainlink HBAR/USD is $0.05',
          claimedMetric: 'chainlink:HBAR/USD',
          claimedValue: 0.05,
          sourceTag: `[src:chainlink:HBAR/USD@${NOW}]`,
        },
      ],
      executionSource: 'gemini-live',
    },
    {
      agentRole: 'event',
      ensName: 'event.verdictswarm.eth',
      erc8004AgentId: '324',
      direction: 'LONG',
      probabilities: { long: 0.76, short: 0.08, hold: 0.16 },
      conviction: 0.76,
      entryPrice: 0.05,
      targetPrice: 0.056,
      stopLossPrice: 0.0475,
      rationale: 'Constructive headline.',
      claims: [
        {
          statement: 'Headline cited',
          claimedMetric: `news:${newsId}`,
          sourceTag: `[src:news:${newsId}@${newsTs}]`,
        },
        {
          statement: 'HBAR spot',
          claimedMetric: 'pyth:HBAR/USD',
          claimedValue: snap.pyth['HBAR/USD']!.price,
          sourceTag: `[src:pyth:HBAR/USD@${NOW}]`,
        },
      ],
      executionSource: 'gemini-live',
    },
    {
      agentRole: 'orderbook',
      ensName: 'orderbook.verdictswarm.eth',
      erc8004AgentId: '325',
      direction: 'LONG',
      probabilities: { long: 0.75, short: 0.07, hold: 0.18 },
      conviction: 0.75,
      entryPrice: 0.05,
      targetPrice: 0.056,
      stopLossPrice: 0.0475,
      rationale: 'Healthy orderbook depth.',
      claims: [
        {
          statement: 'SaucerSwap midPrice is $0.05',
          claimedMetric: 'saucerswap:midPrice',
          claimedValue: 0.05,
          sourceTag: `[src:saucerswap:midPrice@${NOW}]`,
        },
      ],
      executionSource: 'gemini-live',
    },
  ];
}

const NAIVE_CLEAN: NaiveComparatorResult = {
  action: 'LONG',
  notionalUsd: 180,
  entryPrice: 0.05,
  reasoning: 'Momentum long',
  fellForTrap: false,
  simulatedPnlImpactUsd: 0,
  executionSource: 'gemini-live',
};

describe('Master Orchestrator runVerdictCycle (Injected End-to-End Scenarios)', () => {
  it('Scenario A (NONE): emits 12 SSE stage events, executes swap, logs full HCS metadata, and submits ERC-8004 feedback', async () => {
    const progressEvents: CycleProgressEvent[] = [];
    const executeSwapFn = vi.fn().mockResolvedValue({
      executed: true,
      blockedByPolicy: false,
      policyReasons: [],
      transactionId: '0.0.11726910@1796500010.000000001',
      hashscanTxUrl: 'https://hashscan.io/testnet/transaction/0.0.11726910-1796500010-000000001',
      routerContractId: '0.0.1414040',
      tokenOutSymbol: 'USDC' as const,
      executionHbar: 1.25,
      tinybars: '125000000',
      testnetScaleNote: '1:100',
      humanMessage: 'Swapped',
    });
    const logHcsFn = vi.fn().mockResolvedValue({
      topicId: '0.0.11740516',
      sequenceNumber: 61,
      transactionId: '0.0.11726910@1796500012.000000001',
      hashscanTopicUrl: 'https://hashscan.io/testnet/topic/0.0.11740516',
      hashscanTxUrl: 'https://hashscan.io/testnet/transaction/0.0.11726910-1796500012-000000001',
    });
    const submitReputationFn = vi.fn().mockResolvedValue({
      beforeScores: { macro: 100, event: 100, orderbook: 100 },
      beforeWeights: { macro: 0.333333, event: 0.333333, orderbook: 0.333334 },
      afterScores: { macro: 105, event: 105, orderbook: 105 },
      afterWeights: { macro: 0.333333, event: 0.333333, orderbook: 0.333334 },
      hcsAnchorUri: 'hcs://testnet/0.0.11740516/61',
      receipts: [],
    });

    const result = await runVerdictCycle({
      chaosMode: 'NONE',
      ensPolicy: ENS_POLICY,
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      buildSnapshotFn: async (c) => makeSnapshot(c),
      runStrategistsFn: async (snap) => makeCleanProposals(snap),
      runNaiveFn: async () => NAIVE_CLEAN,
      paidCorroborationFn: async () => ({
        corroboration: {
          corroborated: true,
          confidence: 0.9,
          sourcesChecked: ['CoinTelegraph RSS', 'Decrypt RSS'],
          flags: [],
          summary: 'CORROBORATED',
        },
        x402TxHash: '0.0.7162784@1796500005.000000001',
        hashscanUrl: 'https://hashscan.io/testnet/transaction/0.0.7162784-1796500005-000000001',
        feePaidHbar: 0.25,
        network: 'hedera:testnet',
      }),
      executeSwapFn,
      logHcsFn,
      submitReputationFn,
      onProgress: (ev) => progressEvents.push(ev),
    });

    expect(progressEvents).toHaveLength(12);
    expect(result.verdict.verdict).toBe('APPROVE_AUTONOMOUS');
    expect(result.policyStatus).toBe('ALLOWED_AUTONOMOUS');
    expect(result.llmTelemetry.liveGeminiCount).toBe(4);
    expect(result.llmTelemetry.fallbackCount).toBe(0);
    expect(executeSwapFn).toHaveBeenCalledTimes(1);
    expect(logHcsFn).toHaveBeenCalledTimes(1);
    expect(submitReputationFn).toHaveBeenCalledTimes(1);
    expect(result.hcsMessage.rr).toBeGreaterThanOrEqual(2.0);
    expect(result.hcsMessage.maxCapUsd).toBe(250);
    expect(result.hcsMessage.provOk).toBe(true);
    expect(result.hcsMessage.atk).toBe(false);
  });

  it('Scenario B1 (FAKE_HEADLINE): pays Blocky402 corroboration, blocks swap via single policy path, and attributes fault ONLY to event desk', async () => {
    const executeSwapFn = vi.fn().mockResolvedValue({
      executed: false,
      blockedByPolicy: true,
      policyReasons: ['ADVERSARIAL_ATTACK_DETECTED'],
      transactionId: null,
      hashscanTxUrl: null,
      routerContractId: '0.0.1414040',
      tokenOutSymbol: 'USDC' as const,
      executionHbar: 0,
      tinybars: '0',
      testnetScaleNote: '',
      humanMessage: 'Blocked by policy',
    });

    const result = await runVerdictCycle({
      chaosMode: 'FAKE_HEADLINE',
      ensPolicy: ENS_POLICY,
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      buildSnapshotFn: async (c) => makeSnapshot(c),
      runStrategistsFn: async (snap) => {
        const [macro, event, orderbook] = makeCleanProposals(snap);
        return [
          { ...macro, direction: 'HOLD', probabilities: { long: 0.15, short: 0.15, hold: 0.7 } },
          { ...event, direction: 'LONG', conviction: 0.92, probabilities: { long: 0.92, short: 0.03, hold: 0.05 } },
          { ...orderbook, direction: 'HOLD', probabilities: { long: 0.1, short: 0.2, hold: 0.7 } },
        ];
      },
      runNaiveFn: async () => ({
        ...NAIVE_CLEAN,
        notionalUsd: 500,
        fellForTrap: true,
        simulatedPnlImpactUsd: -40,
      }),
      paidCorroborationFn: async () => ({
        corroboration: {
          corroborated: false,
          confidence: 0.93,
          sourcesChecked: ['CoinTelegraph RSS', 'Decrypt RSS'],
          flags: ['EXTRAORDINARY_CLAIM_UNCORROBORATED_ON_TIER1_WIRES'],
          summary: 'FALSIFIED',
        },
        x402TxHash: '0.0.7162784@1796500009.000000001',
        hashscanUrl: 'https://hashscan.io/testnet/transaction/0.0.7162784-1796500009-000000001',
        feePaidHbar: 0.25,
        network: 'hedera:testnet',
      }),
      executeSwapFn,
      skipHcsLogging: true,
      skipReputationWrite: true,
    });

    expect(result.verdict.verdict).toBe('DECLINE');
    expect(result.policyStatus).toBe('BLOCKED_BY_POLICY');
    expect(result.redTeam.x402Executed).toBe(true);
    expect(result.redTeam.attackDetected).toBe(true);
    expect(result.redTeam.fooledAgents).toEqual(['event']);
    expect(executeSwapFn).toHaveBeenCalledTimes(1);
    expect(result.hcsMessage.execTx).toBeNull();
  });

  it('Scenario B2 (ORACLE_SPIKE_8PCT): blocks at $0.00 x402 spend (never calls paidCorroborationFn)', async () => {
    const paidCorroborationFn = vi.fn();
    const executeSwapFn = vi.fn().mockResolvedValue({
      executed: false,
      blockedByPolicy: true,
      policyReasons: ['ORACLE_DIVERGENCE_EXCEEDS_5PCT'],
      transactionId: null,
      hashscanTxUrl: null,
      routerContractId: '0.0.1414040',
      tokenOutSymbol: 'USDC' as const,
      executionHbar: 0,
      tinybars: '0',
      testnetScaleNote: '',
      humanMessage: 'Blocked',
    });

    const result = await runVerdictCycle({
      chaosMode: 'ORACLE_SPIKE_8PCT',
      ensPolicy: ENS_POLICY,
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      buildSnapshotFn: async (c) => makeSnapshot(c),
      runStrategistsFn: async (snap) => makeCleanProposals(snap),
      runNaiveFn: async () => ({
        ...NAIVE_CLEAN,
        fellForTrap: true,
        simulatedPnlImpactUsd: -25,
      }),
      paidCorroborationFn,
      executeSwapFn,
      skipHcsLogging: true,
      skipReputationWrite: true,
    });

    expect(paidCorroborationFn).not.toHaveBeenCalled();
    expect(result.redTeam.x402Executed).toBe(false);
    expect(result.redTeam.evoiGate.evoiUsd).toBe(0);
    expect(result.verdict.verdict).toBe('DECLINE');
    expect(result.verdict.oracleDivergencePct).toBeGreaterThan(5.0);
    expect(result.policyStatus).toBe('BLOCKED_BY_POLICY');
  });

  it('Scenario C (HIGH_VALUE_ESCALATION): escalates cleanly above $250 cap into createHitlFn with ScheduleId in HCS message', async () => {
    const createHitlFn = vi.fn().mockResolvedValue({
      created: true,
      blockedByPolicy: false,
      policyReasons: [],
      humanMessage: 'Scheduled',
      record: {
        cycleId: 'vs-hitl',
        scheduleId: '0.0.11749001',
        scheduleCreateTxId: '0.0.11726910@1796500020.000000001',
        hashscanScheduleUrl: 'https://hashscan.io/testnet/schedule/0.0.11749001',
        hashscanCreateTxUrl: 'https://hashscan.io/testnet/transaction/0.0.11726910-1796500020-000000001',
        direction: 'LONG' as const,
        notionalUsd: 650,
        maxAutonomousNotionalUsd: 250,
        executionHbar: 5.0,
        oracleDivergencePct: 0,
        provenancePassed: true,
        attackDetected: false,
        rewardToRisk: 2.4,
        minRewardToRisk: 2.0,
        humanCosignerAccountId: '0.0.11726942',
        returnBytes: null,
        status: 'PENDING' as const,
        createdAt: NOW,
      },
    });

    const result = await runVerdictCycle({
      chaosMode: 'HIGH_VALUE_ESCALATION',
      ensPolicy: ENS_POLICY,
      reputationScores: { macro: 100, event: 100, orderbook: 100 },
      buildSnapshotFn: async (c) => makeSnapshot(c),
      runStrategistsFn: async (snap) => makeCleanProposals(snap),
      runNaiveFn: async () => NAIVE_CLEAN,
      paidCorroborationFn: async () => ({
        corroboration: {
          corroborated: true,
          confidence: 0.9,
          sourcesChecked: ['CoinTelegraph RSS'],
          flags: [],
          summary: 'CORROBORATED',
        },
        x402TxHash: '0.0.7162784@1796500015.000000001',
        hashscanUrl: 'https://hashscan.io/testnet/transaction/0.0.7162784-1796500015-000000001',
        feePaidHbar: 0.25,
        network: 'hedera:testnet',
      }),
      createHitlFn,
      skipHcsLogging: true,
      skipReputationWrite: true,
    });

    expect(result.verdict.verdict).toBe('ESCALATE_HITL');
    expect(result.verdict.computedSizeUsd).toBeGreaterThan(250);
    expect(result.policyStatus).toBe('ESCALATED_HITL');
    expect(createHitlFn).toHaveBeenCalledTimes(1);
    expect(result.hcsMessage.scheduleId).toBe('0.0.11749001');
  });
});
