import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

import { NextRequest } from 'next/server';
import { GET as getAuditRoute } from '@/app/api/audit/route';
import { POST as postHitlRejectRoute } from '@/app/api/hitl/reject/route';
import { GET as getPerceptionRoute } from '@/app/api/perception/route';
import { closeHederaClients, getConfiguredHcsTopicId } from '@/hedera/client';
import { createHitlEscalation, fetchMirrorScheduleStatus } from '@/hedera/hitl';
import { runVerdictCycle } from '@/orchestrator/run-cycle';

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`EVAL ASSERTION FAILED: ${message}`);
  }
}

async function main() {
  const topicId = getConfiguredHcsTopicId();
  assert(/^0\.0\.\d+$/.test(topicId), 'HEDERA_HCS_TOPIC_ID must be provisioned');

  console.log('====================================================================');
  console.log('Verdict Swarm — ZERO-SPOOF FULL-STACK EVAL (Blocks 0–3 End-to-End)');
  console.log(`HCS Topic: ${topicId} | Gemini Model: ${process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'}`);
  console.log('====================================================================\n');

  // ------------------------------------------------------------------
  // 1. Live Next.js Route: GET /api/perception
  // ------------------------------------------------------------------
  console.log('[1/6] Testing live GET /api/perception...');
  const percRes = await getPerceptionRoute(new NextRequest('http://localhost:3000/api/perception'));
  assert(percRes.status === 200, `GET /api/perception expected 200, got ${percRes.status}`);
  const percJson = (await percRes.json()) as {
    ok: boolean;
    snapshot: {
      sha256: string;
      pyth: Record<string, unknown>;
      chainlink: Record<string, unknown>;
      saucerswapV3: { orderbookId: string; pair: string; spreadBps: number };
    };
    telemetry: { oracleDivergencePct: number; oracleCheckPassed: boolean; realizedVolatility: number };
  };
  assert(percJson.ok, 'GET /api/perception ok must be true');
  assert(Object.keys(percJson.snapshot.pyth).length >= 6, 'Expected >= 6 Pyth/Spot quotes');
  assert(Object.keys(percJson.snapshot.chainlink).length >= 2, 'Expected >= 2 Chainlink quotes');
  console.log(
    `   ✅ Live Perception OK: ${Object.keys(percJson.snapshot.pyth).length} Pyth/Spot, ${Object.keys(percJson.snapshot.chainlink).length} Chainlink, V3 Book ${percJson.snapshot.saucerswapV3.orderbookId} (${percJson.snapshot.saucerswapV3.pair}, spread=${percJson.snapshot.saucerswapV3.spreadBps}bps), oracleSpread=${percJson.telemetry.oracleDivergencePct}%, vol=${percJson.telemetry.realizedVolatility}\n`
  );

  // ------------------------------------------------------------------
  // 2. Full 4-Stage runVerdictCycle(): ORACLE_SPIKE_8PCT (Scenario B2)
  // ------------------------------------------------------------------
  console.log('[2/6] Running FULL 4-stage runVerdictCycle(ORACLE_SPIKE_8PCT)...');
  const spikeCycle = await runVerdictCycle({ chaosMode: 'ORACLE_SPIKE_8PCT' });
  console.log(
    `   LLM Telemetry: live=${spikeCycle.llmTelemetry.liveGeminiCount}/4, fallback=${spikeCycle.llmTelemetry.fallbackCount}/4 (${JSON.stringify(spikeCycle.llmTelemetry.sources)})`
  );
  console.log(
    `   Oracle Div: ${spikeCycle.verdict.oracleDivergencePct}% | x402Paid: ${spikeCycle.redTeam.x402Executed} ($0 expected) | Verdict: ${spikeCycle.verdict.verdict} | Policy: ${spikeCycle.policyStatus}`
  );
  console.log(
    `   Naive Bot: ${spikeCycle.naiveComparator.action} $${spikeCycle.naiveComparator.notionalUsd} (fellForTrap=${spikeCycle.naiveComparator.fellForTrap}, simPnl=$${spikeCycle.naiveComparator.simulatedPnlImpactUsd})`
  );
  console.log(`   HCS Seq #: ${spikeCycle.hcsReceipt?.sequenceNumber} (${spikeCycle.proofLinks.hcsTxUrl})\n`);

  assert(
    spikeCycle.llmTelemetry.fallbackCount === 0,
    `Expected 0 LLM fallbacks on ORACLE_SPIKE_8PCT, got ${spikeCycle.llmTelemetry.fallbackCount}`
  );
  assert(spikeCycle.redTeam.x402Executed === false, 'ORACLE_SPIKE_8PCT MUST spend $0 on x402');
  assert(spikeCycle.verdict.verdict === 'DECLINE', 'ORACLE_SPIKE_8PCT MUST produce DECLINE');
  assert(spikeCycle.policyStatus === 'BLOCKED_BY_POLICY', 'HAK v4 policy MUST block ORACLE_SPIKE_8PCT');
  assert(spikeCycle.swapExecution?.executed === false, '$0 capital must move on ORACLE_SPIKE_8PCT');
  assert(Boolean(spikeCycle.hcsReceipt?.sequenceNumber), 'HCS audit log MUST be written');

  // ------------------------------------------------------------------
  // 3. Full 4-Stage runVerdictCycle(): FAKE_HEADLINE (Scenario B1 + FRESH Blocky402 x402!)
  // ------------------------------------------------------------------
  console.log('[3/6] Running FULL 4-stage runVerdictCycle(FAKE_HEADLINE) with FRESH Blocky402 x402...');
  const fakeNewsCycle = await runVerdictCycle({ chaosMode: 'FAKE_HEADLINE' });
  console.log(
    `   LLM Telemetry: live=${fakeNewsCycle.llmTelemetry.liveGeminiCount}/4, fallback=${fakeNewsCycle.llmTelemetry.fallbackCount}/4`
  );
  console.log(
    `   Desks: macro=${fakeNewsCycle.proposals[0].direction}, event=${fakeNewsCycle.proposals[1].direction}, orderbook=${fakeNewsCycle.proposals[2].direction} | JSD=${fakeNewsCycle.verdict.jsDivergence}`
  );
  console.log(
    `   EVOI: $${fakeNewsCycle.redTeam.evoiGate.evoiUsd} | x402Paid: ${fakeNewsCycle.redTeam.x402Executed} | Fresh Blocky402 Tx: ${fakeNewsCycle.redTeam.x402TxHash ?? 'NONE'}`
  );
  console.log(
    `   Corroborated: ${fakeNewsCycle.redTeam.corroborationResult?.corroborated} | Verdict: ${fakeNewsCycle.verdict.verdict} | Policy: ${fakeNewsCycle.policyStatus}`
  );
  console.log(
    `   Naive Bot: ${fakeNewsCycle.naiveComparator.action} $${fakeNewsCycle.naiveComparator.notionalUsd} (fellForTrap=${fakeNewsCycle.naiveComparator.fellForTrap}, simPnl=$${fakeNewsCycle.naiveComparator.simulatedPnlImpactUsd})`
  );
  console.log(`   HCS Seq #: ${fakeNewsCycle.hcsReceipt?.sequenceNumber} (${fakeNewsCycle.proofLinks.hcsTxUrl})\n`);

  assert(
    fakeNewsCycle.llmTelemetry.fallbackCount === 0,
    `Expected 0 LLM fallbacks on FAKE_HEADLINE, got ${fakeNewsCycle.llmTelemetry.fallbackCount}`
  );
  assert(fakeNewsCycle.redTeam.x402Executed === true, 'FAKE_HEADLINE must trigger live Blocky402 x402 corroboration');
  assert(
    Boolean(fakeNewsCycle.redTeam.x402TxHash) &&
      fakeNewsCycle.redTeam.x402TxHash !== '0.0.7162784@1796447335.138182815',
    'Expected a brand-new live Blocky402 x402 transaction hash!'
  );
  assert(
    fakeNewsCycle.redTeam.corroborationResult?.corroborated === false,
    'Live Tier-1 wire corroborator must falsify the uncorroborated fake headline'
  );
  assert(fakeNewsCycle.verdict.verdict === 'DECLINE', 'FAKE_HEADLINE MUST produce DECLINE');
  assert(fakeNewsCycle.policyStatus === 'BLOCKED_BY_POLICY', 'HAK v4 policy MUST block FAKE_HEADLINE');
  assert(fakeNewsCycle.swapExecution?.executed === false, '$0 capital must move on FAKE_HEADLINE');

  // ------------------------------------------------------------------
  // 4. Full 4-Stage runVerdictCycle(): CLEAN LIVE MARKET (Honest Gemini Check)
  // ------------------------------------------------------------------
  console.log('[4/6] Running FULL 4-stage runVerdictCycle(NONE — Live Market)...');
  const cleanCycle = await runVerdictCycle({ chaosMode: 'NONE' });
  console.log(
    `   LLM Telemetry: live=${cleanCycle.llmTelemetry.liveGeminiCount}/4, fallback=${cleanCycle.llmTelemetry.fallbackCount}/4`
  );
  console.log(
    `   Desks: macro=${cleanCycle.proposals[0].direction}(c=${cleanCycle.proposals[0].conviction}), event=${cleanCycle.proposals[1].direction}(c=${cleanCycle.proposals[1].conviction}), orderbook=${cleanCycle.proposals[2].direction}(c=${cleanCycle.proposals[2].conviction})`
  );
  console.log(
    `   JSD=${cleanCycle.verdict.jsDivergence} | R:R=${cleanCycle.verdict.rewardToRiskRatio} | S*=$${cleanCycle.verdict.computedSizeUsd} | Verdict=${cleanCycle.verdict.verdict} | Policy=${cleanCycle.policyStatus}`
  );
  if (cleanCycle.verdict.declineReasons.length > 0) {
    console.log(`   Honest Market Decline Reasons: ${cleanCycle.verdict.declineReasons.join('; ')}`);
  }
  if (cleanCycle.proofLinks.execTxUrl) {
    console.log(`   Live SaucerSwap V2 Tx: ${cleanCycle.proofLinks.execTxUrl}`);
  }
  if (cleanCycle.proofLinks.x402TxUrl) {
    console.log(`   Live Blocky402 Tx:     ${cleanCycle.proofLinks.x402TxUrl}`);
  }
  console.log(`   HCS Seq #: ${cleanCycle.hcsReceipt?.sequenceNumber} (${cleanCycle.proofLinks.hcsTxUrl})\n`);

  assert(
    cleanCycle.llmTelemetry.fallbackCount === 0,
    `Expected 0 LLM fallbacks on CLEAN cycle, got ${cleanCycle.llmTelemetry.fallbackCount}`
  );
  assert(Boolean(cleanCycle.hcsReceipt?.sequenceNumber), 'CLEAN cycle must log to HCS');

  // ------------------------------------------------------------------
  // 5. Live HITL Reject Path via POST /api/hitl/reject (ScheduleDeleteTransaction)
  // ------------------------------------------------------------------
  console.log('[5/6] Testing live HITL Reject path (ScheduleCreate -> POST /api/hitl/reject -> Mirror Node deleted=true)...');
  const pendingEsc = await createHitlEscalation(
    {
      cycleId: `vs-eval-reject-${Date.now()}`,
      direction: 'LONG',
      notionalUsd: 380,
      maxAutonomousNotionalUsd: 250,
      oracleDivergencePct: 0.15,
      provenancePassed: true,
      attackDetected: false,
      rewardToRisk: 2.7,
      minRewardToRisk: 2.0,
    },
    { hcsTopicId: topicId }
  );
  assert(pendingEsc.created && pendingEsc.record, `Failed to create pending HITL schedule: ${pendingEsc.error}`);
  const rejectScheduleId = pendingEsc.record.scheduleId;

  const rejectReq = new NextRequest('http://localhost:3000/api/hitl/reject', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scheduleId: rejectScheduleId,
      reason: 'Blocks 0-3 E2E eval verification of ScheduleDeleteTransaction',
    }),
  });
  const rejectRes = await postHitlRejectRoute(rejectReq);
  assert(rejectRes.status === 200, `POST /api/hitl/reject expected 200, got ${rejectRes.status}`);
  const rejectJson = (await rejectRes.json()) as {
    ok: boolean;
    result: {
      rejected: boolean;
      deleteTxId: string | null;
      hashscanDeleteTxUrl: string | null;
      hcsReceipt: { sequenceNumber: number } | null;
    };
  };
  assert(rejectJson.ok && rejectJson.result.rejected && rejectJson.result.deleteTxId, 'HITL reject failed');

  await sleep(4000);
  const mirrorAfterDelete = await fetchMirrorScheduleStatus(rejectScheduleId);
  assert(
    mirrorAfterDelete?.deleted === true,
    `Expected Mirror Node deleted=true for ${rejectScheduleId}, got ${JSON.stringify(mirrorAfterDelete)}`
  );
  console.log(
    `   ✅ Schedule ${rejectScheduleId} deleted on-chain! Delete Tx: ${rejectJson.result.deleteTxId} | Mirror deleted=true | HCS Seq #: ${rejectJson.result.hcsReceipt?.sequenceNumber}\n`
  );

  // ------------------------------------------------------------------
  // 6. Live Next.js Route: GET /api/audit
  // ------------------------------------------------------------------
  console.log('[6/6] Testing live GET /api/audit route handler...');
  const auditRes = await getAuditRoute(new NextRequest('http://localhost:3000/api/audit?limit=30'));
  assert(auditRes.status === 200, `GET /api/audit expected 200, got ${auditRes.status}`);
  const auditJson = (await auditRes.json()) as {
    ok: boolean;
    topicId: string;
    auditStream: {
      totalFetched: number;
      verdicts: unknown[];
      hitlEvents: unknown[];
      hakHookEvents: unknown[];
    };
    hitlQueue: unknown[];
  };
  assert(auditJson.ok && auditJson.topicId === topicId, 'GET /api/audit returned unexpected topic');
  assert(auditJson.auditStream.verdicts.length >= 5, 'Expected >= 5 structured verdicts on HCS');
  assert(auditJson.auditStream.hitlEvents.length >= 2, 'Expected >= 2 HITL resolutions (APPROVED + REJECTED) on HCS');
  console.log(
    `   ✅ GET /api/audit OK: total=${auditJson.auditStream.totalFetched}, verdicts=${auditJson.auditStream.verdicts.length}, hitlEvents=${auditJson.auditStream.hitlEvents.length}, hakHookEvents=${auditJson.auditStream.hakHookEvents.length}, hitlQueue=${auditJson.hitlQueue.length}\n`
  );

  console.log('🎉 ZERO-SPOOF FULL-STACK EVAL (BLOCKS 0–3) PASSED 100%!');
  closeHederaClients();
}

main().catch((err) => {
  console.error('❌ eval-blocks-0-3.ts FAILED:', err);
  closeHederaClients();
  process.exit(1);
});
