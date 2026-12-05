import { describe, expect, it } from 'vitest';
import {
  assertPublicHttpsUrl,
  isLocalhostUrl,
  resolveAppBaseUrl,
} from '@/core/app-url';
import type { MirrorHitlEventEntry, MirrorVerdictEntry } from '@/hedera/hcs-audit';
import {
  parseHitlScheduleMemo,
  reconcileHitlQueueFromChain,
  type MirrorScheduleSnapshot,
  type PendingHitlRecord,
} from '@/hedera/hitl-store';

const OPERATOR_ID = '0.0.11726910';
const HUMAN_ID = '0.0.11726942';
const NOW = 1_796_500_000;

function makeVerdictEntry(
  overrides: Partial<MirrorVerdictEntry['payload']> = {},
  seq = 31
): MirrorVerdictEntry {
  return {
    sequenceNumber: seq,
    consensusTimestamp: `${NOW}.000000001`,
    hashscanTopicUrl: 'https://hashscan.io/testnet/topic/0.0.11740516',
    payload: {
      v: '1.0',
      cycleId: 'vs-coldstart-1',
      ts: NOW,
      snapshotHash: 'a'.repeat(64),
      chaosMode: 'HIGH_VALUE_ESCALATION',
      verdict: 'ESCALATE_HITL',
      direction: 'LONG',
      sizeUsd: 382.5,
      jsd: 0.012,
      oracleDivPct: 0.18,
      evoiUsd: 3.4,
      x402Paid: true,
      x402Tx: '0.0.7162784@1796500000.123456789',
      execTx: null,
      scheduleId: '0.0.11749999',
      fooledAgents: [],
      rr: 2.65,
      minRr: 2.0,
      maxCapUsd: 250,
      provOk: true,
      atk: false,
      execHbar: 3.825,
      ...overrides,
    },
  };
}

function makeMirrorSchedule(
  overrides: Partial<MirrorScheduleSnapshot> = {}
): MirrorScheduleSnapshot {
  return {
    scheduleId: '0.0.11749999',
    creatorAccountId: OPERATOR_ID,
    payerAccountId: OPERATOR_ID,
    memo: 'VerdictSwarm HITL LONG #vs-coldstart-1',
    deleted: false,
    executedTimestamp: null,
    signaturesCount: 1,
    consensusTimestamp: `${NOW}.000000000`,
    ...overrides,
  };
}

describe('Serverless Cold-Start HITL Hydration (Mirror Node + HCS)', () => {
  it('reconstructs a PENDING schedule with full HCS risk metadata when in-memory store is completely empty', () => {
    const queue = reconcileHitlQueueFromChain({
      inMemoryRecords: [],
      mirrorSchedules: [makeMirrorSchedule()],
      hcsVerdicts: [makeVerdictEntry()],
      hcsHitlEvents: [],
      operatorAccountId: OPERATOR_ID,
      humanCosignerAccountId: HUMAN_ID,
      defaultMaxAutonomousNotionalUsd: 250,
      defaultMinRewardToRisk: 2.0,
    });

    expect(queue).toHaveLength(1);
    const rec = queue[0]!;
    expect(rec.scheduleId).toBe('0.0.11749999');
    expect(rec.status).toBe('PENDING');
    expect(rec.cycleId).toBe('vs-coldstart-1');
    expect(rec.notionalUsd).toBe(382.5);
    expect(rec.rewardToRisk).toBe(2.65);
    expect(rec.maxAutonomousNotionalUsd).toBe(250);
    expect(rec.executionHbar).toBe(3.825);
    expect(rec.provenancePassed).toBe(true);
    expect(rec.attackDetected).toBe(false);
    expect(rec.hydratedFromChain).toBe(true);
    expect(rec.hasFullRiskMetadata).toBe(true);
  });

  it('reconciles APPROVED status from Mirror executedTimestamp + HCS HITL_RESOLUTION swap links', () => {
    const hitlEvent: MirrorHitlEventEntry = {
      sequenceNumber: 32,
      consensusTimestamp: `${NOW + 20}.000000000`,
      payload: {
        v: '1.0',
        type: 'HITL_RESOLUTION',
        cycleId: 'vs-coldstart-1',
        scheduleId: '0.0.11749999',
        action: 'APPROVED',
        ts: NOW + 20,
        txId: '0.0.11726942@1796500020.100000000',
        swapTxId: '0.0.11726910@1796500024.200000000',
        note: 'Human Co-Signer approved on-chain',
      },
    };

    const queue = reconcileHitlQueueFromChain({
      inMemoryRecords: [],
      mirrorSchedules: [
        makeMirrorSchedule({
          executedTimestamp: `${NOW + 20}.100000000`,
          signaturesCount: 2,
        }),
      ],
      hcsVerdicts: [makeVerdictEntry()],
      hcsHitlEvents: [hitlEvent],
      operatorAccountId: OPERATOR_ID,
      humanCosignerAccountId: HUMAN_ID,
      defaultMaxAutonomousNotionalUsd: 250,
      defaultMinRewardToRisk: 2.0,
    });

    expect(queue).toHaveLength(1);
    expect(queue[0]?.status).toBe('APPROVED');
    expect(queue[0]?.approvalTxId).toBe('0.0.11726942@1796500020.100000000');
    expect(queue[0]?.swapTxId).toBe('0.0.11726910@1796500024.200000000');
    expect(queue[0]?.hashscanSwapTxUrl).toContain('hashscan.io/testnet/transaction/');
  });

  it('reconciles REJECTED status from Mirror deleted=true even before HCS event arrives', () => {
    const queue = reconcileHitlQueueFromChain({
      inMemoryRecords: [],
      mirrorSchedules: [makeMirrorSchedule({ deleted: true })],
      hcsVerdicts: [makeVerdictEntry()],
      hcsHitlEvents: [],
      operatorAccountId: OPERATOR_ID,
      humanCosignerAccountId: HUMAN_ID,
      defaultMaxAutonomousNotionalUsd: 250,
      defaultMinRewardToRisk: 2.0,
    });

    expect(queue).toHaveLength(1);
    expect(queue[0]?.status).toBe('REJECTED');
  });

  it('strictly excludes spoofed third-party schedules with foreign creator or non-VerdictSwarm memo', () => {
    const queue = reconcileHitlQueueFromChain({
      inMemoryRecords: [],
      mirrorSchedules: [
        makeMirrorSchedule({
          scheduleId: '0.0.99990001',
          creatorAccountId: '0.0.6666666',
          memo: 'VerdictSwarm HITL LONG #spoof',
        }),
        makeMirrorSchedule({
          scheduleId: '0.0.99990002',
          creatorAccountId: OPERATOR_ID,
          memo: 'Random unrelated schedule',
        }),
      ],
      hcsVerdicts: [],
      hcsHitlEvents: [],
      operatorAccountId: OPERATOR_ID,
      humanCosignerAccountId: HUMAN_ID,
      defaultMaxAutonomousNotionalUsd: 250,
      defaultMinRewardToRisk: 2.0,
    });

    expect(queue).toHaveLength(0);
  });

  it('marks legacy pre-Block-6 HCS verdicts without rr/provOk as hasFullRiskMetadata=false so swap params are never fabricated', () => {
    const legacyEntry = makeVerdictEntry({
      scheduleId: '0.0.11743097',
      rr: undefined,
      minRr: undefined,
      maxCapUsd: undefined,
      provOk: undefined,
      atk: undefined,
      execHbar: undefined,
    });

    const queue = reconcileHitlQueueFromChain({
      inMemoryRecords: [],
      mirrorSchedules: [
        makeMirrorSchedule({
          scheduleId: '0.0.11743097',
          memo: 'VerdictSwarm HITL LONG #vs-legacy',
        }),
      ],
      hcsVerdicts: [legacyEntry],
      hcsHitlEvents: [],
      operatorAccountId: OPERATOR_ID,
      humanCosignerAccountId: HUMAN_ID,
      defaultMaxAutonomousNotionalUsd: 250,
      defaultMinRewardToRisk: 2.0,
    });

    expect(queue).toHaveLength(1);
    expect(queue[0]?.hasFullRiskMetadata).toBe(false);
    expect(queue[0]?.status).toBe('PENDING');
  });

  it('preserves warm in-memory returnBytes and optimistic resolved status during Mirror Node propagation lag', () => {
    const warmRecord: PendingHitlRecord = {
      cycleId: 'vs-warm-1',
      scheduleId: '0.0.11748888',
      scheduleCreateTxId: '0.0.11726910@1796500001.000000000',
      hashscanScheduleUrl: 'https://hashscan.io/testnet/schedule/0.0.11748888',
      hashscanCreateTxUrl: 'https://hashscan.io/testnet/transaction/0.0.11726910-1796500001-000000000',
      direction: 'LONG',
      notionalUsd: 410,
      maxAutonomousNotionalUsd: 250,
      executionHbar: 4.1,
      oracleDivergencePct: 0.1,
      provenancePassed: true,
      attackDetected: false,
      rewardToRisk: 2.8,
      minRewardToRisk: 2.0,
      humanCosignerAccountId: HUMAN_ID,
      returnBytes: {
        bytesBase64: Buffer.from('frozen-tx-bytes').toString('base64'),
        transactionId: '0.0.11726942@1796500001.111111111',
        payerAccountId: HUMAN_ID,
        type: 'ScheduleSignTransaction',
        expiresAt: new Date((NOW + 120) * 1000).toISOString(),
        memo: '',
      },
      status: 'APPROVED',
      createdAt: NOW,
      resolvedAt: NOW + 10,
      approvalTxId: '0.0.11726942@1796500010.000000000',
      hasFullRiskMetadata: true,
    };

    const queue = reconcileHitlQueueFromChain({
      inMemoryRecords: [warmRecord],
      mirrorSchedules: [
        makeMirrorSchedule({
          scheduleId: '0.0.11748888',
          memo: 'VerdictSwarm HITL LONG #vs-warm-1',
          executedTimestamp: null, // Mirror hasn't indexed execution yet
        }),
      ],
      hcsVerdicts: [],
      hcsHitlEvents: [],
      operatorAccountId: OPERATOR_ID,
      humanCosignerAccountId: HUMAN_ID,
      defaultMaxAutonomousNotionalUsd: 250,
      defaultMinRewardToRisk: 2.0,
    });

    expect(queue).toHaveLength(1);
    expect(queue[0]?.status).toBe('APPROVED');
    expect(queue[0]?.returnBytes?.bytesBase64).toBe(warmRecord.returnBytes?.bytesBase64);
  });

  it('strictly drops forged HCS-only schedule IDs that have no matching authentic Mirror Node schedule', () => {
    const queue = reconcileHitlQueueFromChain({
      inMemoryRecords: [],
      mirrorSchedules: [],
      hcsVerdicts: [makeVerdictEntry({ scheduleId: '0.0.88887777' })],
      hcsHitlEvents: [],
      operatorAccountId: OPERATOR_ID,
      humanCosignerAccountId: HUMAN_ID,
      defaultMaxAutonomousNotionalUsd: 250,
      defaultMinRewardToRisk: 2.0,
    });

    expect(queue).toHaveLength(0);
  });

  it('parses valid VerdictSwarm HITL schedule memos and rejects invalid ones', () => {
    expect(parseHitlScheduleMemo('VerdictSwarm HITL LONG #vs-12345')).toEqual({
      direction: 'LONG',
      cycleId: 'vs-12345',
    });
    expect(parseHitlScheduleMemo('VerdictSwarm HITL SHORT #vs-999')).toEqual({
      direction: 'SHORT',
      cycleId: 'vs-999',
    });
    expect(parseHitlScheduleMemo('Random memo')).toBeNull();
  });
});

describe('Production URL Hygiene (Zero localhost ENSIP-26 Leaks)', () => {
  it('detects localhost URLs and refuses them in assertPublicHttpsUrl', () => {
    expect(isLocalhostUrl('http://localhost:3000')).toBe(true);
    expect(isLocalhostUrl('https://127.0.0.1:3000')).toBe(true);
    expect(isLocalhostUrl('https://verdict-swarm.vercel.app')).toBe(false);

    expect(() => assertPublicHttpsUrl('http://localhost:3000')).toThrow(/Refused/);
    expect(() => assertPublicHttpsUrl('http://verdict-swarm.vercel.app')).toThrow(/non-HTTPS/);
    expect(assertPublicHttpsUrl('https://verdict-swarm.vercel.app/')).toBe(
      'https://verdict-swarm.vercel.app'
    );
  });

  it('falls back to Vercel production host if NEXT_PUBLIC_APP_URL is localhost on Vercel (both standard and requirePublicHttps modes)', () => {
    const env = {
      NODE_ENV: 'production' as const,
      VERCEL: '1',
      NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
      VERCEL_PROJECT_PRODUCTION_URL: 'verdict-swarm.vercel.app',
    };
    expect(resolveAppBaseUrl({ env })).toBe('https://verdict-swarm.vercel.app');
    expect(resolveAppBaseUrl({ env, requirePublicHttps: true })).toBe(
      'https://verdict-swarm.vercel.app'
    );
  });
});
