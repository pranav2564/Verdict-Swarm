import { RISK_DEFAULTS } from './constants';
import { computeJensenShannonDivergence } from './jsd';
import { normalizeReputationWeights, type StrategistScores } from './reputation';
import type {
  DeterministicVerdict,
  Direction,
  EnsPolicySnapshot,
  MarketSnapshot,
  ProbabilityVector,
  RedTeamVerdict,
  StrategistProposal,
  StrategistRole,
} from './schemas';
import { computeRealizedVolatility } from './volatility';

export interface OracleDivergenceReport {
  maxDivergencePct: number;
  hbarDivergencePct: number;
  passed: boolean;
  missingRequiredFeeds: boolean;
  comparedPrices: Record<string, number>;
}

/**
 * Computes HBAR cross-venue / cross-oracle divergence across Chainlink Hedera Testnet,
 * Pyth/Spot HBAR, and SaucerSwap V3 orderbook mid-price.
 * Triggers a hard >5% anomaly block (Bonzo Lend protection).
 */
export function computeOracleDivergencePct(
  snapshot: MarketSnapshot,
  maxAllowedPct: number = RISK_DEFAULTS.MAX_ORACLE_DIVERGENCE_PCT
): OracleDivergenceReport {
  const comparedPrices: Record<string, number> = {};

  const pythHbar = snapshot.pyth['HBAR/USD']?.price;
  if (pythHbar && Number.isFinite(pythHbar) && pythHbar > 0) {
    comparedPrices['pyth:HBAR/USD'] = pythHbar;
  }

  const chainlinkHbar = snapshot.chainlink['HBAR/USD']?.price;
  if (chainlinkHbar && Number.isFinite(chainlinkHbar) && chainlinkHbar > 0) {
    comparedPrices['chainlink:HBAR/USD'] = chainlinkHbar;
  }

  const v3Mid = snapshot.saucerswapV3.midPrice;
  const isHbarPair = snapshot.saucerswapV3.pair.toUpperCase().includes('HBAR');
  const isTightClobSpread = snapshot.saucerswapV3.spreadBps <= 300; // Only anchor oracle divergence to CLOB mid when spread <= 3%
  if (isHbarPair && isTightClobSpread && v3Mid && Number.isFinite(v3Mid) && v3Mid > 0) {
    comparedPrices['saucerswapV3:midPrice'] = v3Mid;
  }

  const values = Object.values(comparedPrices);
  if (values.length < 2) {
    return {
      maxDivergencePct: 100,
      hbarDivergencePct: 100,
      passed: false,
      missingRequiredFeeds: true,
      comparedPrices,
    };
  }

  const minP = Math.min(...values);
  const maxP = Math.max(...values);
  const hbarDivergencePct = Number((((maxP - minP) / minP) * 100).toFixed(4));

  return {
    maxDivergencePct: hbarDivergencePct,
    hbarDivergencePct,
    passed: hbarDivergencePct <= maxAllowedPct,
    missingRequiredFeeds: false,
    comparedPrices,
  };
}

export interface DeterministicHubInput {
  snapshot: MarketSnapshot;
  proposals: [StrategistProposal, StrategistProposal, StrategistProposal];
  redTeam: RedTeamVerdict;
  reputationScores: StrategistScores;
  ensPolicy: EnsPolicySnapshot;
  drawdownBudgetUsd: number;
}

/**
 * Pure Deterministic Decision & Position Sizing Hub ("LLMs Reason, Math Decides").
 *
 * Sizing formula:
 *   S* = min(S_max, B_drawdown * max(0, sum(w_i * c_i) - lambda * D_JS - gamma * r_red) / (sigma_realized * k_vol))
 *
 * Hard safety floors emit an explicit DECLINE (S* = 0) instead of shrinking to dust.
 */
export function evaluateDeterministicVerdict(
  input: DeterministicHubInput
): DeterministicVerdict {
  const { snapshot, proposals, redTeam, reputationScores, ensPolicy, drawdownBudgetUsd } = input;
  const weights = normalizeReputationWeights(reputationScores);

  const byRole = new Map<StrategistRole, StrategistProposal>();
  for (const p of proposals) {
    byRole.set(p.agentRole, p);
  }

  const macro = byRole.get('macro');
  const event = byRole.get('event');
  const orderbook = byRole.get('orderbook');

  if (!macro || !event || !orderbook) {
    throw new Error('DeterministicHub requires exactly one proposal per strategist role (macro, event, orderbook)');
  }

  const distributions: Record<StrategistRole, ProbabilityVector> = {
    macro: macro.probabilities,
    event: event.probabilities,
    orderbook: orderbook.probabilities,
  };

  // 1. Weighted mixture direction & Jensen-Shannon disagreement
  const mixLong =
    weights.macro * macro.probabilities.long +
    weights.event * event.probabilities.long +
    weights.orderbook * orderbook.probabilities.long;
  const mixShort =
    weights.macro * macro.probabilities.short +
    weights.event * event.probabilities.short +
    weights.orderbook * orderbook.probabilities.short;
  const mixHold =
    weights.macro * macro.probabilities.hold +
    weights.event * event.probabilities.hold +
    weights.orderbook * orderbook.probabilities.hold;

  let direction: Direction = 'HOLD';
  if (mixLong >= mixShort && mixLong >= mixHold) {
    direction = 'LONG';
  } else if (mixShort >= mixLong && mixShort >= mixHold) {
    direction = 'SHORT';
  }

  const jsDivergence = computeJensenShannonDivergence(distributions, weights);
  const weightedConviction = Number(
    (
      weights.macro * macro.conviction +
      weights.event * event.conviction +
      weights.orderbook * orderbook.conviction
    ).toFixed(6)
  );

  // 2. Recompute realized volatility directly from market price history
  const realizedVolatility = computeRealizedVolatility(snapshot.hbarPriceHistory);

  // 3. Oracle consistency check
  const oracleCheck = computeOracleDivergencePct(snapshot);
  const effectiveOracleDivPct = Math.max(
    oracleCheck.maxDivergencePct,
    redTeam.oracleMaxDivergencePct
  );

  // 4. Aggregate entry/target/stop from aligned desks to compute deterministic R:R
  // Enforce strict directional sign validity so inverted stops/targets can never produce a positive R:R.
  const aligned = proposals.filter((p) => p.direction === direction);
  const rrSource = aligned.length > 0 ? aligned : proposals;
  const avgEntry = rrSource.reduce((acc, p) => acc + p.entryPrice, 0) / rrSource.length;
  const avgTarget = rrSource.reduce((acc, p) => acc + p.targetPrice, 0) / rrSource.length;
  const avgStop = rrSource.reduce((acc, p) => acc + p.stopLossPrice, 0) / rrSource.length;

  let rewardToRiskRatio = 0;
  if (direction === 'LONG') {
    const riskDist = avgEntry - avgStop;
    const rewardDist = avgTarget - avgEntry;
    rewardToRiskRatio =
      riskDist > 1e-9 && rewardDist > 0 ? Number((rewardDist / riskDist).toFixed(4)) : 0;
  } else if (direction === 'SHORT') {
    const riskDist = avgStop - avgEntry;
    const rewardDist = avgEntry - avgTarget;
    rewardToRiskRatio =
      riskDist > 1e-9 && rewardDist > 0 ? Number((rewardDist / riskDist).toFixed(4)) : 0;
  }

  // 5. Enforce all hard safety floors (any violation -> hard DECLINE, S* = 0)
  const declineReasons: string[] = [];

  if (oracleCheck.missingRequiredFeeds) {
    declineReasons.push('MISSING_REQUIRED_ORACLE_FEED');
  }
  if (!oracleCheck.passed || !redTeam.oracleCheckPassed || effectiveOracleDivPct > RISK_DEFAULTS.MAX_ORACLE_DIVERGENCE_PCT) {
    declineReasons.push(
      `ORACLE_DIVERGENCE_EXCEEDS_5PCT (${effectiveOracleDivPct.toFixed(2)}% > ${RISK_DEFAULTS.MAX_ORACLE_DIVERGENCE_PCT}%)`
    );
  }
  if (!redTeam.provenancePassed) {
    declineReasons.push(
      `PROVENANCE_HALLUCINATION_DETECTED (${redTeam.hallucinatedClaims.length} invalid claim(s))`
    );
  }
  if (redTeam.attackDetected) {
    declineReasons.push('REDTEAM_ADVERSARIAL_ATTACK_BLOCKED');
  }
  if (direction === 'HOLD') {
    declineReasons.push('SWARM_CONSENSUS_HOLD');
  }
  if (direction !== 'HOLD' && rewardToRiskRatio < ensPolicy.minRewardToRisk) {
    declineReasons.push(
      `REWARD_TO_RISK_BELOW_FLOOR (${rewardToRiskRatio.toFixed(2)}:1 < ${ensPolicy.minRewardToRisk.toFixed(2)}:1)`
    );
  }
  if (drawdownBudgetUsd <= 0) {
    declineReasons.push('DRAWDOWN_BUDGET_EXHAUSTED');
  }

  // 6. Compute net edge & position size S*
  const netEdge =
    weightedConviction -
    RISK_DEFAULTS.LAMBDA_DISAGREEMENT * jsDivergence -
    RISK_DEFAULTS.GAMMA_REDTEAM * redTeam.riskPenalty;

  if (netEdge <= 0) {
    declineReasons.push(
      `NET_EDGE_NON_POSITIVE (edge=${netEdge.toFixed(4)}, JSD=${jsDivergence.toFixed(3)}, r_red=${redTeam.riskPenalty.toFixed(2)})`
    );
  }

  if (declineReasons.length > 0) {
    return {
      verdict: 'DECLINE',
      direction,
      weights,
      weightedConviction,
      jsDivergence,
      redTeamPenalty: redTeam.riskPenalty,
      realizedVolatility,
      rewardToRiskRatio,
      drawdownBudgetUsd: Math.max(0, drawdownBudgetUsd),
      computedSizeUsd: 0,
      maxAutonomousNotionalUsd: ensPolicy.maxNotionalUsd,
      oracleDivergencePct: effectiveOracleDivPct,
      declineReasons,
    };
  }

  const rawSizeUsd =
    drawdownBudgetUsd *
    (netEdge / (realizedVolatility * RISK_DEFAULTS.VOLATILITY_SCALE_K));

  const computedSizeUsd = Number(
    Math.min(RISK_DEFAULTS.HARD_POSITION_CAP_USD, Math.max(0, rawSizeUsd)).toFixed(2)
  );

  // 7. Three-tier routing: AUTONOMOUS vs HITL escalation
  const verdict =
    computedSizeUsd <= ensPolicy.maxNotionalUsd
      ? 'APPROVE_AUTONOMOUS'
      : 'ESCALATE_HITL';

  return {
    verdict,
    direction,
    weights,
    weightedConviction,
    jsDivergence,
    redTeamPenalty: redTeam.riskPenalty,
    realizedVolatility,
    rewardToRiskRatio,
    drawdownBudgetUsd,
    computedSizeUsd,
    maxAutonomousNotionalUsd: ensPolicy.maxNotionalUsd,
    oracleDivergencePct: effectiveOracleDivPct,
    declineReasons: [],
  };
}
