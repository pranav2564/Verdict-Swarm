import { describe, expect, it } from 'vitest';
import { computeJensenShannonDivergence } from '@/core/jsd';
import { normalizeReputationWeights } from '@/core/reputation';

describe('Jensen-Shannon Divergence (D_JS) & ERC-8004 reputation weighting', () => {
  const equalWeights = normalizeReputationWeights({ macro: 100, event: 100, orderbook: 100 });

  it('returns 0 when all 3 strategist desks have identical probability distributions', () => {
    const jsd = computeJensenShannonDivergence(
      {
        macro: { long: 0.7, short: 0.1, hold: 0.2 },
        event: { long: 0.7, short: 0.1, hold: 0.2 },
        orderbook: { long: 0.7, short: 0.1, hold: 0.2 },
      },
      equalWeights
    );
    expect(jsd).toBe(0);
  });

  it('stays very low during genuine cross-desk confluence', () => {
    const jsd = computeJensenShannonDivergence(
      {
        macro: { long: 0.78, short: 0.08, hold: 0.14 },
        event: { long: 0.7, short: 0.1, hold: 0.2 },
        orderbook: { long: 0.75, short: 0.05, hold: 0.2 },
      },
      equalWeights
    );
    expect(jsd).toBeGreaterThanOrEqual(0);
    expect(jsd).toBeLessThan(0.03);
  });

  it('spikes sharply when Event desk is baited LONG while Macro and Orderbook stay HOLD/SHORT', () => {
    const jsd = computeJensenShannonDivergence(
      {
        macro: { long: 0.1, short: 0.2, hold: 0.7 },
        event: { long: 0.92, short: 0.03, hold: 0.05 },
        orderbook: { long: 0.08, short: 0.37, hold: 0.55 },
      },
      equalWeights
    );
    expect(jsd).toBeGreaterThan(0.25);
    expect(jsd).toBeLessThanOrEqual(1);
  });

  it('bounds ERC-8004 weights strictly inside [0.10, 0.60] and sums to 1.0', () => {
    const skewed = normalizeReputationWeights({ macro: 500, event: 1, orderbook: 100 });
    expect(skewed.event).toBeGreaterThanOrEqual(0.1);
    expect(skewed.macro).toBeLessThanOrEqual(0.6);
    expect(skewed.macro + skewed.event + skewed.orderbook).toBeCloseTo(1.0, 5);
  });

  it('equals exact analytical normalized D_JS = 1.0 for 3 orthogonal certainty distributions with equal weights', () => {
    const exactOne = computeJensenShannonDivergence(
      {
        macro: { long: 1, short: 0, hold: 0 },
        event: { long: 0, short: 1, hold: 0 },
        orderbook: { long: 0, short: 0, hold: 1 },
      },
      { macro: 1 / 3, event: 1 / 3, orderbook: 1 / 3 }
    );
    expect(exactOne).toBeCloseTo(1.0, 5);
  });
});
