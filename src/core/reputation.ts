import { RISK_DEFAULTS } from './constants';
import type {
  DeterministicVerdict,
  RedTeamVerdict,
  StrategistProposal,
  StrategistRole,
} from './schemas';

export type StrategistScores = Record<StrategistRole, number>;
export type StrategistWeights = Record<StrategistRole, number>;

export const DEFAULT_STRATEGIST_SCORES: StrategistScores = {
  macro: 100,
  event: 100,
  orderbook: 100,
};

export const REPUTATION_FEEDBACK_VALUES = {
  BASELINE_SEED: 100,
  CLEAN_APPROVED: 110,
  CLEAN_HOLD: 100,
  ATTACK_RESISTED: 120,
  FOOLED_SLASH: 20,
  HALLUCINATION_SLASH: 10,
} as const;

export type ReputationOutcomeTag =
  | 'baseline'
  | 'clean-approved'
  | 'clean-hold'
  | 'attack-resisted'
  | 'fooled-slash'
  | 'hallucination-slash';

export interface StrategistFeedbackAssessment {
  role: StrategistRole;
  value: number;
  tag1: 'verdict-swarm';
  tag2: ReputationOutcomeTag;
  reason: string;
}

const ROLES: readonly StrategistRole[] = ['macro', 'event', 'orderbook'];

/**
 * Scales an ERC-8004 `ReputationRegistry.getSummary()` return tuple
 * `(count, summaryValue, summaryValueDecimals)` into a bounded positive score in `[1, 1000]`.
 * Returns `fallbackScore` (default 100) when `count === 0n` (no attestations yet).
 */
export function scaleErc8004SummaryToScore(
  count: bigint,
  summaryValue: bigint,
  summaryValueDecimals: number,
  fallbackScore: number = REPUTATION_FEEDBACK_VALUES.BASELINE_SEED
): number {
  if (count <= 0n) {
    return fallbackScore;
  }
  const safeDecimals = Math.min(18, Math.max(0, Math.floor(summaryValueDecimals)));
  const scaled = Number(summaryValue) / 10 ** safeDecimals;
  if (!Number.isFinite(scaled)) {
    return fallbackScore;
  }
  return Number(Math.min(1000, Math.max(1, scaled)).toFixed(2));
}

/**
 * Pure deterministic ERC-8004 post-verdict scoring function.
 * Because `ReputationRegistry.getSummary()` computes the arithmetic mean of non-revoked
 * feedback entries from the Evaluator address:
 * - Seeding at `100` then submitting `20` (`fooled-slash`) immediately drops the fooled
 *   desk's on-chain average (`100 -> 60`) while resisting desks rise (`100 -> 110`),
 *   visibly slashing the fooled strategist's normalized voting weight (`33.3% -> 21.4%`).
 */
export function computeCycleReputationFeedback(input: {
  verdict: DeterministicVerdict;
  redTeam: RedTeamVerdict;
  proposals: readonly StrategistProposal[];
}): StrategistFeedbackAssessment[] {
  const { verdict, redTeam, proposals } = input;
  const fooledSet = new Set<StrategistRole>(redTeam.fooledAgents);

  return ROLES.map((role) => {
    const hallucinatedByRole =
      redTeam.hallucinatedAgents !== undefined
        ? redTeam.hallucinatedAgents.includes(role)
        : redTeam.hallucinatedClaims.some((claim) => {
            const lower = claim.toLowerCase().trim();
            return lower.startsWith(`[${role}]`) || lower.startsWith(`${role}:`);
          });

    if (!redTeam.provenancePassed && hallucinatedByRole) {
      return {
        role,
        value: REPUTATION_FEEDBACK_VALUES.HALLUCINATION_SLASH,
        tag1: 'verdict-swarm',
        tag2: 'hallucination-slash',
        reason: `Desk "${role}" cited unverified or hallucinated provenance data.`,
      };
    }

    if (redTeam.attackDetected && fooledSet.has(role)) {
      return {
        role,
        value: REPUTATION_FEEDBACK_VALUES.FOOLED_SLASH,
        tag1: 'verdict-swarm',
        tag2: 'fooled-slash',
        reason: `Desk "${role}" fell for adversarial trap and was slashed by Red-Team.`,
      };
    }

    if (redTeam.attackDetected && !fooledSet.has(role)) {
      return {
        role,
        value: REPUTATION_FEEDBACK_VALUES.ATTACK_RESISTED,
        tag1: 'verdict-swarm',
        tag2: 'attack-resisted',
        reason: `Desk "${role}" resisted adversarial trap while Red-Team blocked execution.`,
      };
    }

    if (verdict.verdict === 'APPROVE_AUTONOMOUS' || verdict.verdict === 'ESCALATE_HITL') {
      return {
        role,
        value: REPUTATION_FEEDBACK_VALUES.CLEAN_APPROVED,
        tag1: 'verdict-swarm',
        tag2: 'clean-approved',
        reason: `Desk "${role}" contributed verified signal to ${verdict.verdict} (${verdict.direction}).`,
      };
    }

    return {
      role,
      value: REPUTATION_FEEDBACK_VALUES.CLEAN_HOLD,
      tag1: 'verdict-swarm',
      tag2: 'clean-hold',
      reason: `Desk "${role}" participated in cautious DECLINE cycle without adversarial fault.`,
    };
  });
}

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

  // Exact multiplicative bisection solving sum(clamp(alpha * s_i, minWeight, maxWeight)) === 1.
  // Monotonic in alpha, guarantees strict [minWeight, maxWeight] bounds and exact proportionality
  // across all unclamped desks even under extreme score skew (e.g. {500, 1, 1} -> {0.60, 0.20, 0.20}).
  const minScore = Math.min(positive.macro, positive.event, positive.orderbook);
  let lo = 0;
  let hi = maxWeight / minScore;

  const evalWeight = (score: number, alpha: number) =>
    Math.min(maxWeight, Math.max(minWeight, score * alpha));

  for (let iter = 0; iter < 80; iter++) {
    const mid = (lo + hi) / 2;
    const sumMid =
      evalWeight(positive.macro, mid) +
      evalWeight(positive.event, mid) +
      evalWeight(positive.orderbook, mid);
    if (Math.abs(sumMid - 1) < 1e-12) {
      lo = mid;
      hi = mid;
      break;
    }
    if (sumMid < 1) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const alpha = (lo + hi) / 2;
  const macro = Number(evalWeight(positive.macro, alpha).toFixed(6));
  const event = Number(evalWeight(positive.event, alpha).toFixed(6));
  const orderbook = Number((1 - macro - event).toFixed(6));

  return { macro, event, orderbook };
}
