import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { x402Client } from '@x402/core/client';
import { decodePaymentResponseHeader } from '@x402/core/http';
import { wrapFetchWithPayment } from '@x402/fetch';
import {
  createClientHederaSigner,
  ExactHederaScheme,
  PrivateKey,
} from '@x402/hedera';
import { buildHashScanTxUrl } from '../src/hedera/client';

const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath, override: true });
}

async function main() {
  const baseUrl = (
    process.env.UNDERWRITE_BASE_URL?.trim() ||
    'https://verdict-swarm.vercel.app'
  ).replace(/\/+$/, '');

  const accountId = process.env.HEDERA_ACCOUNT_ID?.trim();
  const rawKey = process.env.HEDERA_PRIVATE_KEY?.trim();
  if (!accountId || !rawKey || rawKey === '0x') {
    throw new Error('Missing HEDERA_ACCOUNT_ID or HEDERA_PRIVATE_KEY in .env.local');
  }

  console.log(`\n=== Live Paid x402 Underwriting Proof (${baseUrl}/api/x402/underwrite) ===\n`);

  // 1. Fetch live reference HBAR price from production /api/perception
  const percRes = await fetch(`${baseUrl}/api/perception`, { cache: 'no-store' });
  if (!percRes.ok) {
    throw new Error(`GET ${baseUrl}/api/perception failed: HTTP ${percRes.status}`);
  }
  const percJson = (await percRes.json()) as {
    ok: boolean;
    snapshot?: {
      pyth?: Record<string, { price?: number }>;
      chainlink?: Record<string, { price?: number }>;
    };
  };
  const liveSpot =
    percJson.snapshot?.chainlink?.['HBAR/USD']?.price ??
    percJson.snapshot?.pyth?.['HBAR/USD']?.price;
  if (!liveSpot || !Number.isFinite(liveSpot) || liveSpot <= 0) {
    throw new Error('Could not resolve live HBAR/USD spot from /api/perception');
  }

  const entryPrice = Number(liveSpot.toFixed(6));
  const targetPrice = Number((liveSpot * 1.12).toFixed(6)); // +12% -> 2.4:1 R:R
  const stopLossPrice = Number((liveSpot * 0.95).toFixed(6)); // -5%

  const candidateTrade = {
    requesterAgentId: 'external-verifier-agent-v1',
    direction: 'LONG' as const,
    notionalUsd: 150,
    entryPrice,
    targetPrice,
    stopLossPrice,
  };

  console.log('Candidate trade payload:', JSON.stringify(candidateTrade));

  // 2. Configure x402 v2 client with explicit native HBAR ('0.0.0') spend controls (8-decimal tinybars)
  const signer = createClientHederaSigner(accountId, PrivateKey.fromStringECDSA(rawKey), {
    network: 'hedera:testnet',
  });
  const client = new x402Client()
    .register('hedera:*', new ExactHederaScheme(signer))
    .setSpendControls({
      allowedAssets: [
        {
          network: 'hedera:testnet',
          asset: '0.0.0',
          maxAmountPerPayment: '100000000', // Hard cap: 1.0 HBAR
        },
      ],
    });

  const fetchWithPayment = wrapFetchWithPayment(fetch, client);

  // 3. Execute live HTTP 402 -> ExactHederaScheme -> Blocky402 settlement -> HTTP 200 underwriting report
  const res = await fetchWithPayment(`${baseUrl}/api/x402/underwrite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(candidateTrade),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Paid POST /api/x402/underwrite failed (HTTP ${res.status}): ${errText}`);
  }

  const paymentResponseHeader = res.headers.get('PAYMENT-RESPONSE');
  const decodedHeader = paymentResponseHeader
    ? decodePaymentResponseHeader(paymentResponseHeader)
    : null;

  const body = (await res.json()) as {
    ok: boolean;
    underwriting: {
      underwritingId: string;
      verdict: string;
      approvedForAutonomous: boolean;
      rewardToRiskRatio: number;
      oracleMaxDivergencePct: number;
      entryDeviationFromSpotPct: number;
      recommendedMaxNotionalUsd: number;
      ensGovernance: {
        parentDomain: string;
        maxNotionalUsd: number;
        minRewardToRisk: number;
        hcsTopicId: string;
      };
    };
    settlement: {
      transaction: string;
      network: string;
      payer?: string;
      payTo: string;
      feePaidHbar: number;
      hashscanTxUrl: string;
    };
  };

  const txId = body.settlement?.transaction || decodedHeader?.transaction || '';
  if (!txId) {
    throw new Error('Underwriting succeeded without confirmed Hedera settlement transaction ID');
  }

  console.log('\n✅ LIVE PAID x402 UNDERWRITING VERIFIED:');
  console.log(`   Verdict:          ${body.underwriting.verdict} (approved=${body.underwriting.approvedForAutonomous})`);
  console.log(`   R:R / Oracle Δ:   ${body.underwriting.rewardToRiskRatio}:1 / ${body.underwriting.oracleMaxDivergencePct}%`);
  console.log(`   ENSv2 Policy:     ${body.underwriting.ensGovernance.parentDomain} (Cap $${body.underwriting.ensGovernance.maxNotionalUsd}, R:R >= ${body.underwriting.ensGovernance.minRewardToRisk}:1)`);
  console.log(`   Blocky402 Fee:    ${body.settlement.feePaidHbar} HBAR (${body.settlement.payer ?? accountId} -> ${body.settlement.payTo})`);
  console.log(`   Hedera Tx ID:     ${txId}`);
  console.log(`   HashScan Proof:   ${body.settlement.hashscanTxUrl || buildHashScanTxUrl(txId)}\n`);
}

main().catch((err) => {
  console.error('❌ Live x402 underwrite test failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
