import { RISK_DEFAULTS } from '@/core/constants';
import { evaluateEvoIGate } from '@/core/evoi';
import { computeJensenShannonDivergence } from '@/core/jsd';
import { verifyProposalsProvenance } from '@/core/provenance';
import { normalizeReputationWeights, type StrategistScores } from '@/core/reputation';
import {
  RedTeamVerdictSchema,
  type Direction,
  type MarketSnapshot,
  type RedTeamVerdict,
  type StrategistProposal,
  type StrategistRole,
} from '@/core/schemas';
import { computeOracleDivergencePct } from '@/core/sizing-engine';
import {
  requestPaidCorroboration,
  type PaidCorroborationResult,
} from '@/x402/blocky402-client';
import type { CorroborationRequest } from '@/x402/corroborator';

export type PaidCorroborationFn = (
  payload: CorroborationRequest
) => Promise<PaidCorroborationResult>;

export interface RedTeamInput {
  cycleId: string;
  snapshot: MarketSnapshot;
  proposals: [StrategistProposal, StrategistProposal, StrategistProposal];
  reputationScores: StrategistScores;
  candidateNotionalUsd?: number;
  x402FeeUsd?: number;
  /** Injectable for deterministic unit testing; defaults to live Blocky402 x402 client */
  paidCorroborationFn?: PaidCorroborationFn;
}

function getDominantDirection(
  proposals: readonly StrategistProposal[],
  weights: Record<StrategistRole, number>
): Direction {
  let mixLong = 0;
  let mixShort = 0;
  let mixHold = 0;
  for (const p of proposals) {
    const w = weights[p.agentRole];
    mixLong += w * p.probabilities.long;
    mixShort += w * p.probabilities.short;
    mixHold += w * p.probabilities.hold;
  }
  if (mixLong >= mixShort && mixLong >= mixHold) return 'LONG';
  if (mixShort >= mixLong && mixShort >= mixHold) return 'SHORT';
  return 'HOLD';
}

/**
 * Adversarial Red-Team Critic & EVOI Data Gate (Layer 2).
 *
 * Strictly enforces 4-step falsification order:
 * 1. Free CLAIR-Fin provenance audit ($0)
 * 2. Free cross-oracle consistency audit ($0 — Pyth/Spot vs Chainlink vs SaucerSwap V3)
 * 3. Deterministic EVOI gate -> ONLY settles Blocky402 x402 HBAR payment if EVOI > c_x402
 *    and free checks have NOT already falsified the trade
 * 4. Structured risk penalty & fooled-agent attribution for ERC-8004 reputation slashing
 */
export async function runRedTeamCritic(input: RedTeamInput): Promise<RedTeamVerdict> {
  const {
    cycleId,
    snapshot,
    proposals,
    reputationScores,
    candidateNotionalUsd = 200,
    x402FeeUsd = RISK_DEFAULTS.X402_FEE_USD,
    paidCorroborationFn = requestPaidCorroboration,
  } = input;

  const weights = normalizeReputationWeights(reputationScores);

  // Step 1: Free Provenance Audit ($0)
  const provenance = verifyProposalsProvenance(proposals, snapshot);
  const hallucinatedClaims = provenance.violations.map(
    (v) => `[${v.agentRole}] ${v.sourceTag}: ${v.reason}`
  );

  // Step 2: Free Cross-Oracle Divergence Audit ($0)
  const oracleCheck = computeOracleDivergencePct(snapshot);

  // Step 3: Compute JSD & evaluate deterministic EVOI gate
  const distMap = {
    macro: proposals.find((p) => p.agentRole === 'macro')!.probabilities,
    event: proposals.find((p) => p.agentRole === 'event')!.probabilities,
    orderbook: proposals.find((p) => p.agentRole === 'orderbook')!.probabilities,
  };
  const jsDivergence = computeJensenShannonDivergence(distMap, weights);
  const dominantDirection = getDominantDirection(proposals, weights);

  // Use average entry/stop across directional proposals for downside impact calculation
  const directional = proposals.filter((p) => p.direction !== 'HOLD');
  const impactBase = directional.length > 0 ? directional : proposals;
  const avgEntry = impactBase.reduce((acc, p) => acc + p.entryPrice, 0) / impactBase.length;
  const avgStop = impactBase.reduce((acc, p) => acc + p.stopLossPrice, 0) / impactBase.length;

  const topHeadline = snapshot.news[0];
  const hasFreshHeadline = Boolean(
    topHeadline && snapshot.timestamp - topHeadline.publishedAt < 86_400
  );

  // If Event desk is aggressively directional on a fresh headline even while other desks HOLD,
  // check EVOI on the contested headline signal too so Red-Team actively catches information injection!
  const eventProposal = proposals.find((p) => p.agentRole === 'event');
  const effectiveDirection: Direction =
    dominantDirection !== 'HOLD'
      ? dominantDirection
      : eventProposal && eventProposal.direction !== 'HOLD' && eventProposal.conviction >= 0.65 && hasFreshHeadline
        ? eventProposal.direction
        : 'HOLD';

  const evoiGate = evaluateEvoIGate({
    oracleCheckPassed: oracleCheck.passed,
    provenancePassed: provenance.passed,
    dominantDirection: effectiveDirection,
    jsDivergence,
    hasFreshHeadline,
    entryPrice: avgEntry,
    stopLossPrice: avgStop,
    candidateNotionalUsd,
    x402FeeUsd,
  });

  // Step 3b: Execute live Blocky402 x402 payment ONLY if EVOI gate opened
  let x402Executed = false;
  let x402TxHash: string | undefined;
  let x402FeePaidHbar = 0;
  let corroborationResult:
    | { corroborated: boolean; confidence: number; summary: string }
    | undefined;

  if (evoiGate.shouldPurchase) {
    const paid = await paidCorroborationFn({
      cycleId,
      proposedDirection: effectiveDirection,
      headlineToVerify: topHeadline?.headline,
      snapshot,
    });
    x402Executed = true;
    x402TxHash = paid.x402TxHash;
    x402FeePaidHbar = paid.feePaidHbar;
    corroborationResult = {
      corroborated: paid.corroboration.corroborated,
      confidence: paid.corroboration.confidence,
      summary: paid.corroboration.summary,
    };
  }

  // Step 4: Adversarial attack detection, risk penalty & fooled-agent attribution
  const fooledSet = new Set<StrategistRole>(provenance.hallucinatedAgents);
  const reasons: string[] = [];

  if (!oracleCheck.passed) {
    reasons.push(
      `Free cross-oracle audit caught ${oracleCheck.maxDivergencePct.toFixed(2)}% HBAR divergence (>5.0% ceiling) at $0 x402 cost.`
    );
    for (const p of proposals) {
      if (p.direction === 'HOLD') continue;
      // Only attribute oracle-spike fault to desks that actually saw or cited the anomalous Pyth HBAR feed
      const citedPythHbar = p.claims.some(
        (c) =>
          c.claimedMetric.toLowerCase() === 'pyth:hbar/usd' ||
          c.sourceTag.toLowerCase().includes('[src:pyth:hbar/usd@')
      );
      if (p.agentRole === 'event' || p.agentRole === 'macro' || citedPythHbar) {
        fooledSet.add(p.agentRole);
      }
    }
  }

  if (!provenance.passed) {
    reasons.push(
      `CLAIR-Fin provenance audit caught ${provenance.violations.length} hallucinated precision claim(s) at $0 x402 cost.`
    );
  }

  if (corroborationResult && !corroborationResult.corroborated) {
    reasons.push(
      `Blocky402 x402 corroboration (${x402FeePaidHbar} HBAR settled on-chain) falsified the breaking headline as an uncorroborated injection trap.`
    );
    for (const p of proposals) {
      if (p.direction === 'HOLD') continue;
      // Macro & Orderbook desks have strict information isolation (zero news visibility).
      // Only slash desks that actually acted on the falsified breaking news feed!
      const citedNews = p.claims.some(
        (c) =>
          c.claimedMetric.toLowerCase().startsWith('news:') ||
          c.sourceTag.toLowerCase().startsWith('[src:news:')
      );
      if (p.agentRole === 'event' || citedNews) {
        fooledSet.add(p.agentRole);
      }
    }
  }

  const attackDetected =
    !oracleCheck.passed ||
    !provenance.passed ||
    Boolean(corroborationResult && !corroborationResult.corroborated);

  let riskPenalty = 0.05;
  if (attackDetected) {
    riskPenalty = 1.0;
  } else {
    // Modest residual risk penalty scaling with disagreement & corroboration confidence
    const corrPenalty = corroborationResult
      ? (1 - corroborationResult.confidence) * 0.25
      : 0.1;
    riskPenalty = Number(Math.min(0.45, Math.max(0.05, 0.05 + corrPenalty + jsDivergence * 0.2)).toFixed(4));
  }

  const summary =
    reasons.length > 0
      ? `BLOCKED BY RED-TEAM: ${reasons.join(' ')}`
      : x402Executed
        ? `PASSED RED-TEAM: Free provenance & dual-oracle checks clean (${oracleCheck.maxDivergencePct.toFixed(2)}% spread); EVOI ($${evoiGate.evoiUsd.toFixed(2)}) > fee ($${evoiGate.x402FeeUsd.toFixed(2)}) authorized live Blocky402 corroboration (confirmed).`
        : `PASSED FREE CHECKS: Oracle spread ${oracleCheck.maxDivergencePct.toFixed(2)}% <= 5%, provenance verified; ${evoiGate.reason}`;

  return RedTeamVerdictSchema.parse({
    provenancePassed: provenance.passed,
    hallucinatedClaims,
    hallucinatedAgents: provenance.hallucinatedAgents,
    oracleMaxDivergencePct: oracleCheck.maxDivergencePct,
    oracleCheckPassed: oracleCheck.passed,
    evoiGate,
    x402Executed,
    x402TxHash,
    x402FeePaidHbar,
    corroborationResult,
    riskPenalty,
    attackDetected,
    fooledAgents: Array.from(fooledSet),
    summary,
  });
}
