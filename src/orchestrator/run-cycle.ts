import { runNaiveComparator, type NaiveComparatorResult } from '@/agents/naive-comparator';
import { runRedTeamCritic, type PaidCorroborationFn } from '@/agents/red-team';
import {
  DEFAULT_STRATEGIST_IDENTITIES,
  runCompetingStrategists,
  type StrategistIdentityMap,
} from '@/agents/strategists';
import { RISK_DEFAULTS } from '@/core/constants';
import { DEFAULT_STRATEGIST_SCORES, type StrategistScores } from '@/core/reputation';
import {
  ChaosConfigSchema,
  EnsPolicySnapshotSchema,
  HcsAuditMessageSchema,
  type ChaosMode,
  type DeterministicVerdict,
  type EnsPolicySnapshot,
  type HcsAuditMessage,
  type MarketSnapshot,
  type RedTeamVerdict,
  type StrategistProposal,
} from '@/core/schemas';
import { evaluateDeterministicVerdict } from '@/core/sizing-engine';
import {
  buildHashScanTopicUrl,
  getConfiguredHcsTopicId,
} from '@/hedera/client';
import { logVerdictToHcs, type HcsSubmissionReceipt } from '@/hedera/hcs-audit';
import { createHitlEscalation, type HitlEscalationResult } from '@/hedera/hitl';
import {
  executeGuardedSaucerSwapTrade,
  type GuardedSwapExecutionResult,
} from '@/hedera/tools';
import { buildMarketSnapshot } from '@/perception/snapshot';
import { buildHashScanTxUrl } from '@/x402/blocky402-client';

export interface RunCycleOptions {
  chaosMode?: ChaosMode;
  injectedHeadline?: string;
  oracleSpikePercent?: number;
  drawdownBudgetUsd?: number;
  /** Injectable for Block 4 live Sepolia ENSv2 resolution (and unit tests) */
  ensPolicy?: EnsPolicySnapshot;
  /** Injectable for Block 4 live ERC-8004 ReputationRegistry scores */
  reputationScores?: StrategistScores;
  identities?: StrategistIdentityMap;
  /** Injectable for tests; defaults to live Blocky402 x402 corroboration */
  paidCorroborationFn?: PaidCorroborationFn;
  /** Skip HCS logging only in pure offline tests */
  skipHcsLogging?: boolean;
}

export interface CycleExecutionResult {
  cycleId: string;
  startedAt: number;
  completedAt: number;
  ensPolicy: EnsPolicySnapshot;
  snapshot: MarketSnapshot;
  naiveComparator: NaiveComparatorResult;
  proposals: [StrategistProposal, StrategistProposal, StrategistProposal];
  redTeam: RedTeamVerdict;
  verdict: DeterministicVerdict;
  policyStatus: 'ALLOWED_AUTONOMOUS' | 'ESCALATED_HITL' | 'BLOCKED_BY_POLICY';
  llmTelemetry: {
    model: string;
    liveGeminiCount: number;
    fallbackCount: number;
    sources: {
      macro: 'gemini-live' | 'fallback';
      event: 'gemini-live' | 'fallback';
      orderbook: 'gemini-live' | 'fallback';
      naive: 'gemini-live' | 'fallback';
    };
  };
  swapExecution: GuardedSwapExecutionResult | null;
  hitlEscalation: HitlEscalationResult | null;
  hcsMessage: HcsAuditMessage;
  hcsReceipt: HcsSubmissionReceipt | null;
  proofLinks: {
    x402TxUrl: string | null;
    execTxUrl: string | null;
    scheduleUrl: string | null;
    hcsTopicUrl: string | null;
    hcsTxUrl: string | null;
  };
}

/**
 * Default governance policy seam for Block 3 before Block 4 wires live Sepolia ENSv2 reads.
 * Explicitly flags `resolvedFromChain: false` so UI & audits never misrepresent defaults as on-chain ENS.
 */
export function getDefaultEnsPolicySeam(): EnsPolicySnapshot {
  return EnsPolicySnapshotSchema.parse({
    parentDomain: process.env.ENS_PARENT_DOMAIN?.trim() || 'verdictswarm.eth',
    maxNotionalUsd: RISK_DEFAULTS.DEFAULT_MAX_AUTONOMOUS_NOTIONAL_USD,
    minRewardToRisk: RISK_DEFAULTS.DEFAULT_MIN_REWARD_TO_RISK,
    hcsTopicId: getConfiguredHcsTopicId() || 'unprovisioned',
    resolvedFromChain: false,
    resolvedAt: Math.floor(Date.now() / 1000),
  });
}

/**
 * Master 4-stage Verdict Swarm execution pipeline shared by BOTH autonomous runs
 * and every UI/REST API route (enforcing AGENTS.md Hard Invariant #2: Single Policy Path).
 */
export async function runVerdictCycle(
  options: RunCycleOptions = {}
): Promise<CycleExecutionResult> {
  const startedAt = Math.floor(Date.now() / 1000);
  const cycleId = `vs-${Date.now()}`;
  const chaosMode: ChaosMode = options.chaosMode ?? 'NONE';
  const ensPolicy = options.ensPolicy ?? getDefaultEnsPolicySeam();
  const reputationScores = options.reputationScores ?? { ...DEFAULT_STRATEGIST_SCORES };
  const identities = options.identities ?? DEFAULT_STRATEGIST_IDENTITIES;

  const chaosConfig = ChaosConfigSchema.parse({
    enabled: chaosMode !== 'NONE',
    mode: chaosMode,
    injectedHeadline: options.injectedHeadline,
    oracleSpikePercent: options.oracleSpikePercent,
  });

  // Institutional drawdown budget:
  // - Standard live cycle: $500 (clean high-conviction size lands ~$100-$220 <= $250 autonomous cap)
  // - HIGH_VALUE_ESCALATION chaos trigger: $1600 (clean high-conviction size naturally crosses $250 -> HITL)
  const drawdownBudgetUsd =
    options.drawdownBudgetUsd ?? (chaosMode === 'HIGH_VALUE_ESCALATION' ? 1600 : 500);

  // Stage 1: Live Layer 1 Perception (Pyth Pro Lazer, Chainlink, SaucerSwap V3 REST, News/Chaos)
  const snapshot = await buildMarketSnapshot(chaosConfig);

  // Stage 2a: Isolated Parallel Gemini Strategists + Naive Single-Agent Comparator
  const [proposals, naiveComparator] = await Promise.all([
    runCompetingStrategists(snapshot, identities),
    runNaiveComparator(snapshot),
  ]);

  // Stage 2b: Adversarial Red-Team Critic + EVOI Data Gate -> Live Blocky402 x402
  const candidateNotionalUsd =
    chaosMode === 'HIGH_VALUE_ESCALATION'
      ? Math.max(ensPolicy.maxNotionalUsd * 1.6, 400)
      : Math.min(ensPolicy.maxNotionalUsd * 0.8, 200);

  const redTeam = await runRedTeamCritic({
    cycleId,
    snapshot,
    proposals,
    reputationScores,
    candidateNotionalUsd,
    paidCorroborationFn: options.paidCorroborationFn,
  });

  // Stage 3: Pure Deterministic Decision & Position Sizing Hub (LLMs Reason, Math Decides)
  const verdict = evaluateDeterministicVerdict({
    snapshot,
    proposals,
    redTeam,
    reputationScores,
    ensPolicy,
    drawdownBudgetUsd,
  });

  // Stage 4: HAK v4 BaseTransactionTool + VerdictSwarmGuardrailPolicy + HcsAuditTrailHook
  const activeTopicId = /^0\.0\.\d+$/.test(ensPolicy.hcsTopicId)
    ? ensPolicy.hcsTopicId
    : getConfiguredHcsTopicId();

  let policyStatus: CycleExecutionResult['policyStatus'] = 'BLOCKED_BY_POLICY';
  let swapExecution: GuardedSwapExecutionResult | null = null;
  let hitlEscalation: HitlEscalationResult | null = null;

  if (verdict.verdict === 'APPROVE_AUTONOMOUS') {
    swapExecution = await executeGuardedSaucerSwapTrade(
      {
        cycleId,
        direction: verdict.direction,
        notionalUsd: verdict.computedSizeUsd,
        maxAutonomousNotionalUsd: verdict.maxAutonomousNotionalUsd,
        oracleDivergencePct: verdict.oracleDivergencePct,
        provenancePassed: redTeam.provenancePassed,
        attackDetected: redTeam.attackDetected,
        rewardToRisk: verdict.rewardToRiskRatio,
        minRewardToRisk: ensPolicy.minRewardToRisk,
      },
      { hcsTopicId: activeTopicId }
    );
    policyStatus = swapExecution.blockedByPolicy
      ? 'BLOCKED_BY_POLICY'
      : 'ALLOWED_AUTONOMOUS';
  } else if (verdict.verdict === 'ESCALATE_HITL') {
    hitlEscalation = await createHitlEscalation(
      {
        cycleId,
        direction: verdict.direction,
        notionalUsd: verdict.computedSizeUsd,
        maxAutonomousNotionalUsd: verdict.maxAutonomousNotionalUsd,
        oracleDivergencePct: verdict.oracleDivergencePct,
        provenancePassed: redTeam.provenancePassed,
        attackDetected: redTeam.attackDetected,
        rewardToRisk: verdict.rewardToRiskRatio,
        minRewardToRisk: ensPolicy.minRewardToRisk,
      },
      { hcsTopicId: activeTopicId }
    );
    policyStatus = hitlEscalation.blockedByPolicy
      ? 'BLOCKED_BY_POLICY'
      : 'ESCALATED_HITL';
  } else {
    // Even on DECLINE, run the single-policy-path check through ExecuteSaucerSwapTradeTool
    // so VerdictSwarmGuardrailPolicy actively blocks execution at preToolExecutionHook ($0 moved).
    swapExecution = await executeGuardedSaucerSwapTrade(
      {
        cycleId,
        direction: verdict.direction,
        notionalUsd: verdict.computedSizeUsd,
        maxAutonomousNotionalUsd: verdict.maxAutonomousNotionalUsd,
        oracleDivergencePct: verdict.oracleDivergencePct,
        provenancePassed: redTeam.provenancePassed,
        attackDetected: redTeam.attackDetected,
        rewardToRisk: verdict.rewardToRiskRatio,
        minRewardToRisk: ensPolicy.minRewardToRisk,
      },
      { hcsTopicId: activeTopicId }
    );
    policyStatus = 'BLOCKED_BY_POLICY';
  }

  // Stage 4b: Immutable Structured JSON Audit Trail to Hedera Consensus Service (HCS)
  const hcsMessage = HcsAuditMessageSchema.parse({
    v: '1.0',
    cycleId,
    ts: Math.floor(Date.now() / 1000),
    snapshotHash: snapshot.sha256,
    chaosMode,
    verdict: verdict.verdict,
    direction: verdict.direction,
    sizeUsd: verdict.computedSizeUsd,
    jsd: Number(verdict.jsDivergence.toFixed(4)),
    oracleDivPct: Number(verdict.oracleDivergencePct.toFixed(4)),
    evoiUsd: Number(redTeam.evoiGate.evoiUsd.toFixed(4)),
    x402Paid: redTeam.x402Executed,
    x402Tx: redTeam.x402TxHash ?? null,
    execTx: swapExecution?.transactionId ?? null,
    scheduleId: hitlEscalation?.record?.scheduleId ?? null,
    fooledAgents: redTeam.fooledAgents,
  });

  let hcsReceipt: HcsSubmissionReceipt | null = null;
  if (!options.skipHcsLogging && /^0\.0\.\d+$/.test(activeTopicId)) {
    try {
      hcsReceipt = await logVerdictToHcs(hcsMessage, activeTopicId);
    } catch (err) {
      console.warn('[orchestrator] HCS logging warning:', err instanceof Error ? err.message : err);
    }
  }

  const completedAt = Math.floor(Date.now() / 1000);
  const sources = {
    macro: proposals[0].executionSource ?? 'fallback',
    event: proposals[1].executionSource ?? 'fallback',
    orderbook: proposals[2].executionSource ?? 'fallback',
    naive: naiveComparator.executionSource ?? 'fallback',
  } as const;
  const allSources = Object.values(sources);
  const liveGeminiCount = allSources.filter((s) => s === 'gemini-live').length;
  const fallbackCount = allSources.length - liveGeminiCount;

  return {
    cycleId,
    startedAt,
    completedAt,
    ensPolicy,
    snapshot,
    naiveComparator,
    proposals,
    redTeam,
    verdict,
    policyStatus,
    llmTelemetry: {
      model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      liveGeminiCount,
      fallbackCount,
      sources,
    },
    swapExecution,
    hitlEscalation,
    hcsMessage,
    hcsReceipt,
    proofLinks: {
      x402TxUrl: redTeam.x402TxHash ? buildHashScanTxUrl(redTeam.x402TxHash) : null,
      execTxUrl: swapExecution?.hashscanTxUrl ?? null,
      scheduleUrl: hitlEscalation?.record?.hashscanScheduleUrl ?? null,
      hcsTopicUrl: /^0\.0\.\d+$/.test(activeTopicId) ? buildHashScanTopicUrl(activeTopicId) : null,
      hcsTxUrl: hcsReceipt?.hashscanTxUrl ?? null,
    },
  };
}
