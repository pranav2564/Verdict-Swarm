import { RISK_DEFAULTS } from './constants';

/**
 * Recomputes realized volatility (sigma_realized) directly from raw market price history.
 * LLMs are strictly barred from supplying volatility estimates.
 */
export function computeRealizedVolatility(
  priceHistory: readonly number[],
  minFloor: number = RISK_DEFAULTS.MIN_VOLATILITY_FLOOR
): number {
  const valid = priceHistory.filter((p) => Number.isFinite(p) && p > 0);
  if (valid.length < 3) {
    return minFloor;
  }

  const logReturns: number[] = [];
  for (let i = 1; i < valid.length; i++) {
    logReturns.push(Math.log(valid[i] / valid[i - 1]));
  }

  const n = logReturns.length;
  const mean = logReturns.reduce((acc, r) => acc + r, 0) / n;
  const variance =
    logReturns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / Math.max(1, n - 1);

  const rawStd = Math.sqrt(variance);
  const windowVol = rawStd * Math.sqrt(n);

  return Number(Math.max(minFloor, windowVol).toFixed(6));
}
