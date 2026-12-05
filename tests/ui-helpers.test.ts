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
  MarketSnapshot,
} from '@/lib/dashboard-types';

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
