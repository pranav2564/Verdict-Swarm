import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { TopicCreateTransaction, TopicMessageSubmitTransaction } from '@hiero-ledger/sdk';
import {
  buildHashScanTopicUrl,
  buildHashScanTxUrl,
  closeHederaClients,
  getOperatorClient,
  getOperatorConfig,
} from '../src/hedera/client';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

function upsertEnvValue(envFilePath: string, key: string, value: string): void {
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

async function main() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  const existingTopicId = process.env.HEDERA_HCS_TOPIC_ID?.trim();

  const operatorCfg = getOperatorConfig();
  const client = getOperatorClient();

  console.log('=== Verdict Swarm — Hedera Testnet Provisioning (Part 1: HCS Audit Topic) ===');
  console.log(`Operator Account: ${operatorCfg.accountId}`);

  if (existingTopicId && /^0\.0\.\d+$/.test(existingTopicId)) {
    console.log(`Existing HEDERA_HCS_TOPIC_ID already provisioned: ${existingTopicId}`);
    console.log(`HashScan Topic: ${buildHashScanTopicUrl(existingTopicId)}`);
    closeHederaClients();
    return;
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

  console.log('\n✅ Provisioned Live Hedera HCS Audit Topic:');
  console.log(`  Topic ID:       ${topicId}`);
  console.log(`  Create Tx:      ${createResponse.transactionId.toString()}`);
  console.log(`  Create HashScan:${buildHashScanTxUrl(createResponse.transactionId.toString())}`);
  console.log(`  Genesis Seq #:  ${submitReceipt.topicSequenceNumber?.toString() ?? '1'}`);
  console.log(`  Topic HashScan: ${buildHashScanTopicUrl(topicId)}`);
  console.log(`  Saved to:       .env.local (HEDERA_HCS_TOPIC_ID=${topicId})`);

  closeHederaClients();
}

main().catch((err) => {
  console.error('❌ setup-hedera.ts failed:', err);
  closeHederaClients();
  process.exit(1);
});
