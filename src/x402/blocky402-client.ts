import { x402Client } from '@x402/core/client';
import { decodePaymentResponseHeader } from '@x402/core/http';
import { wrapFetchWithPayment } from '@x402/fetch';
import {
  createClientHederaSigner,
  ExactHederaScheme,
  PrivateKey,
} from '@x402/hedera';
import {
  handleCorroborateRequest,
  X402_CORROBORATE_AMOUNT_HBAR,
} from './corroborate-handler';
import type { CorroborationReport, CorroborationRequest } from './corroborator';

export interface PaidCorroborationResult {
  corroboration: CorroborationReport;
  x402TxHash: string;
  feePaidHbar: number;
  payer?: string;
  payTo?: string;
  network: string;
  hashscanUrl: string;
}

/**
 * Formats a Hedera transaction ID (`0.0.1234@1765000000.123456789`) into a clickable HashScan URL.
 */
export function buildHashScanTxUrl(txId: string): string {
  const trimmed = txId.trim();
  if (trimmed.includes('@')) {
    const [account, rest] = trimmed.split('@');
    const normalized = `${account}-${rest.replace('.', '-')}`;
    return `https://hashscan.io/testnet/transaction/${encodeURIComponent(normalized)}`;
  }
  return `https://hashscan.io/testnet/transaction/${encodeURIComponent(trimmed)}`;
}

function createConfiguredX402Client(): x402Client {
  const accountId = process.env.HEDERA_ACCOUNT_ID?.trim();
  const rawKey = process.env.HEDERA_PRIVATE_KEY?.trim();

  if (!accountId || !rawKey || rawKey === '0x') {
    throw new Error('Missing HEDERA_ACCOUNT_ID or HEDERA_PRIVATE_KEY for Blocky402 x402 payment');
  }

  const privateKey = PrivateKey.fromStringECDSA(rawKey);
  const signer = createClientHederaSigner(accountId, privateKey, {
    network: 'hedera:testnet',
  });

  // MANDATORY AGENTS.md Guardrail #3:
  // Explicitly opt in native HBAR ('0.0.0') on x402Client via setSpendControls (8-decimal tinybars)
  return new x402Client()
    .register('hedera:*', new ExactHederaScheme(signer))
    .setSpendControls({
      allowedAssets: [
        {
          network: 'hedera:testnet',
          asset: '0.0.0',
          maxAmountPerPayment: '100000000', // Hard cap: 1.0 HBAR per x402 query
        },
      ],
    });
}

/**
 * Executes an authentic x402 v2 HTTP 402 -> ExactHederaScheme -> Blocky402 live Hedera Testnet
 * micropayment to purchase secondary corroboration intelligence.
 *
 * Uses in-process Request/Response dispatch into `handleCorroborateRequest` by default so
 * Next.js server routes & CLI scripts never deadlock on self-HTTP while still performing
 * the exact same HTTP 402 challenge, Hedera ECDSA signature, and live Blocky402 settlement.
 */
export async function requestPaidCorroboration(
  payload: CorroborationRequest,
  options?: { externalUrl?: string }
): Promise<PaidCorroborationResult> {
  const client = createConfiguredX402Client();
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  const targetUrl = options?.externalUrl ?? `${baseUrl}/api/x402/corroborate`;

  const baseFetch: typeof globalThis.fetch = options?.externalUrl
    ? globalThis.fetch
    : async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const req = input instanceof Request ? input : new Request(input, init);
        return handleCorroborateRequest(req);
      };

  const fetchWithPayment = wrapFetchWithPayment(baseFetch, client);

  const response = await fetchWithPayment(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`x402 corroboration failed (HTTP ${response.status}): ${errBody}`);
  }

  const json = (await response.json()) as {
    ok: boolean;
    corroboration: CorroborationReport;
    settlement?: {
      transaction?: string;
      network?: string;
      payer?: string;
      payTo?: string;
      feePaidHbar?: number;
    };
  };

  let txHash = json.settlement?.transaction ?? '';
  let network = json.settlement?.network ?? 'hedera:testnet';

  const paymentRespHeader = response.headers.get('PAYMENT-RESPONSE');
  if (paymentRespHeader && !txHash) {
    try {
      const decoded = decodePaymentResponseHeader(paymentRespHeader);
      txHash = decoded.transaction;
      network = decoded.network;
    } catch {
      // fallback to json.settlement
    }
  }

  if (!txHash) {
    throw new Error('x402 response succeeded without a confirmed Hedera settlement transaction hash');
  }

  return {
    corroboration: json.corroboration,
    x402TxHash: txHash,
    feePaidHbar: json.settlement?.feePaidHbar ?? X402_CORROBORATE_AMOUNT_HBAR,
    payer: json.settlement?.payer,
    payTo: json.settlement?.payTo,
    network,
    hashscanUrl: buildHashScanTxUrl(txHash),
  };
}
