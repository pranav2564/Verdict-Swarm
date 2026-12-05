import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { TopicCreateTransaction, TopicMessageSubmitTransaction } from '@hiero-ledger/sdk';
import { resolveAppBaseUrl } from '../src/core/app-url';
import type { AgentRole, StrategistRole } from '../src/core/schemas';
import {
  buildHashScanTopicUrl,
  buildHashScanTxUrl,
  closeHederaClients,
  getOperatorClient,
  getOperatorConfig,
} from '../src/hedera/client';
import {
  deriveAgentHcs14Uaid,
  getConfiguredErc8004AgentIds,
  getErc8004IdentityRegistryAddress,
  getErc8004ReputationRegistryAddress,
  getHederaEvaluatorEvmAccount,
  getHederaOperatorEvmAccount,
  mintErc8004AgentIdentity,
  readErc8004AgentMetadata,
  readLiveStrategistReputation,
  seedBaselineStrategistFeedback,
} from '../src/hedera/erc8004';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

const ALL_ROLES: readonly AgentRole[] = ['macro', 'event', 'orderbook', 'redteam'];
const STRATEGIST_ROLES: readonly StrategistRole[] = ['macro', 'event', 'orderbook'];

const AGENT_ID_ENV_KEYS: Record<AgentRole, string> = {
  macro: 'ERC8004_MACRO_AGENT_ID',
  event: 'ERC8004_EVENT_AGENT_ID',
  orderbook: 'ERC8004_ORDERBOOK_AGENT_ID',
  redteam: 'ERC8004_REDTEAM_AGENT_ID',
};

const UAID_ENV_KEYS: Record<AgentRole, string> = {
  macro: 'HCS14_MACRO_UAID',
  event: 'HCS14_EVENT_UAID',
  orderbook: 'HCS14_ORDERBOOK_UAID',
  redteam: 'HCS14_REDTEAM_UAID',
};

function upsertEnvValue(envFilePath: string, key: string, value: string): void {
  process.env[key] = value;
  if (!fs.existsSync(envFilePath)) {
    fs.writeFileSync(envFilePath, `${key}=${value}\n`, 'utf8');
    return;
  }
  const original = fs.readFileSync(envFilePath, 'utf8');
  const lineRegex = new RegExp(`^${key}=.*$`, 'm');
  const updated = lineRegex.test(original)
    ? original.replace(lineRegex, `${key}=${value}`)
    : `${original.trimEnd()}\n${key}=${value}\n`;
  fs.writeFileSync(envFilePath, updated, 'utf8');
}

async function ensureHcsAuditTopic(envPath: string): Promise<string> {
  const existingTopicId = process.env.HEDERA_HCS_TOPIC_ID?.trim();
  const operatorCfg = getOperatorConfig();
  const client = getOperatorClient();

  console.log('=== Part 1: Hedera Consensus Service (HCS) Audit Topic ===');
  console.log(`Operator Account: ${operatorCfg.accountId}`);

  if (existingTopicId && /^0\.0\.\d+$/.test(existingTopicId)) {
    console.log(`✅ Existing HEDERA_HCS_TOPIC_ID already provisioned: ${existingTopicId}`);
    console.log(`   HashScan Topic: ${buildHashScanTopicUrl(existingTopicId)}`);
    return existingTopicId;
  }

  console.log('Creating live Hedera Consensus Service (HCS) Audit Topic on Testnet...');
  const createTx = new TopicCreateTransaction()
    .setTopicMemo('Verdict Swarm Immutable Audit Ledger v1.0')
    .setAdminKey(operatorCfg.publicKeyObj);

  const createResponse = await createTx.execute(client);
  const createReceipt = await createResponse.getReceipt(client);
  const topicId = createReceipt.topicId?.toString();

  if (!topicId) {
    throw new Error('TopicCreateTransaction succeeded without returning a topicId');
  }

  const genesisPayload = JSON.stringify({
    v: '1.0',
    type: 'GENESIS',
    project: 'Verdict Swarm',
    network: 'hedera:testnet',
    operator: operatorCfg.accountId,
    ts: Math.floor(Date.now() / 1000),
  });

  const submitTx = new TopicMessageSubmitTransaction()
    .setTopicId(topicId)
    .setMessage(genesisPayload);
  const submitResponse = await submitTx.execute(client);
  const submitReceipt = await submitResponse.getReceipt(client);

  upsertEnvValue(envPath, 'HEDERA_HCS_TOPIC_ID', topicId);

  console.log('✅ Provisioned Live Hedera HCS Audit Topic:');
  console.log(`   Topic ID:        ${topicId}`);
  console.log(`   Create HashScan: ${buildHashScanTxUrl(createResponse.transactionId.toString())}`);
  console.log(`   Genesis Seq #:   ${submitReceipt.topicSequenceNumber?.toString() ?? '1'}`);
  console.log(`   Topic HashScan:  ${buildHashScanTopicUrl(topicId)}`);
  return topicId;
}

async function ensureErc8004AndHcs14(envPath: string, hcsTopicId: string): Promise<void> {
  const parentDomain = process.env.ENS_PARENT_DOMAIN?.trim() || 'verdictswarm.eth';
  const appBaseUrl = resolveAppBaseUrl();
  const operatorEvm = getHederaOperatorEvmAccount();
  const evaluatorEvm = getHederaEvaluatorEvmAccount();

  console.log('\n=== Part 2: ERC-8004 Agent NFTs + HCS-14 UAIDs + Baseline Reputation ===');
  console.log(`IdentityRegistry:   ${getErc8004IdentityRegistryAddress()}`);
  console.log(`ReputationRegistry: ${getErc8004ReputationRegistryAddress()}`);
  console.log(`Operator EVM (NFT Owner):       ${operatorEvm.address}`);
  console.log(`Evaluator EVM (Reputation Key): ${evaluatorEvm.address}`);

  const configuredIds = getConfiguredErc8004AgentIds();

  for (const role of ALL_ROLES) {
    const existingId = configuredIds[role];
    if (existingId) {
      const meta = await readErc8004AgentMetadata(existingId);
      if (meta.exists) {
        const uaid = meta.uaid ?? (await deriveAgentHcs14Uaid(role, existingId, parentDomain));
        upsertEnvValue(envPath, UAID_ENV_KEYS[role], uaid);
        console.log(
          `✅ [${role}] Already minted: agentId=${existingId} owner=${meta.owner} ens=${meta.ens ?? '(none)'}`
        );
        console.log(`   HCS-14 UAID: ${uaid}`);
        continue;
      }
    }

    console.log(`Minting ERC-8004 NFT for [${role}] (${role}.${parentDomain})...`);
    const minted = await mintErc8004AgentIdentity({
      role,
      parentDomain,
      hcsTopicId,
      appBaseUrl,
    });
    upsertEnvValue(envPath, AGENT_ID_ENV_KEYS[role], minted.agentId);
    upsertEnvValue(envPath, UAID_ENV_KEYS[role], minted.uaid);

    console.log(`✅ [${role}] Minted ERC-8004 agentId=${minted.agentId}`);
    console.log(`   Register Tx:  ${buildHashScanTxUrl(minted.registerTxHash)}`);
    console.log(`   Metadata Tx:  ${buildHashScanTxUrl(minted.metadataTxHash)}`);
    console.log(`   HCS-14 UAID:  ${minted.uaid}`);
  }

  console.log('\nSeeding baseline ERC-8004 ReputationRegistry feedback (100 pts) from Evaluator...');
  const freshIds = getConfiguredErc8004AgentIds();
  for (const role of STRATEGIST_ROLES) {
    const agentId = freshIds[role];
    if (!agentId) continue;
    const seeded = await seedBaselineStrategistFeedback({
      role,
      agentId,
      hcsTopicId,
      appBaseUrl,
    });
    if (seeded.seeded) {
      console.log(`✅ [${role}] Baseline feedback (100) submitted: ${seeded.hashscanTxUrl}`);
    } else {
      console.log(`✅ [${role}] Baseline feedback already present on-chain (skipped)`);
    }
  }

  const liveRep = await readLiveStrategistReputation(parentDomain);
  console.log('\n📊 Live On-Chain ERC-8004 Strategist Reputation Summary:');
  console.log(`   Source:  ${liveRep.source}`);
  console.log(`   Scores:  ${JSON.stringify(liveRep.scores)}`);
  console.log(`   Weights: ${JSON.stringify(liveRep.weights)}`);
  console.log(`   Counts:  ${JSON.stringify(liveRep.feedbackCounts)}`);
}

async function main() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  const hcsTopicId = await ensureHcsAuditTopic(envPath);
  await ensureErc8004AndHcs14(envPath, hcsTopicId);
  closeHederaClients();
}

main().catch((err) => {
  console.error('❌ setup-hedera.ts failed:', err);
  closeHederaClients();
  process.exit(1);
});
