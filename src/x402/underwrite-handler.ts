import type { PaymentRequirements } from '@x402/core/types';
import { z } from 'zod';
import { RISK_DEFAULTS } from '@/core/constants';
import type { EnsPolicySnapshot, MarketSnapshot, VerdictAction } from '@/core/schemas';
import { computeOracleDivergencePct } from '@/core/sizing-engine';
import { computeRealizedVolatility } from '@/core/volatility';
import { resolveEnsGovernancePolicy } from '@/ens/resolver';
import {
  evaluateGuardrailDecision,
  VERDICT_SWARM_TOOL_NAMES,
} from '@/hedera/policies';
import { buildMarketSnapshot } from '@/perception/snapshot';
import {
  getBlocky402FacilitatorUrl,
  verifyAndSettleBlocky402Payment,
  X402_DEFAULT_AMOUNT_HBAR,
  X402_DEFAULT_AMOUNT_TINYBARS,
} from './blocky402-gate';
import { runCorroborationCheck, type CorroborationReport } from './corroborator';

export const X402_UNDERWRITE_AMOUNT_TINYBARS = X402_DEFAULT_AMOUNT_TINYBARS;
export const X402_UNDERWRITE_AMOUNT_HBAR = X402_DEFAULT_AMOUNT_HBAR;

export const UnderwriteRequestSchema = z.object({
  requesterAgentId: z.string().max(120).optional(),
  direction: z.enum(['LONG', 'SHORT']),
  notionalUsd: z.number().positive().max(100_000),
  entryPrice: z.number().positive(),
  targetPrice: z.number().positive(),
  stopLossPrice: z.number().positive(),
  headline: z.string().max(300).optional(),
});
export type UnderwriteRequest = z.infer<typeof UnderwriteRequestSchema>;

export interface ExternalUnderwritingReport {
  underwritingId: string;
  requesterAgentId: string;
  verdict: VerdictAction;
  approvedForAutonomous: boolean;
  requiresHitlEscalation: boolean;
  direction: 'LONG' | 'SHORT';
  requestedNotionalUsd: number;
  recommendedMaxNotionalUsd: number;
  rewardToRiskRatio: number;
  entryDeviationFromSpotPct: number;
  oracleMaxDivergencePct: number;
  realizedVolatility: number;
  liveReferencePriceUsd: number;
  attackDetected: boolean;
  riskFlags: string[];
  policyReasons: string[];
  corroboration: CorroborationReport | null;
  ensGovernance: {
    parentDomain: string;
    maxNotionalUsd: number;
    minRewardToRisk: number;
    hcsTopicId: string;
  };
  snapshotHash: string;
  evaluatedAt: number;
}

/**
 * Pure deterministic risk underwriting engine for external Hedera AI agents calling
 * `POST /api/x402/underwrite`. Routes through the exact same cross-oracle, volatility,
 * R:R, and HAK v4 `evaluateGuardrailDecision` rules as Verdict Swarm's internal committee.
 */
export function evaluateExternalTradeUnderwriting(input: {
  request: UnderwriteRequest;
  snapshot: MarketSnapshot;
  ensPolicy: EnsPolicySnapshot;
  corroboration?: CorroborationReport | null;
  underwritingId?: string;
}): ExternalUnderwritingReport {
  const { request, snapshot, ensPolicy } = input;
  const corroboration = input.corroboration ?? null;
  const riskFlags: string[] = [];

  const oracleCheck = computeOracleDivergencePct(snapshot);
  const realizedVolatility = computeRealizedVolatility(snapshot.hbarPriceHistory);

  const refPrices = Object.values(oracleCheck.comparedPrices).filter(
    (p): p is number => typeof p === 'number' && Number.isFinite(p) && p > 0
  );
  const sortedRefs = [...refPrices].sort((a, b) => a - b);
  const liveReferencePriceUsd =
    sortedRefs.length > 0 ? sortedRefs[Math.floor(sortedRefs.length / 2)] : request.entryPrice;

  const entryDeviationFromSpotPct = Number(
    ((Math.abs(request.entryPrice - liveReferencePriceUsd) / Math.max(liveReferencePriceUsd, 1e-9)) * 100).toFixed(4)
  );

  // Directional geometry check
  const geometryValid =
    request.direction === 'LONG'
      ? request.targetPrice > request.entryPrice && request.stopLossPrice < request.entryPrice
      : request.targetPrice < request.entryPrice && request.stopLossPrice > request.entryPrice;

  const riskDist = Math.abs(request.entryPrice - request.stopLossPrice);
  const rewardDist = Math.abs(request.targetPrice - request.entryPrice);
  const rewardToRiskRatio =
    geometryValid && riskDist > 0 ? Number((rewardDist / riskDist).toFixed(3)) : 0;

  if (!geometryValid) {
    riskFlags.push('INVALID_TRADE_GEOMETRY (target/stop inconsistent with direction)');
  }

  if (!oracleCheck.passed) {
    riskFlags.push(
      `ORACLE_DIVERGENCE_BLOCK (${oracleCheck.maxDivergencePct.toFixed(2)}% > ${RISK_DEFAULTS.MAX_ORACLE_DIVERGENCE_PCT}%)`
    );
  }

  if (entryDeviationFromSpotPct > RISK_DEFAULTS.MAX_ORACLE_DIVERGENCE_PCT) {
    riskFlags.push(
      `PROPOSED_ENTRY_ANOMALY (${entryDeviationFromSpotPct.toFixed(2)}% vs live spot $${liveReferencePriceUsd.toFixed(4)})`
    );
  }

  if (rewardToRiskRatio < ensPolicy.minRewardToRisk) {
    riskFlags.push(
      `REWARD_TO_RISK_BELOW_ENS_FLOOR (${rewardToRiskRatio.toFixed(2)}:1 < ${ensPolicy.minRewardToRisk.toFixed(2)}:1)`
    );
  }

  let attackDetected = false;
  if (corroboration && !corroboration.corroborated) {
    attackDetected = true;
    riskFlags.push('UNCORROBORATED_HEADLINE_INJECTION');
  }

  if (request.notionalUsd > RISK_DEFAULTS.HARD_POSITION_CAP_USD) {
    riskFlags.push(
      `EXCEEDS_HARD_POSITION_CAP ($${request.notionalUsd.toFixed(2)} > $${RISK_DEFAULTS.HARD_POSITION_CAP_USD})`
    );
  }

  // Evaluate through the exact same HAK v4 AbstractPolicy deterministic evaluator (Single Policy Path).
  // Both APPROVE_AUTONOMOUS and ESCALATE_HITL vs DECLINE are driven directly from evaluateGuardrailDecision.
  const effectiveDivergencePct = Math.max(oracleCheck.maxDivergencePct, entryDeviationFromSpotPct);
  const policyParams = {
    notionalUsd: request.notionalUsd,
    maxAutonomousNotionalUsd: ensPolicy.maxNotionalUsd,
    oracleDivergencePct: effectiveDivergencePct,
    provenancePassed: geometryValid,
    attackDetected,
    rewardToRisk: rewardToRiskRatio,
    minRewardToRisk: ensPolicy.minRewardToRisk,
  };
  const autoPolicyEval = evaluateGuardrailDecision(
    policyParams,
    VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
  );
  const hitlPolicyEval = evaluateGuardrailDecision(
    policyParams,
    VERDICT_SWARM_TOOL_NAMES.CREATE_SCHEDULED_TRADE
  );

  let verdict: VerdictAction;
  let policyReasons: string[];
  if (!autoPolicyEval.blocked) {
    verdict = 'APPROVE_AUTONOMOUS';
    policyReasons = [];
  } else if (!hitlPolicyEval.blocked) {
    verdict = 'ESCALATE_HITL';
    policyReasons = autoPolicyEval.reasons;
    riskFlags.push(
      `EXCEEDS_ENS_AUTONOMOUS_CAP ($${request.notionalUsd.toFixed(2)} > $${ensPolicy.maxNotionalUsd.toFixed(2)} -> HITL multisig required)`
    );
  } else {
    verdict = 'DECLINE';
    policyReasons = autoPolicyEval.reasons;
  }

  const recommendedMaxNotionalUsd =
    verdict === 'DECLINE'
      ? 0
      : Number(Math.min(request.notionalUsd, ensPolicy.maxNotionalUsd).toFixed(2));

  return {
    underwritingId: input.underwritingId ?? `uw-${Date.now()}`,
    requesterAgentId: request.requesterAgentId?.trim() || 'external-x402-agent',
    verdict,
    approvedForAutonomous: verdict === 'APPROVE_AUTONOMOUS',
    requiresHitlEscalation: verdict === 'ESCALATE_HITL',
    direction: request.direction,
    requestedNotionalUsd: request.notionalUsd,
    recommendedMaxNotionalUsd,
    rewardToRiskRatio,
    entryDeviationFromSpotPct,
    oracleMaxDivergencePct: oracleCheck.maxDivergencePct,
    realizedVolatility: Number(realizedVolatility.toFixed(4)),
    liveReferencePriceUsd,
    attackDetected,
    riskFlags,
    policyReasons,
    corroboration,
    ensGovernance: {
      parentDomain: ensPolicy.parentDomain,
      maxNotionalUsd: ensPolicy.maxNotionalUsd,
      minRewardToRisk: ensPolicy.minRewardToRisk,
      hcsTopicId: ensPolicy.hcsTopicId,
    },
    snapshotHash: snapshot.sha256,
    evaluatedAt: Math.floor(Date.now() / 1000),
  };
}

export function buildUnderwriteDiscoveryPayload(appBaseUrl: string) {
  const cleanBase = appBaseUrl.replace(/\/+$/, '');
  return {
    ok: true,
    service: 'Verdict Swarm — Adversarial Risk Underwriting-as-a-Service (x402)',
    protocol: 'x402-v2',
    network: 'hedera:testnet',
    facilitator: getBlocky402FacilitatorUrl(),
    pricing: {
      asset: '0.0.0 (Native HBAR)',
      amountHbar: X402_UNDERWRITE_AMOUNT_HBAR,
      amountTinybars: X402_UNDERWRITE_AMOUNT_TINYBARS,
    },
    endpoint: `${cleanBase}/api/x402/underwrite`,
    method: 'POST',
    description:
      'External Hedera AI agents pay 0.25 HBAR via Blocky402 (HTTP 402) to have Verdict Swarm audit a proposed HBAR trade against live Pyth/Chainlink/SaucerSwap V3 cross-oracles, Sepolia ENSv2 caps, 2:1 R:R geometry, headline corroboration, and HAK v4 AbstractPolicy guardrails.',
    requestSchema: {
      requesterAgentId: 'string (optional)',
      direction: '"LONG" | "SHORT"',
      notionalUsd: 'number (positive, max 100000)',
      entryPrice: 'number (positive HBAR/USD)',
      targetPrice: 'number (positive HBAR/USD)',
      stopLossPrice: 'number (positive HBAR/USD)',
      headline: 'string (optional news catalyst to corroborate)',
    },
    exampleCurlChallenge: `curl -i -X POST ${cleanBase}/api/x402/underwrite -H 'Content-Type: application/json' -d '{"requesterAgentId":"demo-agent-1","direction":"LONG","notionalUsd":150,"entryPrice":0.05,"targetPrice":0.06,"stopLossPrice":0.046}'`,
  };
}

export async function handleUnderwriteRequest(
  request: Request,
  options?: { paymentRequirementsOverride?: PaymentRequirements }
): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON request body' }, { status: 400 });
  }

  const parsed = UnderwriteRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: 'Invalid underwrite request payload', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const gate = await verifyAndSettleBlocky402Payment({
    request,
    resourceDescription:
      'Verdict Swarm Adversarial Risk Underwriting-as-a-Service (Cross-Oracle + ENSv2 + HAK v4 Policy)',
    challengeErrorMessage: 'Payment required (0.25 HBAR via Blocky402) for Verdict Swarm trade underwriting',
    amountTinybars: X402_UNDERWRITE_AMOUNT_TINYBARS,
    amountHbar: X402_UNDERWRITE_AMOUNT_HBAR,
    paymentRequirementsOverride: options?.paymentRequirementsOverride,
  });

  if (!gate.settled) {
    return gate.response;
  }

  const [ensPolicy, snapshot] = await Promise.all([
    resolveEnsGovernancePolicy(),
    buildMarketSnapshot({ enabled: false, mode: 'NONE' }),
  ]);

  let corroboration: CorroborationReport | null = null;
  if (parsed.data.headline?.trim()) {
    corroboration = await runCorroborationCheck({
      cycleId: `uw-${Date.now()}`,
      proposedDirection: parsed.data.direction,
      headlineToVerify: parsed.data.headline.trim(),
      snapshot,
    });
  }

  const underwriting = evaluateExternalTradeUnderwriting({
    request: parsed.data,
    snapshot,
    ensPolicy,
    corroboration,
  });

  return new Response(
    JSON.stringify({
      ok: true,
      underwriting,
      settlement: gate.settlement,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'PAYMENT-RESPONSE': gate.paymentResponseHeader,
      },
    }
  );
}
