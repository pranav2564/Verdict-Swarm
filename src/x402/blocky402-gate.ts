import {
  decodePaymentSignatureHeader,
  encodePaymentRequiredHeader,
  encodePaymentResponseHeader,
} from '@x402/core/http';
import type {
  PaymentPayload,
  PaymentRequired,
  PaymentRequirements,
  SettleResponse,
  VerifyResponse,
} from '@x402/core/types';
import { buildHashScanTxUrl } from '@/hedera/client';

/** Default x402 query fee: 0.25 HBAR expressed in 8-decimal tinybars (1 HBAR = 10^8 tinybars) */
export const X402_DEFAULT_AMOUNT_TINYBARS = '25000000';
export const X402_DEFAULT_AMOUNT_HBAR = 0.25;

let cachedFeePayer: { url: string; value: string; expiresAt: number } | null = null;

export function getBlocky402FacilitatorUrl(): string {
  return (
    process.env.BLOCKY402_FACILITATOR_URL || 'https://api.testnet.blocky402.com'
  ).replace(/\/$/, '');
}

/**
 * Dynamically queries GET {facilitatorUrl}/supported to fetch
 * the active Hedera feePayer (never hardcoded, cached 5 minutes).
 */
export async function getActiveBlocky402FeePayer(
  explicitFacilitatorUrl?: string
): Promise<string> {
  const facilitatorUrl = (explicitFacilitatorUrl || getBlocky402FacilitatorUrl()).replace(/\/$/, '');
  const now = Date.now();
  if (cachedFeePayer && cachedFeePayer.url === facilitatorUrl && cachedFeePayer.expiresAt > now) {
    return cachedFeePayer.value;
  }

  const res = await fetch(`${facilitatorUrl}/supported`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`Blocky402 /supported failed: HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    kinds?: Array<{ network?: string; extra?: { feePayer?: string } }>;
  };
  const hedera = data.kinds?.find((k) => k.network === 'hedera:testnet');
  const feePayer = hedera?.extra?.feePayer;
  if (!feePayer) {
    throw new Error('Blocky402 /supported did not return a hedera:testnet feePayer');
  }

  cachedFeePayer = { url: facilitatorUrl, value: feePayer, expiresAt: now + 5 * 60_000 };
  return feePayer;
}

function isValidHederaAccountId(val?: string): val is string {
  return Boolean(val && /^0\.0\.\d+$/.test(val.trim()));
}

export function getX402ReceiverAccountId(): string {
  const explicit = process.env.X402_RECEIVER_ACCOUNT_ID;
  if (isValidHederaAccountId(explicit)) {
    return explicit.trim();
  }
  const fallback = process.env.HEDERA_HUMAN_ACCOUNT_ID;
  if (isValidHederaAccountId(fallback)) {
    return fallback.trim();
  }
  throw new Error(
    'Missing valid X402_RECEIVER_ACCOUNT_ID (or HEDERA_HUMAN_ACCOUNT_ID fallback) for x402 settlement'
  );
}

export async function buildHederaPaymentRequirements(options?: {
  amountTinybars?: string;
  facilitatorUrl?: string;
}): Promise<PaymentRequirements> {
  const feePayer = await getActiveBlocky402FeePayer(options?.facilitatorUrl);
  const payTo = getX402ReceiverAccountId();

  return {
    scheme: 'exact',
    network: 'hedera:testnet',
    asset: '0.0.0', // Native HBAR (8-decimal tinybars)
    amount: options?.amountTinybars ?? X402_DEFAULT_AMOUNT_TINYBARS,
    payTo,
    maxTimeoutSeconds: 60,
    extra: {
      feePayer,
      assetTransferMethod: 'cryptoTransfer',
    },
  };
}

export interface Blocky402SettlementSummary {
  transaction: string;
  network: string;
  payer?: string;
  payTo: string;
  feePaidHbar: number;
  amountTinybars: string;
  hashscanTxUrl: string;
}

export type Blocky402GateOutcome =
  | {
      settled: false;
      response: Response;
    }
  | {
      settled: true;
      settlement: Blocky402SettlementSummary;
      paymentResponseHeader: string;
    };

/**
 * Shared x402 v2 HTTP 402 Payment Gate backed by the live Blocky402 Hedera facilitator.
 * Used by both `/api/x402/corroborate` (internal EVOI-gated Red-Team corroboration) and
 * `/api/x402/underwrite` (public Verdict-as-a-Service underwriting for external AI agents).
 */
export async function verifyAndSettleBlocky402Payment(params: {
  request: Request;
  resourceDescription: string;
  challengeErrorMessage: string;
  amountTinybars?: string;
  amountHbar?: number;
  facilitatorUrl?: string;
  paymentRequirementsOverride?: PaymentRequirements;
}): Promise<Blocky402GateOutcome> {
  const facilitatorUrl = (params.facilitatorUrl || getBlocky402FacilitatorUrl()).replace(/\/$/, '');
  const amountTinybars = params.amountTinybars ?? X402_DEFAULT_AMOUNT_TINYBARS;
  const amountHbar = params.amountHbar ?? X402_DEFAULT_AMOUNT_HBAR;

  let paymentRequirements: PaymentRequirements;
  try {
    paymentRequirements =
      params.paymentRequirementsOverride ??
      (await buildHederaPaymentRequirements({ amountTinybars, facilitatorUrl }));
  } catch (err) {
    return {
      settled: false,
      response: Response.json(
        { ok: false, error: err instanceof Error ? err.message : 'x402 config error' },
        { status: 500 }
      ),
    };
  }

  const paymentSigHeader =
    params.request.headers.get('PAYMENT-SIGNATURE') ??
    params.request.headers.get('payment-signature') ??
    params.request.headers.get('X-PAYMENT') ??
    params.request.headers.get('x-payment');

  if (!paymentSigHeader) {
    const paymentRequired: PaymentRequired = {
      x402Version: 2,
      error: params.challengeErrorMessage,
      resource: {
        url: params.request.url,
        description: params.resourceDescription,
        mimeType: 'application/json',
      },
      accepts: [paymentRequirements],
    };

    const encodedHeader = encodePaymentRequiredHeader(paymentRequired);
    return {
      settled: false,
      response: new Response(
        JSON.stringify({
          error: 'Payment Required',
          x402Version: 2,
          accepts: [paymentRequirements],
        }),
        {
          status: 402,
          headers: {
            'Content-Type': 'application/json',
            'PAYMENT-REQUIRED': encodedHeader,
          },
        }
      ),
    };
  }

  let paymentPayload: PaymentPayload;
  try {
    paymentPayload = decodePaymentSignatureHeader(paymentSigHeader);
  } catch (err) {
    return {
      settled: false,
      response: Response.json(
        {
          ok: false,
          error: `Malformed PAYMENT-SIGNATURE header: ${err instanceof Error ? err.message : 'decode error'}`,
        },
        { status: 402 }
      ),
    };
  }

  // 1. Verify payment with Blocky402 Facilitator
  const verifyRes = await fetch(`${facilitatorUrl}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      x402Version: 2,
      paymentPayload,
      paymentRequirements,
    }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!verifyRes.ok) {
    const errText = await verifyRes.text().catch(() => '');
    return {
      settled: false,
      response: Response.json(
        { ok: false, error: `Blocky402 /verify HTTP ${verifyRes.status}: ${errText}` },
        { status: 402 }
      ),
    };
  }

  const verifyJson = (await verifyRes.json()) as VerifyResponse;
  if (!verifyJson.isValid) {
    return {
      settled: false,
      response: Response.json(
        {
          ok: false,
          error: `Blocky402 verification failed: ${verifyJson.invalidReason ?? verifyJson.invalidMessage ?? 'invalid payment'}`,
        },
        { status: 402 }
      ),
    };
  }

  // 2. Settle live on Hedera via Blocky402 Facilitator
  const settleRes = await fetch(`${facilitatorUrl}/settle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      x402Version: 2,
      paymentPayload,
      paymentRequirements,
    }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!settleRes.ok) {
    const errText = await settleRes.text().catch(() => '');
    return {
      settled: false,
      response: Response.json(
        { ok: false, error: `Blocky402 /settle HTTP ${settleRes.status}: ${errText}` },
        { status: 402 }
      ),
    };
  }

  const settleJson = (await settleRes.json()) as SettleResponse;
  if (!settleJson.success) {
    return {
      settled: false,
      response: Response.json(
        {
          ok: false,
          error: `Blocky402 settlement failed: ${settleJson.errorReason ?? settleJson.errorMessage ?? 'settlement failed'}`,
        },
        { status: 402 }
      ),
    };
  }

  return {
    settled: true,
    settlement: {
      transaction: settleJson.transaction,
      network: settleJson.network,
      payer: settleJson.payer ?? verifyJson.payer,
      payTo: paymentRequirements.payTo,
      feePaidHbar: amountHbar,
      amountTinybars,
      hashscanTxUrl: buildHashScanTxUrl(settleJson.transaction),
    },
    paymentResponseHeader: encodePaymentResponseHeader(settleJson),
  };
}
