import { runNaiveComparator, type NaiveComparatorResult } from '@/agents/naive-comparator';
import { runRedTeamCritic, type PaidCorroborationFn } from '@/agents/red-team';
import {
  runCompetingStrategists,
  type StrategistIdentityMap,
} from '@/agents/strategists';
import { computeDynamicDrawdownBudgetUsd } from '@/core/ens-policy';
import {
  DEFAULT_STRATEGIST_SCORES,
  type StrategistScores,
} from '@/core/reputation';
import {
  ChaosConfigSchema,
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
import { computeRealizedVolatility } from '@/core/volatility';
import { resolveEnsGovernancePolicy } from '@/ens/resolver';
import {
  buildHashScanTopicUrl,
  buildHashScanTxUrl,
  getConfiguredHcsTopicId,
} from '@/hedera/client';
import {
  getConfiguredErc8004AgentIds,
  readLiveStrategistReputation,
  submitCycleReputationFeedback,
  type CycleReputationUpdateResult,
} from '@/hedera/erc8004';
import { logVerdictToHcs, type HcsSubmissionReceipt } from '@/hedera/hcs-audit';
import { createHitlEscalation, type HitlEscalationResult } from '@/hedera/hitl';
import {
  executeGuardedSaucerSwapTrade,
  type GuardedSwapExecutionResult,
} from '@/hedera/tools';
import { buildMarketSnapshot } from '@/perception/snapshot';

export type CycleStageKey = 'ens' | 'snapshot' | 'desks' | 'redteam' | 'math' | 'settlement';

export interface CycleProgressEvent {
  stageIndex: 0 | 1 | 2 | 3 | 4 | 5;
  stageKey: CycleStageKey;
  status: 'started' | 'completed';
  detail?: string;
  elapsedMs: number;
}

export interface RunCycleOptions {
  chaosMode?: ChaosMode;
  injectedHeadline?: string;
  oracleSpikePercent?: number;
  drawdownBudgetUsd?: number;
  /** Injectable for unit tests; defaults to live Sepolia ENSv2 resolution (zero hardcoding) */
  ensPolicy?: EnsPolicySnapshot;
  /** Injectable for unit tests; defaults to live Hedera ERC-8004 ReputationRegistry read */
  reputationScores?: StrategistScores;
  identities?: StrategistIdentityMap;
  /** Injectable for tests; defaults to live Blocky402 x402 corroboration */
  paidCorroborationFn?: PaidCorroborationFn;
  /** Injectable test hooks for deterministic orchestration testing (default to live implementations) */
  buildSnapshotFn?: typeof buildMarketSnapshot;
  runStrategistsFn?: typeof runCompetingStrategists;
  runNaiveFn?: typeof runNaiveComparator;
  executeSwapFn?: typeof executeGuardedSaucerSwapTrade;
  createHitlFn?: typeof createHitlEscalation;
  logHcsFn?: typeof logVerdictToHcs;
  submitReputationFn?: typeof submitCycleReputationFeedback;
  /** Skip HCS logging only in pure offline tests */
  skipHcsLogging?: boolean;
  /** Skip ERC-8004 ReputationRegistry writes only in pure offline tests */
  skipReputationWrite?: boolean;
  /** Optional real-time SSE stage progress hook */
  onProgress?: (event: CycleProgressEvent) => void;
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
  reputationSource: 'erc8004-live' | 'injected' | 'default-unprovisioned';
  reputationUpdate: CycleReputationUpdateResult | null;
  proofLinks: {
    x402TxUrl: string | null;
    execTxUrl: string | null;
    scheduleUrl: string | null;
    hcsTopicUrl: string | null;
    hcsTxUrl: string | null;
    erc8004TxUrls: string[];
  };
}

function buildDynamicIdentities(parentDomain: string): StrategistIdentityMap {
  const ids = getConfiguredErc8004AgentIds();
  const domain = parentDomain.trim().toLowerCase();
  return {
    macro: {
      ensName: `macro.${domain}`,
      erc8004AgentId: ids.macro ?? 'unprovisioned-macro',
    },
    event: {
      ensName: `event.${domain}`,
      erc8004AgentId: ids.event ?? 'unprovisioned-event',
    },
    orderbook: {
      ensName: `orderbook.${domain}`,
      erc8004AgentId: ids.orderbook ?? 'unprovisioned-orderbook',
    },
  };
}

/**
 * Master 4-stage Verdict Swarm execution pipeline shared by BOTH autonomous runs
 * and every UI/REST API route (enforcing AGENTS.md Hard Invariant #2: Single Policy Path
 * and Hard Invariant #3: Zero Hardcoded ENSv2 Values).
 */
export async function runVerdictCycle(
  options: RunCycleOptions = {}
): Promise<CycleExecutionResult> {
  const startedAtMs = Date.now();
  const startedAt = Math.floor(startedAtMs / 1000);
  const cycleId = `vs-${startedAtMs}`;
  const chaosMode: ChaosMode = options.chaosMode ?? 'NONE';

  const emitProgress = (
    stageIndex: CycleProgressEvent['stageIndex'],
    stageKey: CycleStageKey,
    status: 'started' | 'completed',
    detail?: string
  ) => {
    try {
      options.onProgress?.({
        stageIndex,
        stageKey,
        status,
        detail,
        elapsedMs: Date.now() - startedAtMs,
      });
    } catch {
      // Never let a telemetry listener break deterministic execution
    }
  };

  // Stage 0: Live Sepolia ENSv2 Governance Policy + Live Hedera ERC-8004 Reputation
  emitProgress(0, 'ens', 'started', 'Resolving Sepolia ENSv2 caps & Hedera ERC-8004 weights…');
  const ensPolicy = options.ensPolicy ?? (await resolveEnsGovernancePolicy());

  let reputationScores: StrategistScores;
  let reputationSource: CycleExecutionResult['reputationSource'];
  if (options.reputationScores) {
    reputationScores = { ...options.reputationScores };
    reputationSource = 'injected';
  } else {
    const liveRep = await readLiveStrategistReputation(ensPolicy.parentDomain);
    reputationScores =
      liveRep.source === 'erc8004-live' ? liveRep.scores : { ...DEFAULT_STRATEGIST_SCORES };
    reputationSource = liveRep.source;
  }

  const identities = options.identities ?? buildDynamicIdentities(ensPolicy.parentDomain);
  emitProgress(
    0,
    'ens',
    'completed',
    `${ensPolicy.parentDomain} · Cap $${ensPolicy.maxNotionalUsd} · R:R >= ${ensPolicy.minRewardToRisk}:1 (${reputationSource})`
  );

  const chaosConfig = ChaosConfigSchema.parse({
    enabled: chaosMode !== 'NONE',
    mode: chaosMode,
    injectedHeadline: options.injectedHeadline,
    oracleSpikePercent: options.oracleSpikePercent,
  });

  const buildSnapshotFn = options.buildSnapshotFn ?? buildMarketSnapshot;
  const runStrategistsFn = options.runStrategistsFn ?? runCompetingStrategists;
  const runNaiveFn = options.runNaiveFn ?? runNaiveComparator;
  const executeSwapFn = options.executeSwapFn ?? executeGuardedSaucerSwapTrade;
  const createHitlFn = options.createHitlFn ?? createHitlEscalation;
  const logHcsFn = options.logHcsFn ?? logVerdictToHcs;
  const submitReputationFn = options.submitReputationFn ?? submitCycleReputationFeedback;

  // Stage 1: Live Layer 1 Perception (Pyth Pro Lazer, Chainlink, SaucerSwap V3 REST, News/Chaos)
  emitProgress(1, 'snapshot', 'started', 'Capturing Pyth Pro Lazer, Chainlink & SaucerSwap V3 depth…');
  const snapshot = await buildSnapshotFn(chaosConfig);

  // Volatility-independent drawdown budget scaled strictly from resolved Sepolia risk.max_notional
  const realizedVolatility = computeRealizedVolatility(snapshot.hbarPriceHistory);
  const drawdownBudgetUsd =
    options.drawdownBudgetUsd ??
    computeDynamicDrawdownBudgetUsd({
      maxNotionalUsd: ensPolicy.maxNotionalUsd,
      chaosMode,
    });
  const hbarSpot = snapshot.pyth['HBAR/USD']?.price ?? snapshot.chainlink['HBAR/USD']?.price ?? 0;
  emitProgress(
    1,
    'snapshot',
    'completed',
    `HBAR $${hbarSpot.toFixed(4)} · σ=${(realizedVolatility * 100).toFixed(2)}% · Book #${snapshot.saucerswapV3.orderbookId}`
  );

  // Stage 2a: Isolated Parallel Gemini Strategists + Naive Single-Agent Comparator
  emitProgress(2, 'desks', 'started', 'Running 3 isolated Gemini desks + Naive comparator…');
  const [proposals, naiveComparator] = await Promise.all([
    runStrategistsFn(snapshot, identities),
    runNaiveFn(snapshot),
  ]);
  const liveCount = [
    proposals[0].executionSource,
    proposals[1].executionSource,
    proposals[2].executionSource,
    naiveComparator.executionSource,
  ].filter((s) => s === 'gemini-live').length;
  emitProgress(
    2,
    'desks',
    'completed',
    `${liveCount}/4 live Gemini · ${proposals.map((p) => `${p.agentRole}:${p.direction}`).join(' ')}`
  );

  // Stage 2b: Adversarial Red-Team Critic + EVOI Data Gate -> Live Blocky402 x402
  emitProgress(3, 'redteam', 'started', 'Running provenance audit, oracle spread & EVOI x402 gate…');
  const candidateNotionalUsd =
    chaosMode === 'HIGH_VALUE_ESCALATION'
      ? Math.max(ensPolicy.maxNotionalUsd * 1.85, 400)
      : Math.min(ensPolicy.maxNotionalUsd * 0.72, 200);

  const redTeam = await runRedTeamCritic({
    cycleId,
    snapshot,
    proposals,
    reputationScores,
    candidateNotionalUsd,
    paidCorroborationFn: options.paidCorroborationFn,
  });
  emitProgress(
    3,
    'redteam',
    'completed',
    `Oracle Δ ${redTeam.oracleMaxDivergencePct.toFixed(2)}% · EVOI $${redTeam.evoiGate.evoiUsd.toFixed(2)} (${
      redTeam.x402Executed ? `x402 PAID ${redTeam.x402FeePaidHbar} HBAR` : '$0 skipped'
    })`
  );

  // Stage 3: Pure Deterministic Decision & Position Sizing Hub (LLMs Reason, Math Decides)
  emitProgress(4, 'math', 'started', 'Computing JSD, realized volatility & deterministic S*…');
  const verdict = evaluateDeterministicVerdict({
    snapshot,
    proposals,
    redTeam,
    reputationScores,
    ensPolicy,
    drawdownBudgetUsd,
  });
  emitProgress(
    4,
    'math',
    'completed',
    `${verdict.verdict} · S*=$${verdict.computedSizeUsd.toFixed(2)} · JSD=${verdict.jsDivergence.toFixed(3)} · R:R=${verdict.rewardToRiskRatio.toFixed(2)}:1`
  );

  // Stage 4a: HAK v4 BaseTransactionTool + VerdictSwarmGuardrailPolicy + HcsAuditTrailHook
  emitProgress(
    5,
    'settlement',
    'started',
    `Executing HAK v4 policy, ${
      verdict.verdict === 'APPROVE_AUTONOMOUS'
        ? 'SaucerSwap V2'
        : verdict.verdict === 'ESCALATE_HITL'
          ? 'Hedera ScheduleCreate'
          : 'policy block'
    }, HCS & ERC-8004…`
  );
  const activeTopicId = /^0\.0\.\d+$/.test(ensPolicy.hcsTopicId)
    ? ensPolicy.hcsTopicId
    : getConfiguredHcsTopicId();

  let policyStatus: CycleExecutionResult['policyStatus'] = 'BLOCKED_BY_POLICY';
  let swapExecution: GuardedSwapExecutionResult | null = null;
  let hitlEscalation: HitlEscalationResult | null = null;

  if (verdict.verdict === 'APPROVE_AUTONOMOUS') {
    swapExecution = await executeSwapFn(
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
    hitlEscalation = await createHitlFn(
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
    swapExecution = await executeSwapFn(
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
    rr: Number(verdict.rewardToRiskRatio.toFixed(3)),
    minRr: Number(ensPolicy.minRewardToRisk.toFixed(3)),
    maxCapUsd: Number(ensPolicy.maxNotionalUsd.toFixed(2)),
    provOk: redTeam.provenancePassed,
    atk: redTeam.attackDetected,
    execHbar: hitlEscalation?.record?.executionHbar ?? swapExecution?.executionHbar ?? 0,
  });

  let hcsReceipt: HcsSubmissionReceipt | null = null;
  if (!options.skipHcsLogging && /^0\.0\.\d+$/.test(activeTopicId)) {
    try {
      hcsReceipt = await logHcsFn(hcsMessage, activeTopicId);
    } catch (err) {
      console.warn('[orchestrator] HCS logging warning:', err instanceof Error ? err.message : err);
    }
  }

  // Stage 4c: Post-Verdict ERC-8004 ReputationRegistry Feedback Anchored to HCS Sequence #
  let reputationUpdate: CycleReputationUpdateResult | null = null;
  if (
    !options.skipReputationWrite &&
    hcsReceipt &&
    (reputationSource === 'erc8004-live' || Boolean(options.submitReputationFn))
  ) {
    try {
      reputationUpdate = await submitReputationFn({
        cycleId,
        hcsTopicId: hcsReceipt.topicId,
        hcsSequenceNumber: hcsReceipt.sequenceNumber,
        verdict,
        redTeam,
        proposals,
        parentDomain: ensPolicy.parentDomain,
      });
    } catch (err) {
      console.warn(
        '[orchestrator] ERC-8004 reputation update warning:',
        err instanceof Error ? err.message : err
      );
    }
  }

  emitProgress(
    5,
    'settlement',
    'completed',
    hcsReceipt
      ? `${policyStatus} · HCS #${hcsReceipt.sequenceNumber}${
          hitlEscalation?.record?.scheduleId ? ` · Schedule ${hitlEscalation.record.scheduleId}` : ''
        }`
      : policyStatus
  );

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
    reputationSource,
    reputationUpdate,
    proofLinks: {
      x402TxUrl: redTeam.x402TxHash ? buildHashScanTxUrl(redTeam.x402TxHash) : null,
      execTxUrl: swapExecution?.hashscanTxUrl ?? null,
      scheduleUrl: hitlEscalation?.record?.hashscanScheduleUrl ?? null,
      hcsTopicUrl: /^0\.0\.\d+$/.test(activeTopicId) ? buildHashScanTopicUrl(activeTopicId) : null,
      hcsTxUrl: hcsReceipt?.hashscanTxUrl ?? null,
      erc8004TxUrls: reputationUpdate?.receipts.map((r) => r.hashscanTxUrl) ?? [],
    },
  };
}
