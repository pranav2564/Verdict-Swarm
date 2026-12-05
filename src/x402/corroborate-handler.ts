import {
  getActiveBlocky402FeePayer,
  verifyAndSettleBlocky402Payment,
  X402_DEFAULT_AMOUNT_HBAR,
  X402_DEFAULT_AMOUNT_TINYBARS,
} from './blocky402-gate';
import { CorroborationRequestSchema, runCorroborationCheck } from './corroborator';

/** 0.25 HBAR expressed in 8-decimal tinybars (1 HBAR = 10^8 tinybars) */
export const X402_CORROBORATE_AMOUNT_TINYBARS = X402_DEFAULT_AMOUNT_TINYBARS;
export const X402_CORROBORATE_AMOUNT_HBAR = X402_DEFAULT_AMOUNT_HBAR;

export { getActiveBlocky402FeePayer };

/**
 * Shared x402 v2 HTTP 402 Resource Handler used by BOTH:
 * 1. Next.js POST /api/x402/corroborate (public HTTP endpoint)
 * 2. In-process @x402/fetch transport (avoids self-HTTP deadlocks in serverless & scripts)
 */
export async function handleCorroborateRequest(request: Request): Promise<Response> {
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

  const gate = await verifyAndSettleBlocky402Payment({
    request,
    resourceDescription: 'Verdict Swarm Red-Team Secondary Corroboration Intelligence (Blocky402)',
    challengeErrorMessage: 'Payment required for secondary adversarial corroboration intelligence',
    amountTinybars: X402_CORROBORATE_AMOUNT_TINYBARS,
    amountHbar: X402_CORROBORATE_AMOUNT_HBAR,
  });

  if (!gate.settled) {
    return gate.response;
  }

  // Payment confirmed on Hedera -> execute secondary corroboration intelligence!
  const corroboration = await runCorroborationCheck(parsedBody.data);

  return new Response(
    JSON.stringify({
      ok: true,
      corroboration,
      settlement: gate.settlement,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'PAYMENT-RESPONSE': gate.paymentResponseHeader,
      },
    }
  );
}
