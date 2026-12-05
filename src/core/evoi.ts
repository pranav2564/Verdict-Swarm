import { RISK_DEFAULTS } from './constants';
import type { Direction, EvoIGateResult } from './schemas';

export interface EvoIInput {
  oracleCheckPassed: boolean;
  provenancePassed: boolean;
  dominantDirection: Direction;
  jsDivergence: number;
  hasFreshHeadline: boolean;
  entryPrice: number;
  stopLossPrice: number;
  candidateNotionalUsd: number;
  x402FeeUsd?: number;
}

/**
 * Expected Value of Information (EVOI) Economic Data Gate:
 *   EVOI = p_flip * E[Loss Avoided or Edge Gained | Verify] * S > c_x402
 *
 * Guarantees disciplined autonomous x402 spend:
 * - If free on-chain oracle or provenance checks already falsified the proposal -> $0 spent.
 * - If consensus is HOLD or notional is too small -> $0 spent.
 * - Only opens Blocky402 payment when EVOI strictly exceeds x402FeeUsd.
 */
export function evaluateEvoIGate(input: EvoIInput): EvoIGateResult {
  const x402FeeUsd = input.x402FeeUsd ?? RISK_DEFAULTS.X402_FEE_USD;
  const candidateNotionalUsd = Math.max(0, input.candidateNotionalUsd);

  if (!input.oracleCheckPassed || !input.provenancePassed) {
    const cause = !input.oracleCheckPassed
      ? 'cross-oracle anomaly (>5%)'
      : 'hallucinated provenance tags';
    return {
      pFlip: 0,
      expectedImpactPct: 0,
      candidateNotionalUsd,
      evoiUsd: 0,
      x402FeeUsd,
      shouldPurchase: false,
      reason: `Free checks already falsified trade (${cause}) — skipping x402 ($0.00 spent).`,
    };
  }

  if (input.dominantDirection === 'HOLD') {
    return {
      pFlip: 0,
      expectedImpactPct: 0,
      candidateNotionalUsd,
      evoiUsd: 0,
      x402FeeUsd,
      shouldPurchase: false,
      reason: 'Swarm consensus is HOLD — external corroboration adds $0 value.',
    };
  }

  // Flip probability rises with cross-desk disagreement (JSD) and uncorroborated breaking headlines
  const rawPFlip =
    0.10 + 0.55 * Math.max(0, Math.min(1, input.jsDivergence)) + (input.hasFreshHeadline ? 0.15 : 0);
  const pFlip = Number(Math.max(0.05, Math.min(0.85, rawPFlip)).toFixed(4));

  // Expected loss avoided = downside risk between entry and stop-loss
  const safeEntry = Math.max(input.entryPrice, 1e-9);
  const expectedImpactPct = Number(
    Math.max(0.01, Math.abs(input.entryPrice - input.stopLossPrice) / safeEntry).toFixed(4)
  );

  const evoiUsd = Number((pFlip * expectedImpactPct * candidateNotionalUsd).toFixed(4));
  const shouldPurchase = evoiUsd > x402FeeUsd;

  const reason = shouldPurchase
    ? `EVOI ($${evoiUsd.toFixed(2)}) > x402 fee ($${x402FeeUsd.toFixed(2)}) — authorizing Blocky402 corroboration.`
    : `EVOI ($${evoiUsd.toFixed(2)}) <= x402 fee ($${x402FeeUsd.toFixed(2)}) — notional too small to justify data spend ($0.00 spent).`;

  return {
    pFlip,
    expectedImpactPct,
    candidateNotionalUsd,
    evoiUsd,
    x402FeeUsd,
    shouldPurchase,
    reason,
  };
}
