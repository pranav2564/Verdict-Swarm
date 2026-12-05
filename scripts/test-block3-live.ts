import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

import {
  buildHashScanScheduleUrl,
  buildHashScanTopicUrl,
  closeHederaClients,
  getConfiguredHcsTopicId,
} from '@/hedera/client';
import { fetchHcsAuditStream, logVerdictToHcs } from '@/hedera/hcs-audit';
import {
  approveHitlEscalation,
  createHitlEscalation,
  fetchMirrorScheduleStatus,
} from '@/hedera/hitl';
import { executeGuardedSaucerSwapTrade } from '@/hedera/tools';

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const topicId = getConfiguredHcsTopicId();
  if (!topicId) {
    throw new Error('HEDERA_HCS_TOPIC_ID not set. Run "pnpm tsx scripts/setup-hedera.ts" first.');
  }

  console.log('==================================================================');
  console.log('Verdict Swarm — Block 3 Live Hedera Testnet 3-Outcome Verification');
  console.log(`HCS Audit Topic: ${topicId} (${buildHashScanTopicUrl(topicId)})`);
  console.log('==================================================================\n');

  const now = Math.floor(Date.now() / 1000);
  const mockSnapHash = crypto.createHash('sha256').update(`vs-block3-e2e-${now}`).digest('hex');

  // ------------------------------------------------------------------
  // OUTCOME A: Autonomous Guarded SaucerSwap V2 Swap (0.0.1414040) + HCS
  // ------------------------------------------------------------------
  console.log('--- OUTCOME A: APPROVE_AUTONOMOUS -> SaucerSwap V2 Swap (0.0.1414040) + HCS ---');
  const cycleA = `vs-e2e-auto-${now}`;
  const swapA = await executeGuardedSaucerSwapTrade(
    {
      cycleId: cycleA,
      direction: 'LONG',
      notionalUsd: 175, // <= $250 cap -> 1.75 HBAR (175_000_000 tinybars)
      maxAutonomousNotionalUsd: 250,
      oracleDivergencePct: 0.12,
      provenancePassed: true,
      attackDetected: false,
      rewardToRisk: 2.6,
      minRewardToRisk: 2.0,
    },
    { hcsTopicId: topicId }
  );

  if (!swapA.executed || !swapA.transactionId) {
    throw new Error(`Outcome A failed: ${swapA.error || swapA.humanMessage}`);
  }

  const hcsA = await logVerdictToHcs(
    {
      v: '1.0',
      cycleId: cycleA,
      ts: Math.floor(Date.now() / 1000),
      snapshotHash: mockSnapHash,
      chaosMode: 'NONE',
      verdict: 'APPROVE_AUTONOMOUS',
      direction: 'LONG',
      sizeUsd: 175,
      jsd: 0.012,
      oracleDivPct: 0.12,
      evoiUsd: 0.94,
      x402Paid: false,
      x402Tx: null,
      execTx: swapA.transactionId,
      scheduleId: null,
      fooledAgents: [],
    },
    topicId
  );

  console.log(`✅ SaucerSwap V2 Swap Executed (${swapA.executionHbar} HBAR -> ${swapA.tokenOutSymbol})`);
  console.log(`   Router:      ${swapA.routerContractId} (${swapA.tinybars} tinybars)`);
  console.log(`   Swap Tx:     ${swapA.transactionId}`);
  console.log(`   HashScan:    ${swapA.hashscanTxUrl}`);
  console.log(`   HCS Seq #:   ${hcsA.sequenceNumber} (${hcsA.hashscanTxUrl})\n`);

  // ------------------------------------------------------------------
  // OUTCOME B: Adversarial Oracle Spike -> HAK v4 AbstractPolicy Hard Block + HCS
  // ------------------------------------------------------------------
  console.log('--- OUTCOME B: DECLINE -> VerdictSwarmGuardrailPolicy Hard Block + HCS ---');
  const cycleB = `vs-e2e-block-${now}`;
  const swapB = await executeGuardedSaucerSwapTrade(
    {
      cycleId: cycleB,
      direction: 'LONG',
      notionalUsd: 200,
      maxAutonomousNotionalUsd: 250,
      oracleDivergencePct: 7.99, // > 5% ceiling!
      provenancePassed: true,
      attackDetected: true,
      rewardToRisk: 2.5,
      minRewardToRisk: 2.0,
    },
    { hcsTopicId: topicId }
  );

  if (swapB.executed || !swapB.blockedByPolicy) {
    throw new Error(`Outcome B expected policy block, got: ${JSON.stringify(swapB)}`);
  }

  const hcsB = await logVerdictToHcs(
    {
      v: '1.0',
      cycleId: cycleB,
      ts: Math.floor(Date.now() / 1000),
      snapshotHash: mockSnapHash,
      chaosMode: 'ORACLE_SPIKE_8PCT',
      verdict: 'DECLINE',
      direction: 'LONG',
      sizeUsd: 0,
      jsd: 0.42,
      oracleDivPct: 7.99,
      evoiUsd: 0,
      x402Paid: false,
      x402Tx: null,
      execTx: null,
      scheduleId: null,
      fooledAgents: ['event'],
    },
    topicId
  );

  console.log(`✅ Blocked by HAK v4 AbstractPolicy ($0 moved): ${swapB.policyReasons.join(', ')}`);
  console.log(`   HCS Seq #:   ${hcsB.sequenceNumber} (${hcsB.hashscanTxUrl})\n`);

  // ------------------------------------------------------------------
  // OUTCOME C: Native Scheduled Tx (Pending) + RETURN_BYTES + Human Co-Sign + HCS
  // ------------------------------------------------------------------
  console.log('--- OUTCOME C: ESCALATE_HITL -> ScheduleCreate + RETURN_BYTES + Human Co-Sign ---');
  const cycleC = `vs-e2e-hitl-${now}`;
  const escalation = await createHitlEscalation(
    {
      cycleId: cycleC,
      direction: 'LONG',
      notionalUsd: 420, // > $250 cap -> requires Human Co-Signer 0.0.11726942
      maxAutonomousNotionalUsd: 250,
      oracleDivergencePct: 0.18,
      provenancePassed: true,
      attackDetected: false,
      rewardToRisk: 2.9,
      minRewardToRisk: 2.0,
    },
    { hcsTopicId: topicId }
  );

  if (!escalation.created || !escalation.record) {
    throw new Error(`Outcome C schedule creation failed: ${escalation.error}`);
  }

  const scheduleId = escalation.record.scheduleId;
  console.log(`✅ Pending Hedera Scheduled Tx Created: ${scheduleId}`);
  console.log(`   Create Tx:   ${escalation.record.scheduleCreateTxId}`);
  console.log(`   HashScan:    ${buildHashScanScheduleUrl(scheduleId)}`);
  console.log(
    `   RETURN_BYTES:${escalation.record.returnBytes ? ` ${escalation.record.returnBytes.bytesBase64.length} base64 chars (${escalation.record.returnBytes.type}, payer=${escalation.record.returnBytes.payerAccountId})` : ' MISSING'}`
  );

  if (!escalation.record.returnBytes?.bytesBase64) {
    throw new Error('Outcome C expected non-empty HAK v4 RETURN_BYTES payload');
  }

  // Wait briefly for Mirror Node indexing and verify schedule is genuinely PENDING!
  await sleep(4000);
  const pendingMirror = await fetchMirrorScheduleStatus(scheduleId);
  console.log(
    `   Mirror Pre-Sign Status: executedTimestamp=${pendingMirror?.executedTimestamp ?? 'null (GENUINELY PENDING ✅)'}`
  );
  if (pendingMirror?.executedTimestamp) {
    throw new Error(
      `Expected schedule ${scheduleId} to remain pending before Human Co-Sign, but executedTimestamp=${pendingMirror.executedTimestamp}`
    );
  }

  const hcsC = await logVerdictToHcs(
    {
      v: '1.0',
      cycleId: cycleC,
      ts: Math.floor(Date.now() / 1000),
      snapshotHash: mockSnapHash,
      chaosMode: 'HIGH_VALUE_ESCALATION',
      verdict: 'ESCALATE_HITL',
      direction: 'LONG',
      sizeUsd: 420,
      jsd: 0.02,
      oracleDivPct: 0.18,
      evoiUsd: 1.85,
      x402Paid: false,
      x402Tx: null,
      execTx: null,
      scheduleId,
      fooledAgents: [],
    },
    topicId
  );
  console.log(`   HCS Escalation Seq #: ${hcsC.sequenceNumber}`);

  console.log('   Submitting ScheduleSignTransaction with Human Co-Signer (0.0.11726942)...');
  const approval = await approveHitlEscalation({
    scheduleId,
    executeSwapAfterSign: true,
    hcsTopicId: topicId,
  });

  if (!approval.approved || !approval.signTxId) {
    throw new Error(`Outcome C Human Co-Sign failed: ${approval.error}`);
  }

  // Extra wait if Mirror Node needed 2 more seconds to populate executed_timestamp
  let postMirror = approval.mirrorStatus;
  if (!postMirror?.executedTimestamp) {
    await sleep(3000);
    postMirror = await fetchMirrorScheduleStatus(scheduleId);
  }

  console.log(`✅ Human Co-Sign Executed On-Chain!`);
  console.log(`   Sign Tx:     ${approval.signTxId}`);
  console.log(`   HashScan:    ${approval.hashscanSignTxUrl}`);
  console.log(`   Mirror Executed Timestamp: ${postMirror?.executedTimestamp ?? 'indexing...'}`);
  if (approval.swapResult?.executed) {
    console.log(
      `   Post-HITL SaucerSwap V2 Tx: ${approval.swapResult.transactionId} (${approval.swapResult.hashscanTxUrl})`
    );
  }
  console.log(`   HCS Approval Seq #: ${approval.hcsReceipt?.sequenceNumber ?? 'N/A'}\n`);

  // ------------------------------------------------------------------
  // MIRROR NODE HCS READBACK VERIFICATION
  // ------------------------------------------------------------------
  await sleep(4000);
  const stream = await fetchHcsAuditStream(topicId, 25);
  console.log('--- LIVE MIRROR NODE HCS READBACK ---');
  console.log(`   Topic ID:            ${stream.topicId}`);
  console.log(`   Total Messages:      ${stream.totalFetched}`);
  console.log(`   Structured Verdicts: ${stream.verdicts.length}`);
  console.log(`   HITL Resolutions:    ${stream.hitlEvents.length}`);
  console.log(`   HAK v4 Hook Events:  ${stream.hakHookEvents.length}`);
  console.log(`   HashScan Topic URL:  ${stream.hashscanTopicUrl}\n`);

  console.log('🎉 ALL 3 BLOCK 3 HEDERA TESTNET OUTCOMES VERIFIED LIVE ON HASHSCAN!');
  closeHederaClients();
}

main().catch((err) => {
  console.error('❌ test-block3-live.ts failed:', err);
  closeHederaClients();
  process.exit(1);
});
