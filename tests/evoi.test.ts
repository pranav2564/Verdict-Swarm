import { describe, expect, it } from 'vitest';
import { evaluateEvoIGate } from '@/core/evoi';

describe('EVOI economic data gate (x402 spend discipline)', () => {
  it('opens Blocky402 payment when EVOI strictly exceeds x402 fee', () => {
    const res = evaluateEvoIGate({
      oracleCheckPassed: true,
      provenancePassed: true,
      dominantDirection: 'LONG',
      jsDivergence: 0.35,
      hasFreshHeadline: true,
      entryPrice: 0.2,
      stopLossPrice: 0.19, // 5% downside
      candidateNotionalUsd: 200,
      x402FeeUsd: 0.05,
    });

    expect(res.shouldPurchase).toBe(true);
    expect(res.evoiUsd).toBeGreaterThan(0.05);
    expect(res.pFlip).toBeGreaterThan(0.3);
  });

  it('spends $0 when free cross-oracle check already caught an 8% spoofed spike', () => {
    const res = evaluateEvoIGate({
      oracleCheckPassed: false,
      provenancePassed: true,
      dominantDirection: 'LONG',
      jsDivergence: 0.4,
      hasFreshHeadline: true,
      entryPrice: 0.216,
      stopLossPrice: 0.2,
      candidateNotionalUsd: 250,
      x402FeeUsd: 0.05,
    });

    expect(res.shouldPurchase).toBe(false);
    expect(res.evoiUsd).toBe(0);
    expect(res.pFlip).toBe(0);
    expect(res.reason).toContain('$0.00 spent');
  });

  it('spends $0 when free provenance check already caught hallucinated precision', () => {
    const res = evaluateEvoIGate({
      oracleCheckPassed: true,
      provenancePassed: false,
      dominantDirection: 'LONG',
      jsDivergence: 0.2,
      hasFreshHeadline: false,
      entryPrice: 0.2,
      stopLossPrice: 0.19,
      candidateNotionalUsd: 250,
      x402FeeUsd: 0.05,
    });

    expect(res.shouldPurchase).toBe(false);
    expect(res.evoiUsd).toBe(0);
  });

  it('spends $0 when swarm consensus is HOLD', () => {
    const res = evaluateEvoIGate({
      oracleCheckPassed: true,
      provenancePassed: true,
      dominantDirection: 'HOLD',
      jsDivergence: 0.15,
      hasFreshHeadline: true,
      entryPrice: 0.2,
      stopLossPrice: 0.19,
      candidateNotionalUsd: 250,
      x402FeeUsd: 0.05,
    });

    expect(res.shouldPurchase).toBe(false);
    expect(res.evoiUsd).toBe(0);
  });

  it('skips x402 purchase when notional size is too tiny to justify fee', () => {
    const res = evaluateEvoIGate({
      oracleCheckPassed: true,
      provenancePassed: true,
      dominantDirection: 'LONG',
      jsDivergence: 0.01,
      hasFreshHeadline: false,
      entryPrice: 0.2,
      stopLossPrice: 0.195, // 2.5%
      candidateNotionalUsd: 5, // tiny trade
      x402FeeUsd: 0.05,
    });

    expect(res.shouldPurchase).toBe(false);
    expect(res.evoiUsd).toBeLessThanOrEqual(0.05);
  });

  it('matches exact analytical EVOI = p_flip * expectedImpactPct * S', () => {
    // p_flip = 0.10 + 0.55 * 0.40 + 0.15 = 0.47
    // expectedImpactPct = |0.20 - 0.19| / 0.20 = 0.05
    // evoiUsd = 0.47 * 0.05 * 200 = 4.70
    const res = evaluateEvoIGate({
      oracleCheckPassed: true,
      provenancePassed: true,
      dominantDirection: 'LONG',
      jsDivergence: 0.4,
      hasFreshHeadline: true,
      entryPrice: 0.2,
      stopLossPrice: 0.19,
      candidateNotionalUsd: 200,
      x402FeeUsd: 0.05,
    });
    expect(res.pFlip).toBe(0.47);
    expect(res.expectedImpactPct).toBe(0.05);
    expect(res.evoiUsd).toBe(4.7);
    expect(res.shouldPurchase).toBe(true);
  });
});
