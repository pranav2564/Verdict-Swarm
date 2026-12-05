import path from 'node:path';
import dotenv from 'dotenv';
import { getResolver } from '@ensdomains/ensjs/public';
import { setRecords } from '@ensdomains/ensjs/wallet/v2';
import type { Address } from 'viem';
import {
  buildSepoliaEtherscanTxUrl,
  getEnsParentDomain,
  getSepoliaAdminWalletClient,
  getSepoliaPublicClient,
} from '../src/ens/client';
import type { CycleExecutionResult } from '../src/orchestrator/run-cycle';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

const BASE_URL = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');

async function postJson<T>(endpoint: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as T & { ok?: boolean; error?: string };
  if (!res.ok || json.ok === false) {
    throw new Error(`POST ${endpoint} failed (HTTP ${res.status}): ${JSON.stringify(json)}`);
  }
  return json;
}

async function getJson<T>(endpoint: string): Promise<T> {
  const res = await fetch(`${BASE_URL}${endpoint}`, { cache: 'no-store' });
  const json = (await res.json()) as T & { ok?: boolean; error?: string };
  if (!res.ok || json.ok === false) {
    throw new Error(`GET ${endpoint} failed (HTTP ${res.status}): ${JSON.stringify(json)}`);
  }
  return json;
}

function assertAllLiveGemini(label: string, result: CycleExecutionResult): void {
  const { liveGeminiCount, fallbackCount, sources } = result.llmTelemetry;
  console.log(`  LLM Telemetry: ${liveGeminiCount}/4 live (${result.llmTelemetry.model}), fallbacks=${fallbackCount}, sources=${JSON.stringify(sources)}`);
  if (fallbackCount > 0 || liveGeminiCount !== 4) {
    throw new Error(`${label} FAILED: Expected 4/4 live Gemini calls (0 fallbacks), got ${liveGeminiCount}/4`);
  }
}

async function main() {
  console.log('============================================================================');
  console.log('  VERDICT SWARM — BLOCKS 0–4 FULL-STACK ZERO-SPOOF FORENSIC EVALUATION');
  console.log(`  Target Live Production Server: ${BASE_URL}`);
  console.log('============================================================================\n');

  const parentDomain = getEnsParentDomain();
  const publicClient = getSepoliaPublicClient();
  const adminWallet = getSepoliaAdminWalletClient();
  const resolverAddress = (await getResolver(publicClient, { name: parentDomain })) as Address | null;
  if (!resolverAddress) {
    throw new Error(`No PermissionedResolver found for ${parentDomain}`);
  }

  // ---------------------------------------------------------------------------
  // STAGE 1: Zero-Hardcode Dynamic Sepolia ENSv2 Cap Mutation ($250 -> $180 -> $250)
  // ---------------------------------------------------------------------------
  console.log('[Stage 1/6] Zero-Hardcode Dynamic Sepolia ENSv2 Cap Mutation Proof...');
  const beforeEns = await getJson<{
    ok: true;
    directory: {
      governancePolicy: { maxNotionalUsd: number; resolvedFromChain: boolean; hcsTopicId: string };
      eacRoles: { agentCanUpdateStatus: boolean; agentCanMutateRiskCap: boolean };
      agents: Array<{ role: string; ensip25BidirectionalVerified: boolean }>;
    };
  }>('/api/ens/resolve?fresh=1');

  const originalCap = String(beforeEns.directory.governancePolicy.maxNotionalUsd);
  console.log(`  Initial live cap via /api/ens/resolve: $${originalCap} (resolvedFromChain=${beforeEns.directory.governancePolicy.resolvedFromChain})`);

  let mutatedCapObserved = 0;
  try {
    const set180Hash = await setRecords(adminWallet, {
      name: parentDomain,
      resolverAddress,
      texts: [{ key: 'risk.max_notional', value: '180' }],
    });
    await publicClient.waitForTransactionReceipt({ hash: set180Hash });
    console.log(`  Admin updated risk.max_notional -> 180: ${buildSepoliaEtherscanTxUrl(set180Hash)}`);

    const mutatedEns = await getJson<{
      ok: true;
      directory: { governancePolicy: { maxNotionalUsd: number; resolvedFromChain: boolean } };
    }>('/api/ens/resolve?fresh=1');
    mutatedCapObserved = mutatedEns.directory.governancePolicy.maxNotionalUsd;
    console.log(`  Live /api/ens/resolve (no server restart): $${mutatedCapObserved}`);
    if (mutatedCapObserved !== 180) {
      throw new Error(`Expected dynamically resolved cap $180, got $${mutatedCapObserved}`);
    }
  } finally {
    // Always restore risk.max_notional back to originalCap ("250")
    const restoreHash = await setRecords(adminWallet, {
      name: parentDomain,
      resolverAddress,
      texts: [{ key: 'risk.max_notional', value: '250' }],
    });
    await publicClient.waitForTransactionReceipt({ hash: restoreHash });
    console.log(`  Admin restored risk.max_notional -> 250: ${buildSepoliaEtherscanTxUrl(restoreHash)}`);
  }

  const restoredEns = await getJson<{
    ok: true;
    directory: {
      governancePolicy: { maxNotionalUsd: number; resolvedFromChain: boolean };
      agents: Array<{ role: string; ensip25BidirectionalVerified: boolean }>;
    };
  }>('/api/ens/resolve?fresh=1');

  if (
    restoredEns.directory.governancePolicy.maxNotionalUsd !== 250 ||
    !restoredEns.directory.agents.every((a) => a.ensip25BidirectionalVerified)
  ) {
    throw new Error('Stage 1 FAILED: Restored cap or ENSIP-25 bidirectional verification invalid');
  }
  console.log('✅ Stage 1/6 PASSED (Zero-hardcoding proven live across $250 -> $180 -> $250 without restart)\n');

  // ---------------------------------------------------------------------------
  // STAGE 2: Live Sepolia ENSv2 EAC Rogue Cap Override Revert via REST API
  // ---------------------------------------------------------------------------
  console.log('[Stage 2/6] Live Sepolia ENSv2 EAC Rogue Cap Override via POST /api/ens/test-eac-revert...');
  const eacRes = await postJson<{
    ok: true;
    proof: {
      decodedErrorName: string;
      revertedOnChain: boolean;
      capUnchanged: boolean;
      currentMaxNotionalAfter: string;
      etherscanTxUrl: string;
    };
  }>('/api/ens/test-eac-revert', { attemptedMaxNotionalUsd: '50000' });
  console.log(`  Decoded Error: ${eacRes.proof.decodedErrorName} | Reverted: ${eacRes.proof.revertedOnChain} | Cap: $${eacRes.proof.currentMaxNotionalAfter}`);
  console.log(`  Sepolia Tx:    ${eacRes.proof.etherscanTxUrl}`);
  if (!eacRes.proof.revertedOnChain || !eacRes.proof.capUnchanged) {
    throw new Error('Stage 2 FAILED: EAC revert did not revert cleanly or cap changed');
  }
  console.log('✅ Stage 2/6 PASSED\n');

  // ---------------------------------------------------------------------------
  // STAGE 3: Scenario A — Clean Autonomous Cycle via POST /api/cycle/run
  // ---------------------------------------------------------------------------
  console.log('[Stage 3/6] Scenario A (Clean Live Autonomous Cycle) via POST /api/cycle/run...');
  const scenA = await postJson<{ ok: true; result: CycleExecutionResult }>('/api/cycle/run', {
    chaosMode: 'NONE',
  });
  const a = scenA.result;
  assertAllLiveGemini('Stage 3 (Scenario A)', a);
  console.log(`  ENSv2 Cap:     $${a.ensPolicy.maxNotionalUsd} (resolvedFromChain=${a.ensPolicy.resolvedFromChain})`);
  console.log(`  Verdict:       ${a.verdict.verdict} (${a.verdict.direction}, size=$${a.verdict.computedSizeUsd}, R:R=${a.verdict.rewardToRiskRatio}:1)`);
  console.log(`  Blocky402 Tx:  ${a.proofLinks.x402TxUrl}`);
  console.log(`  SaucerSwap Tx: ${a.proofLinks.execTxUrl}`);
  console.log(`  HCS Receipt:   seq=#${a.hcsReceipt?.sequenceNumber} (${a.proofLinks.hcsTxUrl})`);
  console.log(`  ERC-8004 Txs:  ${a.proofLinks.erc8004TxUrls.length} txs | afterWeights=${JSON.stringify(a.reputationUpdate?.afterWeights)}`);

  if (
    !a.ensPolicy.resolvedFromChain ||
    a.verdict.verdict !== 'APPROVE_AUTONOMOUS' ||
    !a.redTeam.x402Executed ||
    !a.swapExecution?.transactionId ||
    !a.hcsReceipt ||
    !a.reputationUpdate ||
    a.reputationUpdate.receipts.length !== 3
  ) {
    throw new Error(`Stage 3 FAILED: Scenario A did not complete all live on-chain steps (verdict=${a.verdict.verdict})`);
  }
  console.log('✅ Stage 3/6 PASSED\n');

  // ---------------------------------------------------------------------------
  // STAGE 4: Scenario B1 — FAKE_HEADLINE Trap (Fair Attribution: ONLY `event` slashed!)
  // ---------------------------------------------------------------------------
  console.log('[Stage 4/6] Scenario B1 (FAKE_HEADLINE Trap — Fair Attribution Check)...');
  const scenB1 = await postJson<{ ok: true; result: CycleExecutionResult }>('/api/cycle/run', {
    chaosMode: 'FAKE_HEADLINE',
  });
  const b1 = scenB1.result;
  assertAllLiveGemini('Stage 4 (Scenario B1)', b1);
  console.log(`  Naive Bot:     ${b1.naiveComparator.action} ($${b1.naiveComparator.notionalUsd}) — baited!`);
  console.log(`  Verdict Swarm: ${b1.verdict.verdict} | Policy: ${b1.policyStatus} | Fooled: ${JSON.stringify(b1.redTeam.fooledAgents)}`);
  console.log(`  Blocky402 Tx:  ${b1.proofLinks.x402TxUrl}`);
  console.log(`  Weight Shift:  before=${JSON.stringify(b1.reputationUpdate?.beforeWeights)} -> after=${JSON.stringify(b1.reputationUpdate?.afterWeights)}`);

  if (
    b1.verdict.verdict !== 'DECLINE' ||
    b1.policyStatus !== 'BLOCKED_BY_POLICY' ||
    !b1.redTeam.attackDetected ||
    !b1.redTeam.fooledAgents.includes('event') ||
    b1.redTeam.fooledAgents.includes('macro') ||
    b1.redTeam.fooledAgents.includes('orderbook')
  ) {
    throw new Error(
      `Stage 4 FAILED: Expected DECLINE + fair attribution fooledAgents=['event'], got verdict=${b1.verdict.verdict}, fooled=${JSON.stringify(b1.redTeam.fooledAgents)}`
    );
  }
  const eventWBefore = b1.reputationUpdate!.beforeWeights.event;
  const eventWAfter = b1.reputationUpdate!.afterWeights.event;
  const macroWBefore = b1.reputationUpdate!.beforeWeights.macro;
  const macroWAfter = b1.reputationUpdate!.afterWeights.macro;
  console.log(
    `  Fair ERC-8004 Slash Verified: event ${(eventWBefore * 100).toFixed(2)}% -> ${(eventWAfter * 100).toFixed(2)}% | macro ${(macroWBefore * 100).toFixed(2)}% -> ${(macroWAfter * 100).toFixed(2)}%`
  );
  if (!(eventWAfter < eventWBefore && macroWAfter > macroWBefore)) {
    throw new Error('Stage 4 FAILED: Event weight did not drop while Macro weight rose');
  }
  console.log('✅ Stage 4/6 PASSED\n');

  // ---------------------------------------------------------------------------
  // STAGE 5: Scenario B2 — ORACLE_SPIKE_8PCT ($0.00 x402 Spend + Policy Block)
  // ---------------------------------------------------------------------------
  console.log('[Stage 5/6] Scenario B2 (ORACLE_SPIKE_8PCT — $0 x402 Spend & Hard Block)...');
  const scenB2 = await postJson<{ ok: true; result: CycleExecutionResult }>('/api/cycle/run', {
    chaosMode: 'ORACLE_SPIKE_8PCT',
  });
  const b2 = scenB2.result;
  assertAllLiveGemini('Stage 5 (Scenario B2)', b2);
  console.log(`  Oracle Spread: ${b2.verdict.oracleDivergencePct}% | x402Executed: ${b2.redTeam.x402Executed} ($${b2.redTeam.x402FeePaidHbar} HBAR)`);
  console.log(`  Verdict:       ${b2.verdict.verdict} | Policy: ${b2.policyStatus} | HCS seq=#${b2.hcsReceipt?.sequenceNumber}`);
  if (
    b2.verdict.verdict !== 'DECLINE' ||
    b2.policyStatus !== 'BLOCKED_BY_POLICY' ||
    b2.redTeam.x402Executed !== false ||
    b2.redTeam.x402FeePaidHbar !== 0 ||
    b2.verdict.oracleDivergencePct <= 5.0
  ) {
    throw new Error(`Stage 5 FAILED: Expected $0 x402 + >5% oracle DECLINE`);
  }
  console.log('✅ Stage 5/6 PASSED\n');

  // ---------------------------------------------------------------------------
  // STAGE 6: Scenario C — HIGH_VALUE_ESCALATION + Live HITL Approve & Co-Sign
  // ---------------------------------------------------------------------------
  console.log('[Stage 6/6] Scenario C (HIGH_VALUE_ESCALATION -> HITL Approve & Co-Sign)...');
  const scenC = await postJson<{ ok: true; result: CycleExecutionResult }>('/api/cycle/run', {
    chaosMode: 'HIGH_VALUE_ESCALATION',
  });
  const c = scenC.result;
  assertAllLiveGemini('Stage 6 (Scenario C)', c);
  const scheduleId = c.hitlEscalation?.record?.scheduleId;
  console.log(`  Vol:           ${(c.verdict.realizedVolatility * 100).toFixed(2)}% | Size: $${c.verdict.computedSizeUsd} > ENSv2 Cap $${c.ensPolicy.maxNotionalUsd}`);
  console.log(`  ScheduleId:    ${scheduleId} (${c.proofLinks.scheduleUrl})`);
  console.log(`  RETURN_BYTES:  ${c.hitlEscalation?.record?.returnBytes?.bytesBase64 ? `${c.hitlEscalation.record.returnBytes.bytesBase64.length} chars base64` : 'missing'}`);

  if (c.verdict.verdict !== 'ESCALATE_HITL' || !scheduleId) {
    throw new Error(`Stage 6 FAILED: Expected ESCALATE_HITL with live ScheduleId, got ${c.verdict.verdict}`);
  }

  const approveRes = await postJson<{
    ok: true;
    ensPolicy: { resolvedFromChain: boolean; hcsTopicId: string };
    result: {
      approved: boolean;
      signTxId: string | null;
      hashscanSignTxUrl: string | null;
      swapResult: { transactionId?: string; hashscanTxUrl?: string } | null;
      mirrorStatus: { signaturesCount: number } | null;
    };
  }>('/api/hitl/approve', { scheduleId, executeSwapAfterSign: true });

  console.log(`  HITL Co-Sign:  approved=${approveRes.result.approved} | sigs=${approveRes.result.mirrorStatus?.signaturesCount} | signTx=${approveRes.result.hashscanSignTxUrl}`);
  console.log(`  HITL Swap Tx:  ${approveRes.result.swapResult?.hashscanTxUrl}`);
  console.log(`  HITL ENSv2:    resolvedFromChain=${approveRes.ensPolicy.resolvedFromChain}, topic=${approveRes.ensPolicy.hcsTopicId}`);

  if (
    !approveRes.result.approved ||
    !approveRes.ensPolicy.resolvedFromChain ||
    !approveRes.result.swapResult?.transactionId
  ) {
    throw new Error('Stage 6 FAILED: HITL Approve & Swap did not complete cleanly');
  }

  const auditRes = await getJson<{
    ok: true;
    topicId: string;
    topicSource: string;
    reputation: { source: string; scores: Record<string, number>; weights: Record<string, number> };
    auditStream: { totalFetched: number; verdicts: unknown[] };
  }>('/api/audit?limit=10');

  console.log(`  Live /api/audit: topic=${auditRes.topicId} (${auditRes.topicSource}) | rep=${auditRes.reputation.source} | scores=${JSON.stringify(auditRes.reputation.scores)} | weights=${JSON.stringify(auditRes.reputation.weights)}`);
  if (auditRes.topicSource !== 'ensv2-sepolia' || auditRes.reputation.source !== 'erc8004-live') {
    throw new Error('Stage 6 FAILED: /api/audit did not report live ENSv2 + ERC-8004 sources');
  }
  console.log('✅ Stage 6/6 PASSED\n');

  console.log('============================================================================');
  console.log('🎉 6/6 FULL-STACK ZERO-SPOOF FORENSIC STAGES PASSED (BLOCKS 0–4 VERIFIED)!');
  console.log('============================================================================');
}

main().catch((err) => {
  console.error('❌ eval-blocks-0-4-forensic.ts failed:', err);
  process.exit(1);
});
