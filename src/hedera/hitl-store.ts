import type { Direction } from '@/core/schemas';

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
}

const GLOBAL_STORE_KEY = '__verdictSwarmHitlStore__';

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
