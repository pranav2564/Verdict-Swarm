import { TopicMessageSubmitTransaction } from '@hiero-ledger/sdk';
import { z } from 'zod';
import { HcsAuditMessageSchema, type HcsAuditMessage } from '@/core/schemas';
import {
  buildHashScanTopicUrl,
  buildHashScanTxUrl,
  getConfiguredHcsTopicId,
  getMirrorNodeBaseUrl,
  getOperatorClient,
} from './client';

export const HitlAuditEventSchema = z.object({
  v: z.literal('1.0'),
  type: z.literal('HITL_RESOLUTION'),
  cycleId: z.string(),
  scheduleId: z.string(),
  action: z.enum(['APPROVED', 'REJECTED']),
  ts: z.number().int().positive(),
  txId: z.string(),
  swapTxId: z.string().nullable(),
  note: z.string(),
});
export type HitlAuditEvent = z.infer<typeof HitlAuditEventSchema>;

export interface HcsSubmissionReceipt {
  topicId: string;
  sequenceNumber: number;
  transactionId: string;
  hashscanTopicUrl: string;
  hashscanTxUrl: string;
}

export interface MirrorVerdictEntry {
  sequenceNumber: number;
  consensusTimestamp: string;
  payload: HcsAuditMessage;
  hashscanTopicUrl: string;
}

export interface MirrorHitlEventEntry {
  sequenceNumber: number;
  consensusTimestamp: string;
  payload: HitlAuditEvent;
}

export interface MirrorHakHookEntry {
  sequenceNumber: number;
  consensusTimestamp: string;
  rawMessage: string;
}

export interface HcsAuditStreamResponse {
  topicId: string;
  hashscanTopicUrl: string;
  totalFetched: number;
  verdicts: MirrorVerdictEntry[];
  hitlEvents: MirrorHitlEventEntry[];
  hakHookEvents: MirrorHakHookEntry[];
}

function resolveTopicId(explicitTopicId?: string): string {
  const topicId = (explicitTopicId || getConfiguredHcsTopicId()).trim();
  if (!topicId || !/^0\.0\.\d+$/.test(topicId)) {
    throw new Error(
      `Invalid or missing HEDERA_HCS_TOPIC_ID ("${topicId}"). Run "pnpm tsx scripts/setup-hedera.ts" first.`
    );
  }
  return topicId;
}

async function submitHcsMessage(message: string, explicitTopicId?: string): Promise<HcsSubmissionReceipt> {
  const topicId = resolveTopicId(explicitTopicId);
  const client = getOperatorClient();

  const tx = new TopicMessageSubmitTransaction()
    .setTopicId(topicId)
    .setMessage(message);

  const response = await tx.execute(client);
  const receipt = await response.getReceipt(client);
  const txId = response.transactionId.toString();
  const sequenceNumber = Number(receipt.topicSequenceNumber?.toString() ?? '0');

  return {
    topicId,
    sequenceNumber,
    transactionId: txId,
    hashscanTopicUrl: buildHashScanTopicUrl(topicId),
    hashscanTxUrl: buildHashScanTxUrl(txId),
  };
}

/**
 * Validates and submits a compact structured JSON Verdict Swarm audit record to HCS.
 */
export async function logVerdictToHcs(
  message: HcsAuditMessage,
  topicId?: string
): Promise<HcsSubmissionReceipt> {
  const validated = HcsAuditMessageSchema.parse(message);
  return submitHcsMessage(JSON.stringify(validated), topicId);
}

/**
 * Logs a Human-in-the-Loop approval or rejection event to the immutable HCS audit topic.
 */
export async function logHitlDecisionToHcs(
  event: Omit<HitlAuditEvent, 'v' | 'type' | 'ts'>,
  topicId?: string
): Promise<HcsSubmissionReceipt> {
  const validated = HitlAuditEventSchema.parse({
    v: '1.0',
    type: 'HITL_RESOLUTION',
    ts: Math.floor(Date.now() / 1000),
    ...event,
  });
  return submitHcsMessage(JSON.stringify(validated), topicId);
}

export interface MirrorTopicMessageRaw {
  consensus_timestamp: string;
  message: string;
  sequence_number: number;
}

/**
 * Pure parser classifying raw Mirror Node base64 HCS messages into structured
 * Verdict Swarm JSON verdicts, HITL resolution events, and HAK v4 hook entries.
 */
export function classifyHcsTopicMessages(
  rawMessages: readonly MirrorTopicMessageRaw[],
  topicId: string
): HcsAuditStreamResponse {
  const hashscanTopicUrl = buildHashScanTopicUrl(topicId);
  const verdicts: MirrorVerdictEntry[] = [];
  const hitlEvents: MirrorHitlEventEntry[] = [];
  const hakHookEvents: MirrorHakHookEntry[] = [];

  for (const item of rawMessages) {
    const decoded = Buffer.from(item.message, 'base64').toString('utf8').trim();
    if (!decoded) continue;

    if (decoded.startsWith('{')) {
      try {
        const parsed = JSON.parse(decoded) as unknown;
        const verdictCheck = HcsAuditMessageSchema.safeParse(parsed);
        if (verdictCheck.success) {
          verdicts.push({
            sequenceNumber: item.sequence_number,
            consensusTimestamp: item.consensus_timestamp,
            payload: verdictCheck.data,
            hashscanTopicUrl,
          });
          continue;
        }
        const hitlCheck = HitlAuditEventSchema.safeParse(parsed);
        if (hitlCheck.success) {
          hitlEvents.push({
            sequenceNumber: item.sequence_number,
            consensusTimestamp: item.consensus_timestamp,
            payload: hitlCheck.data,
          });
          continue;
        }
      } catch {
        // Non-JSON or unrelated JSON — classify below
      }
    }

    hakHookEvents.push({
      sequenceNumber: item.sequence_number,
      consensusTimestamp: item.consensus_timestamp,
      rawMessage: decoded,
    });
  }

  return {
    topicId,
    hashscanTopicUrl,
    totalFetched: rawMessages.length,
    verdicts,
    hitlEvents,
    hakHookEvents,
  };
}

/**
 * Reads back live HCS messages directly from the Hedera Testnet Mirror Node,
 * cleanly separating structured Verdict Swarm JSON records, HITL resolutions,
 * and HAK v4 `HcsAuditTrailHook` tool-execution audit entries.
 */
export async function fetchHcsAuditStream(
  explicitTopicId?: string,
  limit = 25
): Promise<HcsAuditStreamResponse> {
  const topicId = resolveTopicId(explicitTopicId);
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
  const url = `${getMirrorNodeBaseUrl()}/api/v1/topics/${encodeURIComponent(topicId)}/messages?order=desc&limit=${safeLimit}`;

  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Mirror Node HCS readback failed (HTTP ${res.status}) for topic ${topicId}`);
  }

  const body = (await res.json()) as { messages?: MirrorTopicMessageRaw[] };
  return classifyHcsTopicMessages(body.messages ?? [], topicId);
}
