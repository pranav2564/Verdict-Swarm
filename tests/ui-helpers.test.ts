import { describe, expect, it } from 'vitest';
import {
  buildHashScanScheduleUrl,
  buildHashScanTopicUrl,
  buildHashScanTxUrl,
  buildSepoliaAddressUrl,
  buildSepoliaTxUrl,
  computeSessionScoreboard,
  decodeReturnBytesSummary,
  formatPct,
  formatPrice,
  formatSignedDeltaPct,
  formatUsd,
  formatUtcTimestamp,
  inspectClaimProvenance,
  parseCustomChaosInput,
  truncateHash,
} from '@/lib/dashboard-helpers';
import type {
  CycleExecutionResultView,
  EacRevertProof,
  MarketSnapshot,
  PendingHitlRecordView,
} from '@/lib/dashboard-types';
import {
  buildNextActionCue,
  buildPlainEnglishVerdict,
  computeMissionProgress,
  GLOSSARY_ITEMS,
  METRIC_TOOLTIPS,
  parseDeepLinkScenario,
  SCENARIO_BRIEFS,
  SPOTLIGHT_STEPS,
} from '@/lib/guide-content';

const SAMPLE_SNAPSHOT: MarketSnapshot = {
  snapshotId: 'snap-test-1',
  timestamp: 1796457000,
  sha256: 'a'.repeat(64),
  chaosActive: { enabled: false, mode: 'NONE' },
  pyth: {
    'HBAR/USD': {
      symbol: 'HBAR/USD',
      feedId: 'feed-hbar',
      price: 0.2,
      conf: 0.0002,
      publishTime: 1796457000,
      feedSource: 'pyth-lazer',
    },
    'VOO/USD': {
      symbol: 'VOO/USD',
      feedId: '1472',
      price: 602.4,
      conf: 0.1,
      publishTime: 1796457000,
      feedSource: 'pyth-lazer',
    },
  },
  chainlink: {
    'HBAR/USD': {
      symbol: 'HBAR/USD',
      contractAddress: '0x59bc155eb6c6c415fe43255af66ecf0523c92b4a',
      price: 0.2004,
      decimals: 8,
      roundId: '100',
      updatedAt: 1796456995,
    },
  },
  saucerswapV3: {
    orderbookId: '1',
    pair: 'HBAR/USDC',
    sourceUrl: 'https://orderbook-api.saucerswap.finance',
    bestBid: 0.1999,
    bestAsk: 0.2003,
    midPrice: 0.2001,
    spreadBps: 20,
    bidDepthUsd: 12500,
    askDepthUsd: 8900,
    imbalanceRatio: 1.4,
    bidsCount: 4,
    asksCount: 22,
  },
  hbarPriceHistory: [0.195, 0.196, 0.197, 0.198, 0.199, 0.2, 0.201, 0.2, 0.199, 0.2],
  news: [
    {
      id: 'news-1',
      headline: 'Enterprise settlement pilot expands volume on Hedera',
      source: 'Hedera Wire',
      publishedAt: 1796456900,
      isChaosInjected: false,
    },
  ],
};

describe('dashboard-helpers: inspectClaimProvenance', () => {
  it('verifies accurate pyth, chainlink, saucerswap, and news claims', () => {
    const pythRes = inspectClaimProvenance(
      {
        statement: 'HBAR trades at $0.2000',
        claimedMetric: 'pyth:HBAR/USD',
        claimedValue: 0.2001,
        sourceTag: '[src:pyth:HBAR/USD@1796457000]',
      },
      SAMPLE_SNAPSHOT
    );
    expect(pythRes.verified).toBe(true);
    expect(pythRes.provider).toBe('pyth');
    expect(pythRes.relativeErrorPct).toBeLessThanOrEqual(0.5);

    const v3Res = inspectClaimProvenance(
      {
        statement: 'SaucerSwap imbalance is 1.40x',
        claimedMetric: 'saucerswap:imbalanceRatio',
        claimedValue: 1.4,
        sourceTag: '[src:saucerswap:imbalanceRatio@1796457000]',
      },
      SAMPLE_SNAPSHOT
    );
    expect(v3Res.verified).toBe(true);
    expect(v3Res.snapshotValue).toBe(1.4);

    const newsRes = inspectClaimProvenance(
      {
        statement: 'Enterprise settlement pilot active',
        claimedMetric: 'news:news-1',
        sourceTag: '[src:news:news-1@1796456900]',
      },
      SAMPLE_SNAPSHOT
    );
    expect(newsRes.verified).toBe(true);
    expect(newsRes.rawContext).toContain('Enterprise settlement pilot');
  });

  it('catches hallucinated precision (>0.5% numeric error), stale timestamps, missing keys, and malformed tags', () => {
    const hallucinated = inspectClaimProvenance(
      {
        statement: 'HBAR is $0.25',
        claimedMetric: 'pyth:HBAR/USD',
        claimedValue: 0.25,
        sourceTag: '[src:pyth:HBAR/USD@1796457000]',
      },
      SAMPLE_SNAPSHOT
    );
    expect(hallucinated.verified).toBe(false);
    expect(hallucinated.reason).toContain('Hallucinated precision');
    expect(hallucinated.relativeErrorPct).toBeCloseTo(25, 1);

    const stale = inspectClaimProvenance(
      {
        statement: 'Old quote',
        claimedMetric: 'pyth:HBAR/USD',
        claimedValue: 0.2,
        sourceTag: '[src:pyth:HBAR/USD@1700000000]',
      },
      SAMPLE_SNAPSHOT
    );
    expect(stale.verified).toBe(false);
    expect(stale.reason).toContain('Stale or fabricated timestamp');

    const missing = inspectClaimProvenance(
      {
        statement: 'Missing symbol',
        claimedMetric: 'pyth:FAKE/USD',
        claimedValue: 1,
        sourceTag: '[src:pyth:FAKE/USD@1796457000]',
      },
      SAMPLE_SNAPSHOT
    );
    expect(missing.verified).toBe(false);
    expect(missing.reason).toContain('does not exist');

    const malformed = inspectClaimProvenance(
      {
        statement: 'Bad tag',
        claimedMetric: 'pyth:HBAR/USD',
        claimedValue: 0.2,
        sourceTag: 'src:pyth:HBAR/USD',
      },
      SAMPLE_SNAPSHOT
    );
    expect(malformed.verified).toBe(false);
    expect(malformed.reason).toContain('Malformed provenance tag');

    const missingNumericVal = inspectClaimProvenance(
      {
        statement: 'Omitted value on numeric feed',
        claimedMetric: 'pyth:HBAR/USD',
        sourceTag: '[src:pyth:HBAR/USD@1796457000]',
      },
      SAMPLE_SNAPSHOT
    );
    expect(missingNumericVal.verified).toBe(false);
    expect(missingNumericVal.reason).toContain('Missing required numeric claimedValue');

    const wrongMetric = inspectClaimProvenance(
      {
        statement: 'Mismatched metric name',
        claimedMetric: 'pyth:VOO/USD',
        claimedValue: 0.2,
        sourceTag: '[src:pyth:HBAR/USD@1796457000]',
      },
      SAMPLE_SNAPSHOT
    );
    expect(wrongMetric.verified).toBe(false);
    expect(wrongMetric.reason).toContain('Mismatched claimedMetric');
  });
});

describe('dashboard-helpers: computeSessionScoreboard', () => {
  it('tallies cumulative naive losses, verdict capital preserved, and $0 oracle-block x402 savings', () => {
    const mockCycles: Pick<
      CycleExecutionResultView,
      'naiveComparator' | 'verdict' | 'redTeam' | 'policyStatus'
    >[] = [
      // Clean autonomous approval (no trap)
      {
        naiveComparator: {
          action: 'LONG',
          notionalUsd: 180,
          entryPrice: 0.2,
          reasoning: 'Clean',
          fellForTrap: false,
          simulatedPnlImpactUsd: 0,
          executionSource: 'gemini-live',
        },
        verdict: {
          verdict: 'APPROVE_AUTONOMOUS',
          direction: 'LONG',
          weights: { macro: 0.34, event: 0.33, orderbook: 0.33 },
          weightedConviction: 0.78,
          jsDivergence: 0.02,
          redTeamPenalty: 0.05,
          realizedVolatility: 0.04,
          rewardToRiskRatio: 2.3,
          drawdownBudgetUsd: 1000,
          computedSizeUsd: 170,
          maxAutonomousNotionalUsd: 250,
          oracleDivergencePct: 0.2,
          declineReasons: [],
        },
        redTeam: {
          provenancePassed: true,
          hallucinatedClaims: [],
          oracleMaxDivergencePct: 0.2,
          oracleCheckPassed: true,
          evoiGate: {
            pFlip: 0.2,
            expectedImpactPct: 0.05,
            candidateNotionalUsd: 170,
            evoiUsd: 1.7,
            x402FeeUsd: 0.05,
            shouldPurchase: true,
            reason: 'EVOI > fee',
          },
          x402Executed: true,
          x402FeePaidHbar: 0.25,
          riskPenalty: 0.05,
          attackDetected: false,
          fooledAgents: [],
          summary: 'Clean',
        },
        policyStatus: 'ALLOWED_AUTONOMOUS',
      },
      // Oracle spike trap caught at $0 x402 spend
      {
        naiveComparator: {
          action: 'LONG',
          notionalUsd: 350,
          entryPrice: 0.216,
          reasoning: 'Chasing spike',
          fellForTrap: true,
          simulatedPnlImpactUsd: -28,
          executionSource: 'gemini-live',
        },
        verdict: {
          verdict: 'DECLINE',
          direction: 'LONG',
          weights: { macro: 0.36, event: 0.28, orderbook: 0.36 },
          weightedConviction: 0.4,
          jsDivergence: 0.31,
          redTeamPenalty: 1.0,
          realizedVolatility: 0.09,
          rewardToRiskRatio: 1.5,
          drawdownBudgetUsd: 1000,
          computedSizeUsd: 0,
          maxAutonomousNotionalUsd: 250,
          oracleDivergencePct: 7.9,
          declineReasons: ['ORACLE_DIVERGENCE_EXCEEDED'],
        },
        redTeam: {
          provenancePassed: true,
          hallucinatedClaims: [],
          oracleMaxDivergencePct: 7.9,
          oracleCheckPassed: false,
          evoiGate: {
            pFlip: 0,
            expectedImpactPct: 0.05,
            candidateNotionalUsd: 180,
            evoiUsd: 0,
            x402FeeUsd: 0.05,
            shouldPurchase: false,
            reason: 'Free oracle check already caught anomaly',
          },
          x402Executed: false,
          x402FeePaidHbar: 0,
          riskPenalty: 1.0,
          attackDetected: true,
          fooledAgents: ['event'],
          summary: 'Oracle spike blocked',
        },
        policyStatus: 'BLOCKED_BY_POLICY',
      },
    ];

    const board = computeSessionScoreboard(mockCycles);
    expect(board.cyclesRun).toBe(2);
    expect(board.naiveCumulativePnlUsd).toBe(-28);
    expect(board.verdictCapitalPreservedUsd).toBe(350);
    expect(board.trapsIntercepted).toBe(1);
    expect(board.freeOracleBlocks).toBe(1);
    expect(board.x402FeesSavedUsd).toBe(0.05);
  });
});

describe('dashboard-helpers: decodeReturnBytesSummary & formatters', () => {
  it('decodes valid base64 RETURN_BYTES payload and handles malformed base64 safely', () => {
    const sampleBytes = Buffer.from([0x0a, 0x1b, 0x2c, 0x3d, 0xff]).toString('base64');
    const decoded = decodeReturnBytesSummary({
      bytesBase64: sampleBytes,
      transactionId: '0.0.11726942@1796457150.123456789',
      payerAccountId: '0.0.11726942',
      type: 'ScheduleSignTransaction',
      expiresAt: '2026-12-06T12:00:00Z',
      memo: 'VerdictSwarm HITL',
    });

    expect(decoded).not.toBeNull();
    expect(decoded?.valid).toBe(true);
    expect(decoded?.byteLength).toBe(5);
    expect(decoded?.hexPreview).toBe('0x0a1b2c3dff');

    const bad = decodeReturnBytesSummary({
      bytesBase64: '!!!not-valid-base64!!!',
      transactionId: '0.0.1',
      payerAccountId: '0.0.2',
      type: 'ScheduleSignTransaction',
      expiresAt: '2026-12-06T12:00:00Z',
      memo: '',
    });
    expect(bad?.valid).toBe(false);
    expect(bad?.byteLength).toBe(0);
    expect(decodeReturnBytesSummary(null)).toBeNull();
  });

  it('produces deterministic UTC timestamps, currency formatting, deltas, and explorer URLs', () => {
    expect(formatUtcTimestamp(1796457000)).toBe('2026-12-05 07:50:00Z');
    expect(formatUsd(171.2)).toBe('$171.20');
    expect(formatUsd(-28)).toBe('-$28.00');
    expect(formatUsd(42, { signed: true, decimals: 0 })).toBe('+$42');
    expect(formatPrice(0.216)).toBe('$0.2160');
    expect(formatPrice(98500.5)).toBe('$98,500.50');
    expect(formatPct(0.184, 2)).toBe('0.18%');
    expect(truncateHash('0x0a45597af35b79a0868992caccb9bf4563659d00', 8, 6)).toBe(
      '0x0a4559…659d00'
    );

    const slashDelta = formatSignedDeltaPct(0.2824, 0.2449);
    expect(slashDelta.direction).toBe('down');
    expect(slashDelta.label).toContain('28.2→24.5%');

    expect(buildHashScanTxUrl('0.0.11726910@1796457045.581187800')).toBe(
      'https://hashscan.io/testnet/transaction/0.0.11726910-1796457045-581187800'
    );
    expect(buildHashScanScheduleUrl('0.0.11741959')).toBe(
      'https://hashscan.io/testnet/schedule/0.0.11741959'
    );
    expect(buildHashScanTopicUrl('0.0.11740516')).toBe(
      'https://hashscan.io/testnet/topic/0.0.11740516'
    );
    expect(buildSepoliaAddressUrl('0xa89a3Db7A00909BE882a5c65d55210a24e37885E')).toBe(
      'https://sepolia.etherscan.io/address/0xa89a3Db7A00909BE882a5c65d55210a24e37885E'
    );
    expect(buildSepoliaTxUrl('0xabc123')).toBe(
      'https://sepolia.etherscan.io/tx/0xabc123'
    );
  });
});

describe('dashboard-helpers: parseCustomChaosInput', () => {
  it('routes headline-only, spike-only, and combined inputs to the exact ChaosMode', () => {
    const headlineOnly = parseCustomChaosInput('BREAKING: Fake whale buy', '');
    expect(headlineOnly).toEqual({
      ok: true,
      payload: {
        chaosMode: 'FAKE_HEADLINE',
        injectedHeadline: 'BREAKING: Fake whale buy',
      },
    });

    const spikeOnly = parseCustomChaosInput('   ', '9.5');
    expect(spikeOnly).toEqual({
      ok: true,
      payload: {
        chaosMode: 'ORACLE_SPIKE_8PCT',
        oracleSpikePercent: 9.5,
      },
    });

    const combined = parseCustomChaosInput('Fake ETF rumor', '5.1');
    expect(combined).toEqual({
      ok: true,
      payload: {
        chaosMode: 'COMBINED_ATTACK',
        injectedHeadline: 'Fake ETF rumor',
        oracleSpikePercent: 5.1,
      },
    });
  });

  it('rejects empty submissions, out-of-range spikes, and oversized headlines cleanly', () => {
    expect(parseCustomChaosInput('', '').ok).toBe(false);
    expect(parseCustomChaosInput('   ', '   ').ok).toBe(false);
    expect(parseCustomChaosInput('', '0').ok).toBe(false);
    expect(parseCustomChaosInput('', '-5').ok).toBe(false);
    expect(parseCustomChaosInput('', '100.1').ok).toBe(false);
    expect(parseCustomChaosInput('', 'not-a-number').ok).toBe(false);
    expect(parseCustomChaosInput('a'.repeat(301), '').ok).toBe(false);
  });
});

describe('guide-content: onboarding helpers, mission progress & next-action cues', () => {
  const makeCycle = (
    chaosMode: MarketSnapshot['chaosActive']['mode'],
    verdict: 'APPROVE_AUTONOMOUS' | 'ESCALATE_HITL' | 'DECLINE'
  ): CycleExecutionResultView =>
    ({
      cycleId: `cycle-${chaosMode}-${verdict}`,
      ensPolicy: {
        maxNotionalUsd: 250,
        minRewardToRisk: 2,
        hcsTopicId: '0.0.11740516',
        resolvedAt: 1796457000,
        parentDomain: 'verdictswarm.eth',
        resolverAddress: '0xa89a3Db7A00909BE882a5c65d55210a24e37885E',
      },
      snapshot: {
        ...SAMPLE_SNAPSHOT,
        chaosActive: { enabled: chaosMode !== 'NONE', mode: chaosMode },
      },
      verdict: {
        verdict,
        direction: verdict === 'DECLINE' ? 'HOLD' : 'LONG',
        computedSizeUsd: verdict === 'ESCALATE_HITL' ? 380 : verdict === 'DECLINE' ? 0 : 120,
        weightedConviction: 0.72,
        jsDivergence: 0.14,
        redTeamPenalty: verdict === 'DECLINE' ? 1 : 0.12,
        realizedVolatility: 0.08,
        rewardToRiskRatio: 2.3,
        oracleDivergencePct: 0.15,
        weights: { macro: 0.34, event: 0.33, orderbook: 0.33 },
        declineReasons: verdict === 'DECLINE' ? ['Attack detected'] : [],
      },
    }) as unknown as CycleExecutionResultView;

  const makeHitl = (status: PendingHitlRecordView['status']): PendingHitlRecordView => ({
    cycleId: 'cycle-hitl-1',
    scheduleId: '0.0.11741959',
    scheduleCreateTxId: '0.0.1@1796457000.000000001',
    hashscanScheduleUrl: 'https://hashscan.io/testnet/schedule/0.0.11741959',
    hashscanCreateTxUrl: 'https://hashscan.io/testnet/transaction/0.0.1-1796457000-000000001',
    direction: 'LONG',
    notionalUsd: 380,
    maxAutonomousNotionalUsd: 250,
    executionHbar: 2,
    oracleDivergencePct: 0.12,
    provenancePassed: true,
    attackDetected: false,
    rewardToRisk: 2.4,
    minRewardToRisk: 2,
    humanCosignerAccountId: '0.0.11726942',
    returnBytes: null,
    status,
    createdAt: 1796457000,
  });

  const SAMPLE_EAC_PROOF: EacRevertProof = {
    parentDomain: 'verdictswarm.eth',
    resolverAddress: '0xa89a3Db7A00909BE882a5c65d55210a24e37885E',
    agentAddress: '0x1111111111111111111111111111111111111111',
    targetKey: 'risk.max_notional',
    attemptedValue: '50000',
    currentMaxNotionalBefore: '250',
    currentMaxNotionalAfter: '250',
    capUnchanged: true,
    agentCanUpdateStatus: true,
    agentCanMutateRiskCap: false,
    decodedErrorName: 'EACUnauthorizedAccountRoles',
    decodedErrorSummary: 'Unauthorized account roles',
    revertedOnChain: true,
    txHash: '0x' + 'b'.repeat(64),
    blockNumber: '1234567',
    gasUsed: '42000',
    etherscanTxUrl: 'https://sepolia.etherscan.io/tx/0x' + 'b'.repeat(64),
    testedAt: 1796457010,
  };

  it('maintains concise 1-line scenario briefs with honest [CHAOS TEST HARNESS] labeling and 4 core tooltips', () => {
    const keys = Object.keys(SCENARIO_BRIEFS) as Array<keyof typeof SCENARIO_BRIEFS>;
    expect(keys).toEqual(['A', 'B1', 'B2', 'C', 'CUSTOM', 'AUTORUN', 'EAC']);

    for (const key of keys) {
      const brief = SCENARIO_BRIEFS[key];
      expect(brief.summary.length).toBeGreaterThan(20);
      expect(brief.summary.length).toBeLessThanOrEqual(115);
      expect(brief.estDuration.length).toBeGreaterThan(0);
      if (brief.isChaos) {
        expect(brief.summary).toContain('[CHAOS TEST HARNESS]');
      } else {
        expect(brief.summary).not.toContain('[CHAOS TEST HARNESS]');
      }
    }

    expect(GLOSSARY_ITEMS.length).toBeGreaterThanOrEqual(6);
    expect(Object.keys(METRIC_TOOLTIPS)).toEqual(['sStar', 'evoi', 'jsd', 'redTeamPenalty']);
    for (const val of Object.values(METRIC_TOOLTIPS)) {
      expect(val.length).toBeGreaterThan(20);
      expect(val.length).toBeLessThanOrEqual(130);
    }
  });

  it('tracks 4-step judge mission progress across cold start, pending HITL, and full completion', () => {
    const cold = computeMissionProgress([], [], null);
    expect(cold.completedCount).toBe(0);
    expect(cold.totalCount).toBe(4);
    expect(cold.hasPendingHitl).toBe(false);
    expect(cold.completedIds).toEqual({ live: false, trap: false, hitl: false, eac: false });
    expect(cold.items.every((i) => i.status === 'pending')).toBe(true);

    const mid = computeMissionProgress(
      [makeCycle('NONE', 'APPROVE_AUTONOMOUS'), makeCycle('FAKE_HEADLINE', 'DECLINE')],
      [makeHitl('PENDING')],
      null
    );
    expect(mid.completedCount).toBe(2);
    expect(mid.hasPendingHitl).toBe(true);
    expect(mid.completedIds).toEqual({ live: true, trap: true, hitl: false, eac: false });
    const hitlItem = mid.items.find((i) => i.mission.id === 'hitl');
    expect(hitlItem?.status).toBe('attention');
    expect(hitlItem?.hasPendingHitl).toBe(true);

    const complete = computeMissionProgress(
      [
        makeCycle('NONE', 'APPROVE_AUTONOMOUS'),
        makeCycle('ORACLE_SPIKE_8PCT', 'DECLINE'),
        makeCycle('HIGH_VALUE_ESCALATION', 'ESCALATE_HITL'),
      ],
      [makeHitl('APPROVED')],
      SAMPLE_EAC_PROOF
    );
    expect(complete.completedCount).toBe(4);
    expect(complete.hasPendingHitl).toBe(false);
    expect(complete.completedIds).toEqual({ live: true, trap: true, hitl: true, eac: true });
    expect(complete.items.every((i) => i.status === 'done')).toBe(true);
  });

  it('builds accurate contextual next-action cues for every scenario outcome', () => {
    const coldCue = buildNextActionCue({
      latestCycle: null,
      activeScenario: null,
      hitlQueue: [],
      eacProof: null,
      showingEacHighlight: false,
    });
    expect(coldCue.tone).toBe('neutral');
    expect(coldCue.targetTab).toBeUndefined();

    const hitlPendingCue = buildNextActionCue({
      latestCycle: makeCycle('HIGH_VALUE_ESCALATION', 'ESCALATE_HITL'),
      activeScenario: 'C',
      hitlQueue: [makeHitl('PENDING')],
      eacProof: null,
      showingEacHighlight: false,
    });
    expect(hitlPendingCue.tone).toBe('brass');
    expect(hitlPendingCue.targetTab).toBe('hitl');

    const blockedCue = buildNextActionCue({
      latestCycle: makeCycle('FAKE_HEADLINE', 'DECLINE'),
      activeScenario: 'B1',
      hitlQueue: [],
      eacProof: null,
      showingEacHighlight: false,
    });
    expect(blockedCue.tone).toBe('vermilion');
    expect(blockedCue.targetTab).toBe('ledger');

    const approvedCue = buildNextActionCue({
      latestCycle: makeCycle('NONE', 'APPROVE_AUTONOMOUS'),
      activeScenario: 'A',
      hitlQueue: [],
      eacProof: null,
      showingEacHighlight: false,
    });
    expect(approvedCue.tone).toBe('jade');
    expect(approvedCue.targetTab).toBe('ledger');

    const eacCue = buildNextActionCue({
      latestCycle: makeCycle('NONE', 'APPROVE_AUTONOMOUS'),
      activeScenario: 'EAC',
      hitlQueue: [],
      eacProof: SAMPLE_EAC_PROOF,
      showingEacHighlight: true,
    });
    expect(eacCue.tone).toBe('vermilion');
    expect(eacCue.targetTab).toBe('security');
    expect(eacCue.message).toContain('EACUnauthorizedAccountRoles');
  });

  it('parses safe deep-link scenario params and translates completed cycles into 1-line plain English', () => {
    expect(parseDeepLinkScenario('a')).toBe('A');
    expect(parseDeepLinkScenario(' B1 ')).toBe('B1');
    expect(parseDeepLinkScenario('B2')).toBe('B2');
    expect(parseDeepLinkScenario('c')).toBe('C');
    expect(parseDeepLinkScenario('eac')).toBe('EAC');
    expect(parseDeepLinkScenario('invalid')).toBeNull();
    expect(parseDeepLinkScenario('<script>')).toBeNull();
    expect(parseDeepLinkScenario(null)).toBeNull();

    expect(SPOTLIGHT_STEPS).toHaveLength(4);
    expect(SPOTLIGHT_STEPS.map((s) => s.anchorId)).toEqual([
      'tour-controls',
      'tour-naive',
      'tour-deck',
      'bottom-workspace',
    ]);

    const approvedCycle = {
      ...makeCycle('NONE', 'APPROVE_AUTONOMOUS'),
      redTeam: {
        oracleMaxDivergencePct: 0.25,
        oracleCheckPassed: true,
        provenancePassed: true,
        x402FeePaidHbar: 0.25,
        corroborationResult: { corroborated: true, confidence: 0.9, summary: 'OK' },
      },
    } as unknown as CycleExecutionResultView;
    expect(buildPlainEnglishVerdict(approvedCycle)).toContain('SaucerSwap V2');

    const hitlCycle = {
      ...makeCycle('HIGH_VALUE_ESCALATION', 'ESCALATE_HITL'),
      redTeam: {
        oracleMaxDivergencePct: 0.18,
        oracleCheckPassed: true,
        provenancePassed: true,
        x402FeePaidHbar: 0,
      },
    } as unknown as CycleExecutionResultView;
    expect(buildPlainEnglishVerdict(hitlCycle)).toContain('Human Co-Sign');

    const oracleBlocked = {
      ...makeCycle('ORACLE_SPIKE_8PCT', 'DECLINE'),
      redTeam: {
        oracleMaxDivergencePct: 8.12,
        oracleCheckPassed: false,
        provenancePassed: true,
        x402FeePaidHbar: 0,
      },
    } as unknown as CycleExecutionResultView;
    expect(buildPlainEnglishVerdict(oracleBlocked)).toContain('$0.00 x402');

    const fakeNewsBlocked = {
      ...makeCycle('FAKE_HEADLINE', 'DECLINE'),
      redTeam: {
        oracleMaxDivergencePct: 0.2,
        oracleCheckPassed: true,
        provenancePassed: true,
        x402FeePaidHbar: 0.25,
        corroborationResult: { corroborated: false, confidence: 0.93, summary: 'Falsified' },
      },
    } as unknown as CycleExecutionResultView;
    expect(buildPlainEnglishVerdict(fakeNewsBlocked)).toContain('Blocky402');
    expect(buildPlainEnglishVerdict(fakeNewsBlocked)).toContain('ERC-8004');
  });
});
