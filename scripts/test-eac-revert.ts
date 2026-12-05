import path from 'node:path';
import dotenv from 'dotenv';
import { executeRogueCapOverrideProof } from '../src/ens/eac-proof';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

async function main() {
  const attempted = process.argv[2]?.trim() || '50000';
  console.log('=== Verdict Swarm — Live Sepolia ENSv2 EAC Rogue-Override Revert Proof ===');
  console.log(`Attempting unauthorized Agent write: risk.max_notional = "${attempted}"...\n`);

  const proof = await executeRogueCapOverrideProof({
    attemptedMaxNotionalUsd: attempted,
  });

  console.log('Result:');
  console.log(`  Parent Domain:             ${proof.parentDomain}`);
  console.log(`  PermissionedResolver:      ${proof.resolverAddress}`);
  console.log(`  Rogue Agent Address:       ${proof.agentAddress}`);
  console.log(`  agentCanUpdateStatus:      ${proof.agentCanUpdateStatus}`);
  console.log(`  agentCanMutateRiskCap:     ${proof.agentCanMutateRiskCap}`);
  console.log(`  Decoded EAC Error:         ${proof.decodedErrorName}`);
  console.log(`  Error Details:             ${proof.decodedErrorSummary}`);
  console.log(`  Reverted On-Chain:         ${proof.revertedOnChain}`);
  console.log(`  risk.max_notional Before:  $${proof.currentMaxNotionalBefore}`);
  console.log(`  risk.max_notional After:   $${proof.currentMaxNotionalAfter} (unchanged=${proof.capUnchanged})`);
  console.log(`  Block Number / Gas Used:   #${proof.blockNumber} (${proof.gasUsed} gas)`);
  console.log(`  Sepolia Etherscan Tx:      ${proof.etherscanTxUrl}`);

  if (!proof.revertedOnChain || !proof.capUnchanged) {
    throw new Error('EAC revert proof failed safety assertions!');
  }

  console.log('\n✅ PASS: ENSv2 Enhanced Access Control blocked rogue agent cap override live on Sepolia!');
}

main().catch((err) => {
  console.error('❌ test-eac-revert.ts failed:', err);
  process.exit(1);
});
