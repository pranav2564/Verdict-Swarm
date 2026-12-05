import { AgentMode, type ReturnBytesResult } from '@hashgraph/hedera-agent-kit';
import { ScheduleDeleteTransaction, ScheduleId } from '@hiero-ledger/sdk';
import { RISK_DEFAULTS } from '@/core/constants';
import {
  buildHashScanScheduleUrl,
  buildHashScanTxUrl,
  getHumanCosignerClient,
  getHumanCosignerConfig,
  getMirrorNodeBaseUrl,
  getOperatorClient,
  getOperatorConfig,
} from './client';
import { logHitlDecisionToHcs, type HcsSubmissionReceipt } from './hcs-audit';
import {
  getHitlRecord,
  updateHitlRecord,
  upsertHitlRecord,
  type HitlReturnBytesPayload,
  type PendingHitlRecord,
} from './hitl-store';
import {
  evaluateGuardrailDecision,
  VERDICT_SWARM_TOOL_NAMES,
} from './policies';
import {
  createHakExecutionContext,
  CreateScheduledTradeTool,
  executeGuardedSaucerSwapTrade,
  SignScheduledTradeTool,
  type CreateScheduledTradeParams,
  type GuardedSwapExecutionResult,
} from './tools';

export interface MirrorScheduleStatus {
  scheduleId: string;
  creatorAccountId: string | null;
  payerAccountId: string | null;
  memo: string;
  deleted: boolean;
  executedTimestamp: string | null;
  signaturesCount: number;
}

/**
 * Queries Hedera Testnet Mirror Node for the live on-chain status of a Scheduled Transaction.
 */
export async function fetchMirrorScheduleStatus(
  scheduleId: string
): Promise<MirrorScheduleStatus | null> {
  try {
    const url = `${getMirrorNodeBaseUrl()}/api/v1/schedules/${encodeURIComponent(scheduleId)}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      schedule_id?: string;
      creator_account_id?: string;
      payer_account_id?: string;
      memo?: string;
      deleted?: boolean;
      executed_timestamp?: string | null;
      signatures?: unknown[];
    };
    return {
      scheduleId: data.schedule_id || scheduleId,
      creatorAccountId: data.creator_account_id ?? null,
      payerAccountId: data.payer_account_id ?? null,
      memo: data.memo ?? '',
      deleted: Boolean(data.deleted),
      executedTimestamp: data.executed_timestamp ?? null,
      signaturesCount: Array.isArray(data.signatures) ? data.signatures.length : 0,
    };
  } catch {
    return null;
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
 * Creates a genuinely pending Native Hedera Scheduled Transaction (requiring
 * Human Co-Signer `0.0.11726942` to sign before execution) AND captures the
 * inspectable HAK v4 `AgentMode.RETURN_BYTES` base64 payload for non-custodial review.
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

  // Capture inspectable HAK v4 RETURN_BYTES payload for Human Co-Signer's ScheduleSignTransaction.
  // Note: `enableHcsHook: false` because HAK v4 HcsAuditTrailHook explicitly rejects RETURN_BYTES mode!
  let returnBytesPayload: HitlReturnBytesPayload | null = null;
  try {
    const signTool = new SignScheduledTradeTool();
    const { context: returnBytesCtx } = createHakExecutionContext({
      mode: AgentMode.RETURN_BYTES,
      accountId: humanCfg.accountId,
      enableHcsHook: false,
    });
    const bytesRes = (await signTool.execute(getHumanCosignerClient(), returnBytesCtx, {
      scheduleId,
      cycleId: params.cycleId,
      notionalUsd: params.notionalUsd,
      attackDetected: params.attackDetected,
      provenancePassed: params.provenancePassed,
      oracleDivergencePct: params.oracleDivergencePct,
    })) as ReturnBytesToolEnvelope;

    if (bytesRes.raw?.bytes) {
      returnBytesPayload = {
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
 * (`0.0.11726942`) via `SignScheduledTradeTool` (HAK v4 `AbstractPolicy` + `HcsAuditTrailHook`),
 * optionally executes the authorized SaucerSwap V2 trade with `humanApprovedScheduleId`,
 * and logs the immutable approval event to HCS.
 */
export async function approveHitlEscalation(input: {
  scheduleId: string;
  executeSwapAfterSign?: boolean;
  hcsTopicId?: string;
  maxAutonomousNotionalUsd?: number;
}): Promise<HitlApprovalResult> {
  const scheduleId = input.scheduleId.trim();
  const stored = getHitlRecord(scheduleId);

  // Fallback to Mirror Node if server restarted and in-memory store was cleared
  const preMirror = await fetchMirrorScheduleStatus(scheduleId);
  if (!stored && !preMirror) {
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
      record: stored ?? null,
      error: `Schedule ${scheduleId} was already deleted/rejected on-chain`,
    };
  }

  // Cold-start safety: if the in-memory HITL store was cleared by a server restart,
  // verify on Hedera Mirror Node that this schedule was genuinely created by our Operator
  // with a VerdictSwarm HITL memo before co-signing, and NEVER invent risk metrics for a follow-up swap.
  if (!stored && preMirror) {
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
  }

  const cycleId = stored?.cycleId ?? `mirror-${scheduleId}`;
  const resolvedCap = input.maxAutonomousNotionalUsd ?? RISK_DEFAULTS.DEFAULT_MAX_AUTONOMOUS_NOTIONAL_USD;
  const notionalUsd = stored?.notionalUsd ?? resolvedCap + 1;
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
    attackDetected: stored?.attackDetected ?? false,
    provenancePassed: stored?.provenancePassed ?? true,
    oracleDivergencePct: stored?.oracleDivergencePct ?? 0,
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
      record: stored ?? null,
      error: signRes.raw?.error || signRes.humanMessage || 'ScheduleSignTransaction failed',
    };
  }

  const signTxId = signRes.raw.transactionId;

  // Execute the human-authorized SaucerSwap V2 trade ONLY when full stored risk parameters exist
  // (never fabricate oracleDivergencePct/rewardToRisk on a cold-start!).
  let swapResult: GuardedSwapExecutionResult | null = null;
  if (input.executeSwapAfterSign !== false && stored) {
    swapResult = await executeGuardedSaucerSwapTrade(
      {
        cycleId,
        direction: stored.direction,
        notionalUsd: stored.notionalUsd,
        maxAutonomousNotionalUsd: stored.maxAutonomousNotionalUsd,
        oracleDivergencePct: stored.oracleDivergencePct,
        provenancePassed: stored.provenancePassed,
        attackDetected: stored.attackDetected,
        rewardToRisk: stored.rewardToRisk,
        minRewardToRisk: stored.minRewardToRisk,
        humanApprovedScheduleId: scheduleId,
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
    record: updated ?? null,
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
 */
export async function rejectHitlEscalation(input: {
  scheduleId: string;
  reason?: string;
  hcsTopicId?: string;
}): Promise<HitlRejectionResult> {
  const scheduleId = input.scheduleId.trim();
  const stored = getHitlRecord(scheduleId);
  const cycleId = stored?.cycleId ?? `mirror-${scheduleId}`;
  const note = input.reason?.trim() || 'Rejected by Human Risk Reviewer via HITL queue';

  let deleteTxId: string | null = null;
  try {
    const client = getOperatorClient();
    const deleteTx = new ScheduleDeleteTransaction().setScheduleId(
      ScheduleId.fromString(scheduleId)
    );
    const response = await deleteTx.execute(client);
    await response.getReceipt(client);
    deleteTxId = response.transactionId.toString();
  } catch (err) {
    return {
      rejected: false,
      scheduleId,
      deleteTxId: null,
      hashscanDeleteTxUrl: null,
      hashscanScheduleUrl: buildHashScanScheduleUrl(scheduleId),
      hcsReceipt: null,
      record: stored ?? null,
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
    record: updated ?? null,
  };
}
