import { AgentMode, type ReturnBytesResult } from '@hashgraph/hedera-agent-kit';
import { RISK_DEFAULTS } from '@/core/constants';
import type { EnsPolicySnapshot } from '@/core/schemas';
import {
  buildHashScanScheduleUrl,
  buildHashScanTxUrl,
  getConfiguredHcsTopicId,
  getHumanCosignerClient,
  getHumanCosignerConfig,
  getMirrorNodeBaseUrl,
  getOperatorClient,
  getOperatorConfig,
} from './client';
import {
  fetchHcsAuditStream,
  logHitlDecisionToHcs,
  type HcsAuditStreamResponse,
  type HcsSubmissionReceipt,
} from './hcs-audit';
import {
  getHitlRecord,
  listHitlRecords,
  reconcileHitlQueueFromChain,
  updateHitlRecord,
  upsertHitlRecord,
  type HitlReturnBytesPayload,
  type MirrorScheduleSnapshot,
  type PendingHitlRecord,
} from './hitl-store';
import {
  evaluateGuardrailDecision,
  VERDICT_SWARM_TOOL_NAMES,
} from './policies';
import {
  createHakExecutionContext,
  CreateScheduledTradeTool,
  DeleteScheduledTradeTool,
  executeGuardedSaucerSwapTrade,
  SignScheduledTradeTool,
  type CreateScheduledTradeParams,
  type GuardedSwapExecutionResult,
} from './tools';

export type MirrorScheduleStatus = MirrorScheduleSnapshot;

interface MirrorScheduleApiItem {
  schedule_id?: string;
  creator_account_id?: string;
  payer_account_id?: string;
  memo?: string;
  deleted?: boolean;
  executed_timestamp?: string | null;
  consensus_timestamp?: string | null;
  signatures?: unknown[];
}

function mapMirrorSchedule(
  data: MirrorScheduleApiItem,
  fallbackId?: string
): MirrorScheduleStatus {
  return {
    scheduleId: data.schedule_id || fallbackId || '',
    creatorAccountId: data.creator_account_id ?? null,
    payerAccountId: data.payer_account_id ?? null,
    memo: data.memo ?? '',
    deleted: Boolean(data.deleted),
    executedTimestamp: data.executed_timestamp ?? null,
    signaturesCount: Array.isArray(data.signatures) ? data.signatures.length : 0,
    consensusTimestamp: data.consensus_timestamp ?? null,
  };
}

/**
 * Queries Hedera Mirror Node for the live on-chain status of a single Scheduled Transaction.
 */
export async function fetchMirrorScheduleStatus(
  scheduleId: string
): Promise<MirrorScheduleStatus | null> {
  try {
    const url = `${getMirrorNodeBaseUrl()}/api/v1/schedules/${encodeURIComponent(scheduleId)}`;
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const data = (await res.json()) as MirrorScheduleApiItem;
    return mapMirrorSchedule(data, scheduleId);
  } catch {
    return null;
  }
}

/**
 * Fetches recent `VerdictSwarm HITL` Scheduled Transactions created by the Operator
 * directly from the Hedera Mirror Node so Vercel serverless cold starts never lose pending schedules.
 */
export async function fetchRecentOperatorHitlSchedules(
  operatorAccountId: string,
  limit = 25
): Promise<MirrorScheduleStatus[]> {
  try {
    const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
    const url = `${getMirrorNodeBaseUrl()}/api/v1/schedules?account.id=${encodeURIComponent(operatorAccountId)}&order=desc&limit=${safeLimit}`;
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return [];
    const body = (await res.json()) as { schedules?: MirrorScheduleApiItem[] };
    return (body.schedules ?? [])
      .map((item) => mapMirrorSchedule(item))
      .filter(
        (item) =>
          Boolean(item.scheduleId) &&
          item.creatorAccountId === operatorAccountId &&
          item.memo.startsWith('VerdictSwarm HITL')
      );
  } catch {
    return [];
  }
}

interface ScheduleCreateToolEnvelope {
  raw?: {
    status?: string;
    transactionId?: string;
    scheduleId?: { toString(): string } | string | null;
    error?: string;
  };
  humanMessage?: string;
  metadata?: {
    executionHbar?: number;
    tinybars?: string;
    humanTreasuryAccountId?: string;
  };
}

interface ReturnBytesToolEnvelope {
  raw?: ReturnBytesResult & { error?: string };
  humanMessage?: string;
}

interface ScheduleSignToolEnvelope {
  raw?: {
    status?: string;
    transactionId?: string;
    error?: string;
  };
  humanMessage?: string;
}

export interface HitlEscalationResult {
  created: boolean;
  blockedByPolicy: boolean;
  policyReasons: string[];
  record: PendingHitlRecord | null;
  humanMessage: string;
  error?: string;
}

/**
 * Locally freezes an inspectable HAK v4 `AgentMode.RETURN_BYTES` payload for
 * the Human Co-Signer's `ScheduleSignTransaction` (zero network fee).
 * Note: `enableHcsHook: false` because HAK v4 `HcsAuditTrailHook` rejects `RETURN_BYTES`.
 */
async function captureReturnBytesForSchedule(params: {
  scheduleId: string;
  cycleId: string;
  notionalUsd: number;
  attackDetected: boolean;
  provenancePassed: boolean;
  oracleDivergencePct: number;
}): Promise<HitlReturnBytesPayload | null> {
  try {
    const humanCfg = getHumanCosignerConfig();
    const signTool = new SignScheduledTradeTool();
    const { context: returnBytesCtx } = createHakExecutionContext({
      mode: AgentMode.RETURN_BYTES,
      accountId: humanCfg.accountId,
      enableHcsHook: false,
    });
    const bytesRes = (await signTool.execute(getHumanCosignerClient(), returnBytesCtx, {
      scheduleId: params.scheduleId,
      cycleId: params.cycleId,
      notionalUsd: params.notionalUsd,
      attackDetected: params.attackDetected,
      provenancePassed: params.provenancePassed,
      oracleDivergencePct: params.oracleDivergencePct,
    })) as ReturnBytesToolEnvelope;

    if (bytesRes.raw?.bytes) {
      return {
        bytesBase64: Buffer.from(bytesRes.raw.bytes).toString('base64'),
        transactionId: bytesRes.raw.transactionId,
        payerAccountId: bytesRes.raw.payerAccountId,
        type: bytesRes.raw.type,
        expiresAt: bytesRes.raw.expiresAt,
        memo: bytesRes.raw.memo ?? '',
      };
    }
  } catch (err) {
    console.warn(
      '[hitl] RETURN_BYTES capture warning:',
      err instanceof Error ? err.message : err
    );
  }
  return null;
}

/**
 * Hydrates the full HITL queue by reconciling warm in-memory state with live
 * Hedera Mirror Node schedules and immutable HCS verdict/resolution logs.
 * Ensures pending schedules remain visible and co-signable across Vercel cold starts.
 */
export async function hydrateHitlQueueFromChain(options?: {
  auditStream?: HcsAuditStreamResponse | null;
  hcsTopicId?: string;
  ensPolicy?: Pick<EnsPolicySnapshot, 'maxNotionalUsd' | 'minRewardToRisk'> | null;
  limit?: number;
}): Promise<PendingHitlRecord[]> {
  const inMemoryRecords = listHitlRecords();

  let operatorAccountId = process.env.HEDERA_ACCOUNT_ID?.trim() || '';
  let humanCosignerAccountId = process.env.HEDERA_HUMAN_ACCOUNT_ID?.trim() || '';
  try {
    operatorAccountId = getOperatorConfig().accountId;
  } catch {
    // Allow graceful fallback if unconfigured in pure local UI checks
  }
  try {
    humanCosignerAccountId = getHumanCosignerConfig().accountId;
  } catch {
    // Allow graceful fallback
  }

  if (!operatorAccountId) {
    return inMemoryRecords;
  }

  let auditStream = options?.auditStream ?? null;
  if (!auditStream) {
    const topicId = options?.hcsTopicId?.trim() || getConfiguredHcsTopicId();
    if (/^0\.0\.\d+$/.test(topicId)) {
      auditStream = await fetchHcsAuditStream(topicId, options?.limit ?? 100).catch(() => null);
    }
  }

  const mirrorSchedules = await fetchRecentOperatorHitlSchedules(
    operatorAccountId,
    options?.limit ?? 25
  );

  // Also fetch live Mirror status for any HCS/memory schedule not present in the recent-25 list
  const fetchedIds = new Set(mirrorSchedules.map((s) => s.scheduleId));
  const extraIds = new Set<string>();
  for (const rec of inMemoryRecords) {
    if (!fetchedIds.has(rec.scheduleId)) extraIds.add(rec.scheduleId);
  }
  for (const v of auditStream?.verdicts ?? []) {
    if (v.payload.verdict === 'ESCALATE_HITL' && v.payload.scheduleId && !fetchedIds.has(v.payload.scheduleId)) {
      extraIds.add(v.payload.scheduleId);
    }
  }

  const extraSnapshots = await Promise.all(
    Array.from(extraIds)
      .slice(0, 10)
      .map((sid) => fetchMirrorScheduleStatus(sid))
  );
  for (const snap of extraSnapshots) {
    if (snap) mirrorSchedules.push(snap);
  }

  const reconciled = reconcileHitlQueueFromChain({
    inMemoryRecords,
    mirrorSchedules,
    hcsVerdicts: auditStream?.verdicts ?? [],
    hcsHitlEvents: auditStream?.hitlEvents ?? [],
    operatorAccountId,
    humanCosignerAccountId: humanCosignerAccountId || operatorAccountId,
    defaultMaxAutonomousNotionalUsd:
      options?.ensPolicy?.maxNotionalUsd ?? RISK_DEFAULTS.DEFAULT_MAX_AUTONOMOUS_NOTIONAL_USD,
    defaultMinRewardToRisk:
      options?.ensPolicy?.minRewardToRisk ?? RISK_DEFAULTS.DEFAULT_MIN_REWARD_TO_RISK,
  });

  // Locally re-derive inspectable RETURN_BYTES for cold-start PENDING schedules (capped at 5)
  let returnBytesHydratedCount = 0;
  for (const rec of reconciled) {
    if (rec.status === 'PENDING' && !rec.returnBytes && returnBytesHydratedCount < 5) {
      rec.returnBytes = await captureReturnBytesForSchedule({
        scheduleId: rec.scheduleId,
        cycleId: rec.cycleId,
        notionalUsd: rec.notionalUsd,
        attackDetected: rec.attackDetected,
        provenancePassed: rec.provenancePassed,
        oracleDivergencePct: rec.oracleDivergencePct,
      });
      returnBytesHydratedCount += 1;
    }
    upsertHitlRecord(rec);
  }

  return reconciled;
}

/**
 * Hydrates a single HITL schedule record on a serverless cold start from Mirror Node + HCS.
 */
export async function hydrateSingleHitlRecordFromChain(
  scheduleId: string,
  options?: {
    hcsTopicId?: string;
    ensPolicy?: Pick<EnsPolicySnapshot, 'maxNotionalUsd' | 'minRewardToRisk'> | null;
    mirrorStatus?: MirrorScheduleStatus | null;
  }
): Promise<PendingHitlRecord | null> {
  const trimmed = scheduleId.trim();
  const mirror = options?.mirrorStatus ?? (await fetchMirrorScheduleStatus(trimmed));
  if (!mirror) return null;

  const operatorCfg = getOperatorConfig();
  const humanCfg = getHumanCosignerConfig();
  if (
    mirror.creatorAccountId !== operatorCfg.accountId ||
    !mirror.memo.startsWith('VerdictSwarm HITL')
  ) {
    return null;
  }

  const topicId = options?.hcsTopicId?.trim() || getConfiguredHcsTopicId();
  const auditStream = /^0\.0\.\d+$/.test(topicId)
    ? await fetchHcsAuditStream(topicId, 100).catch(() => null)
    : null;

  const existing = getHitlRecord(trimmed);
  const reconciled = reconcileHitlQueueFromChain({
    inMemoryRecords: existing ? [existing] : [],
    mirrorSchedules: [mirror],
    hcsVerdicts: auditStream?.verdicts ?? [],
    hcsHitlEvents: auditStream?.hitlEvents ?? [],
    operatorAccountId: operatorCfg.accountId,
    humanCosignerAccountId: humanCfg.accountId,
    defaultMaxAutonomousNotionalUsd:
      options?.ensPolicy?.maxNotionalUsd ?? RISK_DEFAULTS.DEFAULT_MAX_AUTONOMOUS_NOTIONAL_USD,
    defaultMinRewardToRisk:
      options?.ensPolicy?.minRewardToRisk ?? RISK_DEFAULTS.DEFAULT_MIN_REWARD_TO_RISK,
  });

  const matched = reconciled.find((r) => r.scheduleId === trimmed) ?? null;
  if (matched) {
    upsertHitlRecord(matched);
  }
  return matched;
}

/**
 * Creates a genuinely pending Native Hedera Scheduled Transaction (requiring
 * Human Co-Signer approval before execution) AND captures the inspectable
 * HAK v4 `AgentMode.RETURN_BYTES` base64 payload for non-custodial review.
 */
export async function createHitlEscalation(
  params: CreateScheduledTradeParams,
  options?: { hcsTopicId?: string }
): Promise<HitlEscalationResult> {
  const preEval = evaluateGuardrailDecision(
    params,
    VERDICT_SWARM_TOOL_NAMES.CREATE_SCHEDULED_TRADE
  );

  const operatorClient = getOperatorClient();
  const operatorCfg = getOperatorConfig();
  const humanCfg = getHumanCosignerConfig();

  const createTool = new CreateScheduledTradeTool();
  const { context: autoContext } = createHakExecutionContext({
    mode: AgentMode.AUTONOMOUS,
    accountId: operatorCfg.accountId,
    hcsTopicId: options?.hcsTopicId,
  });

  const createRes = (await createTool.execute(
    operatorClient,
    autoContext,
    params
  )) as ScheduleCreateToolEnvelope;

  const isPolicyBlock =
    createRes.raw?.status === 'ERROR' &&
    typeof createRes.raw?.error === 'string' &&
    createRes.raw.error.includes('blocked by policy');

  if (createRes.raw?.status !== 'SUCCESS' || !createRes.raw?.scheduleId) {
    return {
      created: false,
      blockedByPolicy: isPolicyBlock,
      policyReasons: isPolicyBlock ? preEval.reasons : [],
      record: null,
      humanMessage: createRes.humanMessage || createRes.raw?.error || 'Failed to create scheduled trade',
      error: createRes.raw?.error || 'ScheduleCreateTransaction did not return a scheduleId',
    };
  }

  const scheduleId =
    typeof createRes.raw.scheduleId === 'string'
      ? createRes.raw.scheduleId
      : createRes.raw.scheduleId.toString();
  const scheduleCreateTxId = createRes.raw.transactionId ?? '';

  const returnBytesPayload = await captureReturnBytesForSchedule({
    scheduleId,
    cycleId: params.cycleId,
    notionalUsd: params.notionalUsd,
    attackDetected: params.attackDetected,
    provenancePassed: params.provenancePassed,
    oracleDivergencePct: params.oracleDivergencePct,
  });

  const record: PendingHitlRecord = upsertHitlRecord({
    cycleId: params.cycleId,
    scheduleId,
    scheduleCreateTxId,
    hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
    hashscanCreateTxUrl: buildHashScanTxUrl(scheduleCreateTxId),
    direction: params.direction,
    notionalUsd: params.notionalUsd,
    maxAutonomousNotionalUsd: params.maxAutonomousNotionalUsd,
    executionHbar: createRes.metadata?.executionHbar ?? 0,
    oracleDivergencePct: params.oracleDivergencePct,
    provenancePassed: params.provenancePassed,
    attackDetected: params.attackDetected,
    rewardToRisk: params.rewardToRisk,
    minRewardToRisk: params.minRewardToRisk,
    humanCosignerAccountId: humanCfg.accountId,
    returnBytes: returnBytesPayload,
    status: 'PENDING',
    createdAt: Math.floor(Date.now() / 1000),
    hydratedFromChain: false,
    hasFullRiskMetadata: true,
  });

  return {
    created: true,
    blockedByPolicy: false,
    policyReasons: [],
    record,
    humanMessage: createRes.humanMessage ?? `Created pending HITL schedule ${scheduleId}`,
  };
}

export interface HitlApprovalResult {
  approved: boolean;
  scheduleId: string;
  signTxId: string | null;
  hashscanSignTxUrl: string | null;
  hashscanScheduleUrl: string;
  mirrorStatus: MirrorScheduleStatus | null;
  swapResult: GuardedSwapExecutionResult | null;
  hcsReceipt: HcsSubmissionReceipt | null;
  record: PendingHitlRecord | null;
  error?: string;
}

/**
 * Approves a pending HITL Hedera Scheduled Transaction using the Human Co-Signer
 * via `SignScheduledTradeTool` (HAK v4 `AbstractPolicy` + `HcsAuditTrailHook`),
 * executes the authorized SaucerSwap V2 trade with `humanApprovedScheduleId` when
 * verified risk parameters are present (warm memory or HCS cold-start hydration),
 * and logs the immutable approval event to HCS.
 */
export async function approveHitlEscalation(input: {
  scheduleId: string;
  executeSwapAfterSign?: boolean;
  hcsTopicId?: string;
  maxAutonomousNotionalUsd?: number;
  minRewardToRisk?: number;
}): Promise<HitlApprovalResult> {
  const scheduleId = input.scheduleId.trim();
  let activeRecord = getHitlRecord(scheduleId) ?? null;

  // Always check live Mirror Node state and hydrate from Mirror + HCS on serverless cold starts
  const preMirror = await fetchMirrorScheduleStatus(scheduleId);
  if (!activeRecord && !preMirror) {
    return {
      approved: false,
      scheduleId,
      signTxId: null,
      hashscanSignTxUrl: null,
      hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
      mirrorStatus: null,
      swapResult: null,
      hcsReceipt: null,
      record: null,
      error: `Schedule ${scheduleId} not found in HITL store or Hedera Mirror Node`,
    };
  }

  if (preMirror?.deleted) {
    return {
      approved: false,
      scheduleId,
      signTxId: null,
      hashscanSignTxUrl: null,
      hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
      mirrorStatus: preMirror,
      swapResult: null,
      hcsReceipt: null,
      record: activeRecord,
      error: `Schedule ${scheduleId} was already deleted/rejected on-chain`,
    };
  }

  if (preMirror?.executedTimestamp) {
    return {
      approved: false,
      scheduleId,
      signTxId: null,
      hashscanSignTxUrl: null,
      hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
      mirrorStatus: preMirror,
      swapResult: null,
      hcsReceipt: null,
      record: activeRecord,
      error: `Schedule ${scheduleId} was already co-signed & executed on-chain at ${preMirror.executedTimestamp}`,
    };
  }

  if (!activeRecord && preMirror) {
    const operatorCfg = getOperatorConfig();
    if (
      preMirror.creatorAccountId !== operatorCfg.accountId ||
      !preMirror.memo.startsWith('VerdictSwarm HITL')
    ) {
      return {
        approved: false,
        scheduleId,
        signTxId: null,
        hashscanSignTxUrl: null,
        hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
        mirrorStatus: preMirror,
        swapResult: null,
        hcsReceipt: null,
        record: null,
        error: `Refused cold-start co-sign: schedule ${scheduleId} creator (${preMirror.creatorAccountId}) or memo ("${preMirror.memo}") does not match VerdictSwarm HITL`,
      };
    }

    activeRecord = await hydrateSingleHitlRecordFromChain(scheduleId, {
      hcsTopicId: input.hcsTopicId,
      ensPolicy: {
        maxNotionalUsd:
          input.maxAutonomousNotionalUsd ?? RISK_DEFAULTS.DEFAULT_MAX_AUTONOMOUS_NOTIONAL_USD,
        minRewardToRisk: input.minRewardToRisk ?? RISK_DEFAULTS.DEFAULT_MIN_REWARD_TO_RISK,
      },
      mirrorStatus: preMirror,
    });
  }

  const cycleId = activeRecord?.cycleId ?? `mirror-${scheduleId}`;
  const resolvedCap = input.maxAutonomousNotionalUsd ?? RISK_DEFAULTS.DEFAULT_MAX_AUTONOMOUS_NOTIONAL_USD;
  const notionalUsd = activeRecord?.notionalUsd ?? resolvedCap + 1;
  const humanClient = getHumanCosignerClient();
  const humanCfg = getHumanCosignerConfig();

  const signTool = new SignScheduledTradeTool();
  const { context: signCtx } = createHakExecutionContext({
    mode: AgentMode.AUTONOMOUS,
    accountId: humanCfg.accountId,
    hcsTopicId: input.hcsTopicId,
  });

  const signRes = (await signTool.execute(humanClient, signCtx, {
    scheduleId,
    cycleId,
    notionalUsd,
    attackDetected: activeRecord?.attackDetected ?? false,
    provenancePassed: activeRecord?.provenancePassed ?? true,
    oracleDivergencePct: activeRecord?.oracleDivergencePct ?? 0,
  })) as ScheduleSignToolEnvelope;

  if (signRes.raw?.status !== 'SUCCESS' || !signRes.raw?.transactionId) {
    return {
      approved: false,
      scheduleId,
      signTxId: signRes.raw?.transactionId ?? null,
      hashscanSignTxUrl: signRes.raw?.transactionId
        ? buildHashScanTxUrl(signRes.raw.transactionId)
        : null,
      hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
      mirrorStatus: preMirror,
      swapResult: null,
      hcsReceipt: null,
      record: activeRecord,
      error: signRes.raw?.error || signRes.humanMessage || 'ScheduleSignTransaction failed',
    };
  }

  const signTxId = signRes.raw.transactionId;

  // Execute the human-authorized SaucerSwap V2 trade ONLY when authentic risk parameters exist
  // (from warm memory or immutable HCS cold-start hydration — never fabricated!).
  let swapResult: GuardedSwapExecutionResult | null = null;
  if (
    input.executeSwapAfterSign !== false &&
    activeRecord &&
    activeRecord.hasFullRiskMetadata !== false
  ) {
    swapResult = await executeGuardedSaucerSwapTrade(
      {
        cycleId,
        direction: activeRecord.direction,
        notionalUsd: activeRecord.notionalUsd,
        maxAutonomousNotionalUsd: activeRecord.maxAutonomousNotionalUsd,
        oracleDivergencePct: activeRecord.oracleDivergencePct,
        provenancePassed: activeRecord.provenancePassed,
        attackDetected: activeRecord.attackDetected,
        rewardToRisk: activeRecord.rewardToRisk,
        minRewardToRisk: activeRecord.minRewardToRisk,
        humanApprovedScheduleId: scheduleId,
        humanApprovalSignTxId: signTxId,
        humanApprovalVerified: true,
      },
      { hcsTopicId: input.hcsTopicId }
    );
  }

  let hcsReceipt: HcsSubmissionReceipt | null = null;
  try {
    hcsReceipt = await logHitlDecisionToHcs(
      {
        cycleId,
        scheduleId,
        action: 'APPROVED',
        txId: signTxId,
        swapTxId: swapResult?.transactionId ?? null,
        note: `Human Co-Signer (${humanCfg.accountId}) co-signed ScheduleId ${scheduleId}${swapResult?.executed ? ` -> SaucerSwap V2 tx ${swapResult.transactionId}` : ''}`,
      },
      input.hcsTopicId
    );
  } catch (err) {
    console.warn('[hitl] HCS approval logging warning:', err instanceof Error ? err.message : err);
  }

  // Wait briefly for Mirror Node to reflect executed_timestamp
  await new Promise((r) => setTimeout(r, 2500));
  const postMirror = await fetchMirrorScheduleStatus(scheduleId);

  const updated = updateHitlRecord(scheduleId, {
    status: 'APPROVED',
    resolvedAt: Math.floor(Date.now() / 1000),
    approvalTxId: signTxId,
    hashscanApprovalTxUrl: buildHashScanTxUrl(signTxId),
    swapTxId: swapResult?.transactionId ?? null,
    hashscanSwapTxUrl: swapResult?.hashscanTxUrl ?? null,
    resolutionNote: 'Approved & co-signed on-chain by Human Co-Signer',
  });

  return {
    approved: true,
    scheduleId,
    signTxId,
    hashscanSignTxUrl: buildHashScanTxUrl(signTxId),
    hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
    mirrorStatus: postMirror,
    swapResult,
    hcsReceipt,
    record: updated ?? activeRecord,
  };
}

export interface HitlRejectionResult {
  rejected: boolean;
  scheduleId: string;
  deleteTxId: string | null;
  hashscanDeleteTxUrl: string | null;
  hashscanScheduleUrl: string;
  hcsReceipt: HcsSubmissionReceipt | null;
  record: PendingHitlRecord | null;
  error?: string;
}

/**
 * Rejects a pending HITL Hedera Scheduled Transaction by deleting it on-chain
 * via `ScheduleDeleteTransaction` (Operator adminKey) and logging the rejection to HCS.
 * Supports serverless cold starts via Mirror Node + HCS hydration & ownership validation.
 */
export async function rejectHitlEscalation(input: {
  scheduleId: string;
  reason?: string;
  hcsTopicId?: string;
  maxAutonomousNotionalUsd?: number;
  minRewardToRisk?: number;
}): Promise<HitlRejectionResult> {
  const scheduleId = input.scheduleId.trim();
  let activeRecord = getHitlRecord(scheduleId) ?? null;

  const preMirror = await fetchMirrorScheduleStatus(scheduleId);
  if (!activeRecord && !preMirror) {
    return {
      rejected: false,
      scheduleId,
      deleteTxId: null,
      hashscanDeleteTxUrl: null,
      hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
      hcsReceipt: null,
      record: null,
      error: `Schedule ${scheduleId} not found in HITL store or Hedera Mirror Node`,
    };
  }

  if (preMirror?.deleted) {
    return {
      rejected: false,
      scheduleId,
      deleteTxId: null,
      hashscanDeleteTxUrl: null,
      hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
      hcsReceipt: null,
      record: activeRecord,
      error: `Schedule ${scheduleId} was already deleted/rejected on-chain`,
    };
  }

  if (preMirror?.executedTimestamp) {
    return {
      rejected: false,
      scheduleId,
      deleteTxId: null,
      hashscanDeleteTxUrl: null,
      hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
      hcsReceipt: null,
      record: activeRecord,
      error: `Cannot reject schedule ${scheduleId}: already co-signed & executed on-chain`,
    };
  }

  if (!activeRecord && preMirror) {
    const operatorCfg = getOperatorConfig();
    if (
      preMirror.creatorAccountId !== operatorCfg.accountId ||
      !preMirror.memo.startsWith('VerdictSwarm HITL')
    ) {
      return {
        rejected: false,
        scheduleId,
        deleteTxId: null,
        hashscanDeleteTxUrl: null,
        hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
        hcsReceipt: null,
        record: null,
        error: `Refused cold-start reject: schedule ${scheduleId} creator (${preMirror.creatorAccountId}) or memo ("${preMirror.memo}") does not match VerdictSwarm HITL`,
      };
    }

    activeRecord = await hydrateSingleHitlRecordFromChain(scheduleId, {
      hcsTopicId: input.hcsTopicId,
      ensPolicy: {
        maxNotionalUsd:
          input.maxAutonomousNotionalUsd ?? RISK_DEFAULTS.DEFAULT_MAX_AUTONOMOUS_NOTIONAL_USD,
        minRewardToRisk: input.minRewardToRisk ?? RISK_DEFAULTS.DEFAULT_MIN_REWARD_TO_RISK,
      },
      mirrorStatus: preMirror,
    });
  }

  const cycleId = activeRecord?.cycleId ?? `mirror-${scheduleId}`;
  const note = input.reason?.trim() || 'Rejected by Human Risk Reviewer via HITL queue';

  let deleteTxId: string | null = null;
  try {
    const client = getOperatorClient();
    const operatorCfg = getOperatorConfig();
    const deleteTool = new DeleteScheduledTradeTool();
    const { context: deleteCtx } = createHakExecutionContext({
      mode: AgentMode.AUTONOMOUS,
      accountId: operatorCfg.accountId,
      hcsTopicId: input.hcsTopicId,
    });
    const deleteRes = (await deleteTool.execute(client, deleteCtx, {
      scheduleId,
      cycleId,
      reason: note,
    })) as ScheduleSignToolEnvelope;

    if (deleteRes.raw?.status !== 'SUCCESS' || !deleteRes.raw?.transactionId) {
      return {
        rejected: false,
        scheduleId,
        deleteTxId: deleteRes.raw?.transactionId ?? null,
        hashscanDeleteTxUrl: deleteRes.raw?.transactionId
          ? buildHashScanTxUrl(deleteRes.raw.transactionId)
          : null,
        hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
        hcsReceipt: null,
        record: activeRecord,
        error: deleteRes.raw?.error || deleteRes.humanMessage || 'DeleteScheduledTradeTool failed',
      };
    }
    deleteTxId = deleteRes.raw.transactionId;
  } catch (err) {
    return {
      rejected: false,
      scheduleId,
      deleteTxId: null,
      hashscanDeleteTxUrl: null,
      hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
      hcsReceipt: null,
      record: activeRecord,
      error: err instanceof Error ? err.message : 'ScheduleDeleteTransaction failed',
    };
  }

  let hcsReceipt: HcsSubmissionReceipt | null = null;
  try {
    hcsReceipt = await logHitlDecisionToHcs(
      {
        cycleId,
        scheduleId,
        action: 'REJECTED',
        txId: deleteTxId,
        swapTxId: null,
        note,
      },
      input.hcsTopicId
    );
  } catch (err) {
    console.warn('[hitl] HCS rejection logging warning:', err instanceof Error ? err.message : err);
  }

  const updated = updateHitlRecord(scheduleId, {
    status: 'REJECTED',
    resolvedAt: Math.floor(Date.now() / 1000),
    rejectTxId: deleteTxId,
    hashscanRejectTxUrl: buildHashScanTxUrl(deleteTxId),
    resolutionNote: note,
  });

  return {
    rejected: true,
    scheduleId,
    deleteTxId,
    hashscanDeleteTxUrl: buildHashScanTxUrl(deleteTxId),
    hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
    hcsReceipt,
    record: updated ?? activeRecord,
  };
}
