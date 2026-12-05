import { describe, expect, it } from 'vitest';
import { RISK_DEFAULTS } from '@/core/constants';
import {
  HcsAuditMessageSchema,
  MarketSnapshotSchema,
  ProbabilityVectorSchema,
} from '@/core/schemas';

describe('Canonical core schema & risk invariant contracts', () => {
  it('enforces internally consistent RISK_DEFAULTS institutional safety bounds', () => {
    expect(RISK_DEFAULTS.MAX_ORACLE_DIVERGENCE_PCT).toBe(5.0);
    expect(RISK_DEFAULTS.MIN_AGENT_WEIGHT * 3).toBeLessThanOrEqual(1);
    expect(RISK_DEFAULTS.MAX_AGENT_WEIGHT * 3).toBeGreaterThanOrEqual(1);
    expect(RISK_DEFAULTS.DEFAULT_MAX_AUTONOMOUS_NOTIONAL_USD).toBeLessThan(
      RISK_DEFAULTS.HARD_POSITION_CAP_USD
    );
    expect(RISK_DEFAULTS.MIN_VOLATILITY_FLOOR).toBeGreaterThan(0);
  });

  it('rejects probability vectors that do not sum to 1.0 (+/- 0.02)', () => {
    expect(ProbabilityVectorSchema.safeParse({ long: 0.7, short: 0.2, hold: 0.1 }).success).toBe(true);
    expect(ProbabilityVectorSchema.safeParse({ long: 0.9, short: 0.5, hold: 0.1 }).success).toBe(false);
    expect(ProbabilityVectorSchema.safeParse({ long: 0.1, short: 0.1, hold: 0.1 }).success).toBe(false);
  });

  it('rejects MarketSnapshot with invalid SHA-256 hash or <10 price history samples', () => {
    const invalid = MarketSnapshotSchema.safeParse({
      snapshotId: 'snap-1',
      timestamp: 1_765_000_000,
      sha256: 'too-short',
      chaosActive: { enabled: false, mode: 'NONE' },
      pyth: {},
      chainlink: {},
      saucerswapV3: {
        orderbookId: '1',
        pair: 'HBAR/USDC',
        sourceUrl: 'https://orderbook-api.saucerswap.finance',
        bestBid: 0.044,
        bestAsk: 0.045,
        midPrice: 0.0445,
        spreadBps: 22,
        bidDepthUsd: 1000,
        askDepthUsd: 1000,
        imbalanceRatio: 1,
        bidsCount: 2,
        asksCount: 2,
      },
      hbarPriceHistory: [0.044, 0.045], // < 10 samples -> must fail
      news: [],
    });
    expect(invalid.success).toBe(false);
  });

  it('validates canonical v1.0 HcsAuditMessage payloads and rejects wrong schema versions', () => {
    const valid = HcsAuditMessageSchema.safeParse({
      v: '1.0',
      cycleId: 'vs-1',
      ts: 1_765_000_000,
      snapshotHash: 'a'.repeat(64),
      chaosMode: 'NONE',
      verdict: 'APPROVE_AUTONOMOUS',
      direction: 'LONG',
      sizeUsd: 150,
      jsd: 0.01,
      oracleDivPct: 0.2,
      evoiUsd: 0.85,
      x402Paid: true,
      x402Tx: '0.0.7162784@1796447335.138182815',
      execTx: '0.0.11726910@1796449979.878301916',
      scheduleId: null,
      fooledAgents: [],
    });
    expect(valid.success).toBe(true);

    const wrongVersion = HcsAuditMessageSchema.safeParse({
      ...(valid.success ? valid.data : {}),
      v: '2.0',
    });
    expect(wrongVersion.success).toBe(false);
  });
});
