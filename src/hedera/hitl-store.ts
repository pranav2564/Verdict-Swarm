import type { Direction } from '@/core/schemas';
import { buildHashScanScheduleUrl, buildHashScanTxUrl } from './client';
import type { MirrorHitlEventEntry, MirrorVerdictEntry } from './hcs-audit';
import { computeTestnetSwapHbar } from './saucerswap-v2-exec';

export type HitlRecordStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface HitlReturnBytesPayload {
  bytesBase64: string;
  transactionId: string;
  payerAccountId: string;
  type: string;
  expiresAt: string;
  memo: string;
}

export interface PendingHitlRecord {
  cycleId: string;
  scheduleId: string;
  scheduleCreateTxId: string;
  hashscanScheduleUrl: string;
  hashscanCreateTxUrl: string;
  direction: Direction;
  notionalUsd: number;
  maxAutonomousNotionalUsd: number;
  executionHbar: number;
  oracleDivergencePct: number;
  provenancePassed: boolean;
  attackDetected: boolean;
  rewardToRisk: number;
  minRewardToRisk: number;
  humanCosignerAccountId: string;
  returnBytes: HitlReturnBytesPayload | null;
  status: HitlRecordStatus;
  createdAt: number;
  resolvedAt?: number;
  approvalTxId?: string;
  hashscanApprovalTxUrl?: string;
  swapTxId?: string | null;
  hashscanSwapTxUrl?: string | null;
  rejectTxId?: string;
  hashscanRejectTxUrl?: string;
  resolutionNote?: string;
  hydratedFromChain?: boolean;
  hasFullRiskMetadata?: boolean;
}

export interface MirrorScheduleSnapshot {
  scheduleId: string;
  creatorAccountId: string | null;
  payerAccountId: string | null;
  memo: string;
  deleted: boolean;
  executedTimestamp: string | null;
  signaturesCount: number;
  consensusTimestamp?: string | null;
}

export interface ReconcileHitlQueueInput {
  inMemoryRecords: readonly PendingHitlRecord[];
  mirrorSchedules: readonly MirrorScheduleSnapshot[];
  hcsVerdicts: readonly MirrorVerdictEntry[];
  hcsHitlEvents: readonly MirrorHitlEventEntry[];
  operatorAccountId: string;
  humanCosignerAccountId: string;
  defaultMaxAutonomousNotionalUsd: number;
  defaultMinRewardToRisk: number;
}

const GLOBAL_STORE_KEY = '__verdictSwarmHitlStore__';
const SCHEDULE_MEMO_REGEX = /^VerdictSwarm HITL(?:\s+(LONG|SHORT|HOLD))?\s+#(.+)$/i;

function getStoreMap(): Map<string, PendingHitlRecord> {
  const g = globalThis as unknown as Record<string, Map<string, PendingHitlRecord> | undefined>;
  if (!g[GLOBAL_STORE_KEY]) {
    g[GLOBAL_STORE_KEY] = new Map<string, PendingHitlRecord>();
  }
  return g[GLOBAL_STORE_KEY]!;
}

export function upsertHitlRecord(record: PendingHitlRecord): PendingHitlRecord {
  getStoreMap().set(record.scheduleId, record);
  return record;
}

export function getHitlRecord(scheduleId: string): PendingHitlRecord | undefined {
  return getStoreMap().get(scheduleId);
}

export function listHitlRecords(): PendingHitlRecord[] {
  return Array.from(getStoreMap().values()).sort((a, b) => b.createdAt - a.createdAt);
}

export function updateHitlRecord(
  scheduleId: string,
  patch: Partial<PendingHitlRecord>
): PendingHitlRecord | undefined {
  const existing = getStoreMap().get(scheduleId);
  if (!existing) return undefined;
  const updated: PendingHitlRecord = { ...existing, ...patch };
  getStoreMap().set(scheduleId, updated);
  return updated;
}

export function clearHitlStore(): void {
  getStoreMap().clear();
}

export function parseHitlScheduleMemo(
  memo: string
): { direction: Direction; cycleId: string } | null {
  const trimmed = memo.trim();
  const match = SCHEDULE_MEMO_REGEX.exec(trimmed);
  if (!match) return null;
  const rawDir = (match[1] ?? 'LONG').toUpperCase();
  const direction: Direction =
    rawDir === 'SHORT' ? 'SHORT' : rawDir === 'HOLD' ? 'HOLD' : 'LONG';
  const cycleId = match[2].trim();
  if (!cycleId) return null;
  return { direction, cycleId };
}

function parseConsensusSeconds(ts: string | null | undefined): number | null {
  if (!ts) return null;
  const secStr = ts.split('.')[0];
  const sec = Number(secStr);
  return Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : null;
}

function isAuthenticOperatorHitlSchedule(
  mirror: MirrorScheduleSnapshot,
  operatorAccountId: string
): boolean {
  return (
    mirror.creatorAccountId === operatorAccountId &&
    mirror.memo.startsWith('VerdictSwarm HITL')
  );
}

/**
 * Pure, deterministic reconciliation merging warm in-memory HITL records with
 * authoritative Hedera Mirror Node schedule states and immutable HCS audit records.
 *
 * Ensures pending and resolved HITL schedules survive Vercel serverless cold starts
 * without any centralized database while rejecting spoofed schedules from third parties.
 */
export function reconcileHitlQueueFromChain(
  input: ReconcileHitlQueueInput
): PendingHitlRecord[] {
  const memById = new Map<string, PendingHitlRecord>();
  for (const rec of input.inMemoryRecords) {
    memById.set(rec.scheduleId, rec);
  }

  const mirrorById = new Map<string, MirrorScheduleSnapshot>();
  for (const sched of input.mirrorSchedules) {
    mirrorById.set(sched.scheduleId, sched);
  }

  const verdictByScheduleId = new Map<string, MirrorVerdictEntry>();
  for (const entry of input.hcsVerdicts) {
    const sid = entry.payload.scheduleId;
    if (entry.payload.verdict === 'ESCALATE_HITL' && sid && !verdictByScheduleId.has(sid)) {
      verdictByScheduleId.set(sid, entry);
    }
  }

  // Track latest HCS HITL_RESOLUTION per scheduleId (higher sequenceNumber wins)
  const resolutionByScheduleId = new Map<string, MirrorHitlEventEntry>();
  for (const ev of input.hcsHitlEvents) {
    const sid = ev.payload.scheduleId;
    const prev = resolutionByScheduleId.get(sid);
    if (!prev || ev.sequenceNumber > prev.sequenceNumber) {
      resolutionByScheduleId.set(sid, ev);
    }
  }

  const candidateIds = new Set<string>();
  for (const rec of input.inMemoryRecords) {
    candidateIds.add(rec.scheduleId);
  }
  for (const sched of input.mirrorSchedules) {
    if (isAuthenticOperatorHitlSchedule(sched, input.operatorAccountId)) {
      candidateIds.add(sched.scheduleId);
    }
  }
  for (const sid of verdictByScheduleId.keys()) {
    candidateIds.add(sid);
  }

  const reconciled: PendingHitlRecord[] = [];

  for (const scheduleId of candidateIds) {
    const mem = memById.get(scheduleId);
    const mirror = mirrorById.get(scheduleId);
    const hcsVerdict = verdictByScheduleId.get(scheduleId);
    const hcsRes = resolutionByScheduleId.get(scheduleId);

    // Anti-spoofing guard:
    // 1. If Mirror Node data exists and does NOT match our Operator + VerdictSwarm memo, drop it.
    // 2. For cold-start candidates NOT present in warm server memory, REQUIRE Mirror Node
    //    verification so forged HCS-only schedule IDs cannot inject bogus entries into the queue.
    if (mirror && !isAuthenticOperatorHitlSchedule(mirror, input.operatorAccountId)) {
      continue;
    }
    if (!mem && !mirror) {
      continue;
    }

    // Determine authoritative status:
    // Mirror deleted / HCS REJECTED > Mirror executed / HCS APPROVED > warm memory resolved > PENDING
    let status: HitlRecordStatus = 'PENDING';
    if (mirror?.deleted || hcsRes?.payload.action === 'REJECTED') {
      status = 'REJECTED';
    } else if (mirror?.executedTimestamp || hcsRes?.payload.action === 'APPROVED') {
      status = 'APPROVED';
    } else if (mem && mem.status !== 'PENDING') {
      status = mem.status;
    }

    const parsedMemo = mirror ? parseHitlScheduleMemo(mirror.memo) : null;
    const p = hcsVerdict?.payload;

    const hcsHasFullRisk = Boolean(
      p &&
        typeof p.rr === 'number' &&
        typeof p.minRr === 'number' &&
        typeof p.maxCapUsd === 'number' &&
        typeof p.provOk === 'boolean' &&
        typeof p.atk === 'boolean'
    );

    const hasFullRiskMetadata = mem
      ? (mem.hasFullRiskMetadata ?? true)
      : hcsHasFullRisk;

    const notionalUsd =
      mem?.notionalUsd ??
      (p && p.sizeUsd > 0 ? p.sizeUsd : input.defaultMaxAutonomousNotionalUsd + 1);

    const maxAutonomousNotionalUsd =
      mem?.maxAutonomousNotionalUsd ??
      p?.maxCapUsd ??
      input.defaultMaxAutonomousNotionalUsd;

    const minRewardToRisk =
      mem?.minRewardToRisk ??
      p?.minRr ??
      input.defaultMinRewardToRisk;

    const rewardToRisk =
      mem?.rewardToRisk ??
      p?.rr ??
      minRewardToRisk;

    const executionHbar =
      mem?.executionHbar ??
      p?.execHbar ??
      (notionalUsd > 0 ? computeTestnetSwapHbar(notionalUsd) : 0);

    const createdAt =
      mem?.createdAt ??
      p?.ts ??
      parseConsensusSeconds(mirror?.consensusTimestamp) ??
      Math.floor(Date.now() / 1000);

    const resolvedAt =
      mem?.resolvedAt ??
      hcsRes?.payload.ts ??
      parseConsensusSeconds(mirror?.executedTimestamp) ??
      undefined;

    const approvalTxId =
      mem?.approvalTxId ??
      (hcsRes?.payload.action === 'APPROVED' ? hcsRes.payload.txId : undefined);

    const swapTxId =
      mem?.swapTxId !== undefined
        ? mem.swapTxId
        : hcsRes?.payload.action === 'APPROVED'
          ? hcsRes.payload.swapTxId
          : undefined;

    const rejectTxId =
      mem?.rejectTxId ??
      (hcsRes?.payload.action === 'REJECTED' ? hcsRes.payload.txId : undefined);

    const resolutionNote =
      mem?.resolutionNote ??
      hcsRes?.payload.note ??
      (status === 'APPROVED'
        ? 'Co-signed & executed on Hedera (verified via Mirror Node)'
        : status === 'REJECTED'
          ? 'Deleted/rejected on Hedera (verified via Mirror Node)'
          : undefined);

    reconciled.push({
      cycleId: mem?.cycleId ?? p?.cycleId ?? parsedMemo?.cycleId ?? `mirror-${scheduleId}`,
      scheduleId,
      scheduleCreateTxId: mem?.scheduleCreateTxId ?? '',
      hashscanScheduleUrl: mem?.hashscanScheduleUrl ?? buildHashScanScheduleUrl(scheduleId),
      hashscanCreateTxUrl:
        mem?.hashscanCreateTxUrl ??
        (mem?.scheduleCreateTxId ? buildHashScanTxUrl(mem.scheduleCreateTxId) : buildHashScanScheduleUrl(scheduleId)),
      direction: mem?.direction ?? p?.direction ?? parsedMemo?.direction ?? 'LONG',
      notionalUsd,
      maxAutonomousNotionalUsd,
      executionHbar,
      oracleDivergencePct: mem?.oracleDivergencePct ?? p?.oracleDivPct ?? 0,
      provenancePassed: mem?.provenancePassed ?? p?.provOk ?? true,
      attackDetected: mem?.attackDetected ?? p?.atk ?? false,
      rewardToRisk,
      minRewardToRisk,
      humanCosignerAccountId: mem?.humanCosignerAccountId ?? input.humanCosignerAccountId,
      returnBytes: mem?.returnBytes ?? null,
      status,
      createdAt,
      resolvedAt,
      approvalTxId,
      hashscanApprovalTxUrl:
        mem?.hashscanApprovalTxUrl ??
        (approvalTxId ? buildHashScanTxUrl(approvalTxId) : undefined),
      swapTxId,
      hashscanSwapTxUrl:
        mem?.hashscanSwapTxUrl ??
        (swapTxId ? buildHashScanTxUrl(swapTxId) : undefined),
      rejectTxId,
      hashscanRejectTxUrl:
        mem?.hashscanRejectTxUrl ??
        (rejectTxId ? buildHashScanTxUrl(rejectTxId) : undefined),
      resolutionNote,
      hydratedFromChain: mem ? Boolean(mem.hydratedFromChain) : true,
      hasFullRiskMetadata,
    });
  }

  return reconciled.sort((a, b) => {
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    return b.scheduleId.localeCompare(a.scheduleId);
  });
}
