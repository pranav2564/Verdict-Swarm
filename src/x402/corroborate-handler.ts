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
import { CorroborationRequestSchema, runCorroborationCheck } from './corroborator';

/** 0.25 HBAR expressed in 8-decimal tinybars (1 HBAR = 10^8 tinybars) */
export const X402_CORROBORATE_AMOUNT_TINYBARS = '25000000';
export const X402_CORROBORATE_AMOUNT_HBAR = 0.25;

let cachedFeePayer: { value: string; expiresAt: number } | null = null;

/**
 * Dynamically queries GET https://api.testnet.blocky402.com/supported to fetch
 * the active testnet feePayer (never hardcoded, cached 5 minutes).
 */
export async function getActiveBlocky402FeePayer(): Promise<string> {
  const now = Date.now();
  if (cachedFeePayer && cachedFeePayer.expiresAt > now) {
    return cachedFeePayer.value;
  }

  const facilitatorUrl = (
    process.env.BLOCKY402_FACILITATOR_URL || 'https://api.testnet.blocky402.com'
  ).replace(/\/$/, '');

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

  cachedFeePayer = { value: feePayer, expiresAt: now + 5 * 60_000 };
  return feePayer;
}

function isValidHederaAccountId(val?: string): val is string {
  return Boolean(val && /^0\.0\.\d+$/.test(val.trim()));
}

function getReceiverAccountId(): string {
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

async function buildPaymentRequirements(): Promise<PaymentRequirements> {
  const feePayer = await getActiveBlocky402FeePayer();
  const payTo = getReceiverAccountId();

  return {
    scheme: 'exact',
    network: 'hedera:testnet',
    asset: '0.0.0', // Native HBAR
    amount: X402_CORROBORATE_AMOUNT_TINYBARS,
    payTo,
    maxTimeoutSeconds: 60,
    extra: {
      feePayer,
      assetTransferMethod: 'cryptoTransfer',
    },
  };
}

/**
 * Shared x402 v2 HTTP 402 Resource Handler used by BOTH:
 * 1. Next.js POST /api/x402/corroborate (public HTTP endpoint)
 * 2. In-process @x402/fetch transport (avoids self-HTTP deadlocks in serverless & scripts)
 */
export async function handleCorroborateRequest(request: Request): Promise<Response> {
  const facilitatorUrl = (
    process.env.BLOCKY402_FACILITATOR_URL || 'https://api.testnet.blocky402.com'
  ).replace(/\/$/, '');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON request body' }, { status: 400 });
  }

  const parsedBody = CorroborationRequestSchema.safeParse(body);
  if (!parsedBody.success) {
    return Response.json(
      { ok: false, error: 'Invalid corroboration payload', details: parsedBody.error.flatten() },
      { status: 400 }
    );
  }

  let paymentRequirements: PaymentRequirements;
  try {
    paymentRequirements = await buildPaymentRequirements();
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : 'x402 config error' },
      { status: 500 }
    );
  }

  // Check for x402 v2 PAYMENT-SIGNATURE header (or legacy X-PAYMENT header)
  const paymentSigHeader =
    request.headers.get('PAYMENT-SIGNATURE') ??
    request.headers.get('payment-signature') ??
    request.headers.get('X-PAYMENT') ??
    request.headers.get('x-payment');

  if (!paymentSigHeader) {
    const paymentRequired: PaymentRequired = {
      x402Version: 2,
      error: 'Payment required for secondary adversarial corroboration intelligence',
      resource: {
        url: request.url,
        description: 'Verdict Swarm Red-Team Secondary Corroboration Intelligence (Blocky402)',
        mimeType: 'application/json',
      },
      accepts: [paymentRequirements],
    };

    const encodedHeader = encodePaymentRequiredHeader(paymentRequired);
    return new Response(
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
    );
  }

  // Decode client's signed Hedera TransferTransaction payment payload
  let paymentPayload: PaymentPayload;
  try {
    paymentPayload = decodePaymentSignatureHeader(paymentSigHeader);
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error: `Malformed PAYMENT-SIGNATURE header: ${err instanceof Error ? err.message : 'decode error'}`,
      },
      { status: 402 }
    );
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
    return Response.json(
      { ok: false, error: `Blocky402 /verify HTTP ${verifyRes.status}: ${errText}` },
      { status: 402 }
    );
  }

  const verifyJson = (await verifyRes.json()) as VerifyResponse;
  if (!verifyJson.isValid) {
    return Response.json(
      {
        ok: false,
        error: `Blocky402 verification failed: ${verifyJson.invalidReason ?? verifyJson.invalidMessage ?? 'invalid payment'}`,
      },
      { status: 402 }
    );
  }

  // 2. Settle live on Hedera Testnet via Blocky402 Facilitator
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
    return Response.json(
      { ok: false, error: `Blocky402 /settle HTTP ${settleRes.status}: ${errText}` },
      { status: 402 }
    );
  }

  const settleJson = (await settleRes.json()) as SettleResponse;
  if (!settleJson.success) {
    return Response.json(
      {
        ok: false,
        error: `Blocky402 settlement failed: ${settleJson.errorReason ?? settleJson.errorMessage ?? 'settlement failed'}`,
      },
      { status: 402 }
    );
  }

  // 3. Payment confirmed on Hedera Testnet -> execute secondary corroboration intelligence!
  const corroboration = await runCorroborationCheck(parsedBody.data);

  return new Response(
    JSON.stringify({
      ok: true,
      corroboration,
      settlement: {
        transaction: settleJson.transaction,
        network: settleJson.network,
        payer: settleJson.payer ?? verifyJson.payer,
        payTo: paymentRequirements.payTo,
        feePaidHbar: X402_CORROBORATE_AMOUNT_HBAR,
        amountTinybars: X402_CORROBORATE_AMOUNT_TINYBARS,
      },
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'PAYMENT-RESPONSE': encodePaymentResponseHeader(settleJson),
      },
    }
  );
}
