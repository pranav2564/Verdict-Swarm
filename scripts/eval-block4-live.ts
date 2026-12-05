import path from 'node:path';
import dotenv from 'dotenv';
import { executeRogueCapOverrideProof } from '../src/ens/eac-proof';
import { resolveFullEnsSwarmDirectory } from '../src/ens/resolver';
import { closeHederaClients } from '../src/hedera/client';
import { readLiveStrategistReputation } from '../src/hedera/erc8004';
import { rejectHitlEscalation } from '../src/hedera/hitl';
import { runVerdictCycle } from '../src/orchestrator/run-cycle';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

async function main() {
  console.log('========================================================================');
  console.log('  VERDICT SWARM — BLOCK 4 LIVE ON-CHAIN E2E VERIFICATION');
  console.log('  (Hedera Testnet ERC-8004/HCS-14 + Ethereum Sepolia ENSv2/EAC)');
  console.log('========================================================================\n');

  // Stage 1: Dynamic ENSv2 Sepolia Resolution (Zero Hardcoding)
  console.log('[Stage 1] Resolving ENSv2 Governance & ENSIP-25/26 Directory from Sepolia...');
  const directory = await resolveFullEnsSwarmDirectory({ bypassCache: true });
  console.log(`  Parent Domain:        ${directory.parentDomain}`);
  console.log(`  PermissionedResolver: ${directory.resolverAddress}`);
  console.log(`  UserRegistry:         ${directory.subregistryAddress}`);
  console.log(`  risk.max_notional:    $${directory.governancePolicy.maxNotionalUsd} (resolvedFromChain=${directory.governancePolicy.resolvedFromChain})`);
  console.log(`  risk.min_rr:          ${directory.governancePolicy.minRewardToRisk}:1`);
  console.log(`  hedera.hcs_topic:     ${directory.governancePolicy.hcsTopicId}`);
  console.log(`  EAC agent->status:    ${directory.eacRoles.agentCanUpdateStatus} | agent->risk.max_notional: ${directory.eacRoles.agentCanMutateRiskCap}`);
  for (const agent of directory.agents) {
    console.log(
      `  [${agent.role}] ${agent.ensName} | ERC-8004=#${agent.erc8004AgentId} | ENSIP-25=${agent.ensip25Verified} (bidirectional=${agent.ensip25BidirectionalVerified}) | UAID=${agent.hcs14Uaid?.slice(0, 42)}...`
    );
  }
  if (!directory.governancePolicy.resolvedFromChain) {
    throw new Error('Stage 1 FAILED: governancePolicy.resolvedFromChain must be true');
  }
  if (!directory.eacRoles.agentCanUpdateStatus || directory.eacRoles.agentCanMutateRiskCap) {
    throw new Error('Stage 1 FAILED: ENSv2 EAC role separation invalid');
  }
  if (!directory.agents.every((a) => a.ensip25BidirectionalVerified)) {
    throw new Error('Stage 1 FAILED: Not all 4 agents passed ENSIP-25 bidirectional verification');
  }
  console.log('✅ Stage 1 PASSED\n');

  // Stage 2: Live Sepolia ENSv2 EAC Unauthorized-Write Revert Proof
  console.log('[Stage 2] Executing Live Sepolia ENSv2 EAC Rogue Cap Override Revert Proof...');
  const eacProof = await executeRogueCapOverrideProof({ attemptedMaxNotionalUsd: '50000' });
  console.log(`  Decoded Error:        ${eacProof.decodedErrorName}`);
  console.log(`  Reverted On-Chain:    ${eacProof.revertedOnChain}`);
  console.log(`  Cap Unchanged:        $${eacProof.currentMaxNotionalBefore} -> $${eacProof.currentMaxNotionalAfter} (${eacProof.capUnchanged})`);
  console.log(`  Sepolia Etherscan Tx: ${eacProof.etherscanTxUrl}`);
  if (!eacProof.revertedOnChain || !eacProof.capUnchanged) {
    throw new Error('Stage 2 FAILED: EAC revert proof did not revert cleanly on Sepolia');
  }
  console.log('✅ Stage 2 PASSED\n');

  // Stage 3: Live FAKE_HEADLINE Trap -> ERC-8004 On-Chain Weight Drop Anchored to HCS
  console.log('[Stage 3] Running Live FAKE_HEADLINE Trap to Verify On-Chain ERC-8004 Weight Slash...');
  const repBefore = await readLiveStrategistReputation(directory.parentDomain);
  console.log(`  Before Scores:  ${JSON.stringify(repBefore.scores)}`);
  console.log(`  Before Weights: ${JSON.stringify(repBefore.weights)}`);

  const fakeCycle = await runVerdictCycle({
    chaosMode: 'FAKE_HEADLINE',
  });
  console.log(`  Verdict:        ${fakeCycle.verdict.verdict} | Policy: ${fakeCycle.policyStatus}`);
  console.log(`  Attack Detected:${fakeCycle.redTeam.attackDetected} | Fooled: ${JSON.stringify(fakeCycle.redTeam.fooledAgents)}`);
  console.log(`  HCS Receipt:    topic=${fakeCycle.hcsReceipt?.topicId} seq=#${fakeCycle.hcsReceipt?.sequenceNumber}`);
  console.log(`  After Scores:   ${JSON.stringify(fakeCycle.reputationUpdate?.afterScores)}`);
  console.log(`  After Weights:  ${JSON.stringify(fakeCycle.reputationUpdate?.afterWeights)}`);
  console.log(`  ERC-8004 Txs:   ${JSON.stringify(fakeCycle.proofLinks.erc8004TxUrls)}`);

  if (!fakeCycle.ensPolicy.resolvedFromChain) {
    throw new Error('Stage 3 FAILED: runVerdictCycle did not resolve ENSv2 from chain');
  }
  if (!fakeCycle.reputationUpdate || fakeCycle.reputationUpdate.receipts.length !== 3) {
    throw new Error('Stage 3 FAILED: ERC-8004 feedback receipts missing');
  }
  const fooled = fakeCycle.redTeam.fooledAgents;
  if (fooled.length > 0) {
    const firstFooled = fooled[0]!;
    const wBefore = fakeCycle.reputationUpdate.beforeWeights[firstFooled];
    const wAfter = fakeCycle.reputationUpdate.afterWeights[firstFooled];
    console.log(
      `  Verified Slash: "${firstFooled}" weight dropped ${(wBefore * 100).toFixed(2)}% -> ${(wAfter * 100).toFixed(2)}%`
    );
    if (!(wAfter < wBefore)) {
      throw new Error(`Stage 3 FAILED: Fooled strategist "${firstFooled}" weight did not drop (${wBefore} -> ${wAfter})`);
    }
  }
  console.log('✅ Stage 3 PASSED\n');

  // Stage 4: Live HIGH_VALUE_ESCALATION -> Dynamic Vol-Scaled Budget Crosses Sepolia Cap
  console.log('[Stage 4] Running Live HIGH_VALUE_ESCALATION Cycle Against Dynamic Sepolia Cap...');
  const escCycle = await runVerdictCycle({
    chaosMode: 'HIGH_VALUE_ESCALATION',
  });
  console.log(`  Realized Vol:   ${(escCycle.verdict.realizedVolatility * 100).toFixed(2)}%`);
  console.log(`  Dynamic Budget: $${escCycle.verdict.drawdownBudgetUsd}`);
  console.log(`  Computed Size:  $${escCycle.verdict.computedSizeUsd} vs ENSv2 Cap $${escCycle.ensPolicy.maxNotionalUsd}`);
  console.log(`  Verdict:        ${escCycle.verdict.verdict} | Policy: ${escCycle.policyStatus}`);
  console.log(`  Schedule ID:    ${escCycle.hitlEscalation?.record?.scheduleId ?? 'none'}`);
  console.log(`  Schedule URL:   ${escCycle.proofLinks.scheduleUrl ?? 'none'}`);

  if (escCycle.verdict.verdict !== 'ESCALATE_HITL' || !escCycle.hitlEscalation?.record?.scheduleId) {
    throw new Error(
      `Stage 4 FAILED: Expected ESCALATE_HITL with live ScheduleId, got ${escCycle.verdict.verdict} (size=$${escCycle.verdict.computedSizeUsd})`
    );
  }
  // Cleanly delete the test scheduled tx so no stale schedule lingers
  const rejected = await rejectHitlEscalation({
    scheduleId: escCycle.hitlEscalation.record.scheduleId,
    reason: 'Block 4 E2E verification cleanup',
  });
  console.log(`  Cleanup Reject: ${rejected.hashscanDeleteTxUrl ?? rejected.hcsReceipt?.hashscanTxUrl}`);
  console.log('✅ Stage 4 PASSED\n');

  console.log('🎉 ALL 4 LIVE BLOCK 4 ON-CHAIN VERIFICATION STAGES PASSED!');
  closeHederaClients();
}

main().catch((err) => {
  console.error('❌ eval-block4-live.ts failed:', err);
  closeHederaClients();
  process.exit(1);
});
