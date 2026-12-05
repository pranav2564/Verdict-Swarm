import type { ProbabilityVector, StrategistRole } from './schemas';
import type { StrategistWeights } from './reputation';

const EPSILON = 1e-12;
const LN_3 = Math.log(3);
const ROLES: readonly StrategistRole[] = ['macro', 'event', 'orderbook'];

function normalizeProb(p: ProbabilityVector): [number, number, number] {
  const sum = p.long + p.short + p.hold;
  if (sum <= 0) return [1 / 3, 1 / 3, 1 / 3];
  return [p.long / sum, p.short / sum, p.hold / sum];
}

/**
 * Computes reputation-weighted Jensen-Shannon Divergence across the 3 strategist desks,
 * normalized by ln(3) into [0, 1].
 * - 0.0 => complete consensus across all desks
 * - ~0.4+ => sharp polarization (e.g. Event desk baited LONG while Macro/Orderbook HOLD/SHORT)
 */
export function computeJensenShannonDivergence(
  distributions: Record<StrategistRole, ProbabilityVector>,
  weights: StrategistWeights
): number {
  const vecs: Record<StrategistRole, [number, number, number]> = {
    macro: normalizeProb(distributions.macro),
    event: normalizeProb(distributions.event),
    orderbook: normalizeProb(distributions.orderbook),
  };

  // Weighted mixture M = sum_i w_i * P_i
  const mixture: [number, number, number] = [0, 0, 0];
  for (const role of ROLES) {
    const w = weights[role];
    mixture[0] += w * vecs[role][0];
    mixture[1] += w * vecs[role][1];
    mixture[2] += w * vecs[role][2];
  }

  // JSD = sum_i w_i * KL(P_i || M)
  let jsd = 0;
  for (const role of ROLES) {
    const w = weights[role];
    const p = vecs[role];
    let kl = 0;
    for (let k = 0; k < 3; k++) {
      if (p[k] > 0) {
        kl += p[k] * Math.log((p[k] + EPSILON) / (mixture[k] + EPSILON));
      }
    }
    jsd += w * kl;
  }

  const normalized = jsd / LN_3;
  return Math.max(0, Math.min(1, Number(normalized.toFixed(6))));
}
