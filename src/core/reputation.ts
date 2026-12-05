import { RISK_DEFAULTS } from './constants';
import type { StrategistRole } from './schemas';

export type StrategistScores = Record<StrategistRole, number>;
export type StrategistWeights = Record<StrategistRole, number>;

export const DEFAULT_STRATEGIST_SCORES: StrategistScores = {
  macro: 100,
  event: 100,
  orderbook: 100,
};

const ROLES: readonly StrategistRole[] = ['macro', 'event', 'orderbook'];

/**
 * Converts raw ERC-8004 reputation scores into bounded, normalized strategist weights
 * satisfying MIN_AGENT_WEIGHT <= w_i <= MAX_AGENT_WEIGHT and sum(w_i) === 1.0.
 */
export function normalizeReputationWeights(
  scores: StrategistScores,
  minWeight: number = RISK_DEFAULTS.MIN_AGENT_WEIGHT,
  maxWeight: number = RISK_DEFAULTS.MAX_AGENT_WEIGHT
): StrategistWeights {
  if (minWeight * ROLES.length > 1 + 1e-9 || maxWeight * ROLES.length < 1 - 1e-9) {
    throw new Error('Infeasible weight bounds for 3 strategists');
  }

  // Clamp raw scores to positive floor so a slashed agent never divides by zero
  const positive: StrategistScores = {
    macro: Math.max(1, Number.isFinite(scores.macro) ? scores.macro : 100),
    event: Math.max(1, Number.isFinite(scores.event) ? scores.event : 100),
    orderbook: Math.max(1, Number.isFinite(scores.orderbook) ? scores.orderbook : 100),
  };

  const totalScore = positive.macro + positive.event + positive.orderbook;
  const weights: StrategistWeights = {
    macro: positive.macro / totalScore,
    event: positive.event / totalScore,
    orderbook: positive.orderbook / totalScore,
  };

  // Iterative water-filling projection onto the bounded simplex [minWeight, maxWeight]
  for (let iter = 0; iter < 10; iter++) {
    const fixed = new Set<StrategistRole>();
    let fixedSum = 0;

    for (const role of ROLES) {
      if (weights[role] < minWeight) {
        weights[role] = minWeight;
        fixed.add(role);
        fixedSum += minWeight;
      } else if (weights[role] > maxWeight) {
        weights[role] = maxWeight;
        fixed.add(role);
        fixedSum += maxWeight;
      }
    }

    const freeRoles = ROLES.filter((r) => !fixed.has(r));
    if (freeRoles.length === 0) break;

    const freeSum = freeRoles.reduce((acc, r) => acc + weights[r], 0);
    const remaining = 1 - fixedSum;

    if (Math.abs(freeSum - remaining) < 1e-12) break;

    for (const r of freeRoles) {
      weights[r] = freeSum > 0 ? (weights[r] / freeSum) * remaining : remaining / freeRoles.length;
    }
  }

  // Final rounding normalization guarantee
  const sum = weights.macro + weights.event + weights.orderbook;
  return {
    macro: Number((weights.macro / sum).toFixed(6)),
    event: Number((weights.event / sum).toFixed(6)),
    orderbook: Number((1 - Number((weights.macro / sum).toFixed(6)) - Number((weights.event / sum).toFixed(6))).toFixed(6)),
  };
}
