import {
  decodePaymentRequiredHeader,
  decodePaymentResponseHeader,
  encodePaymentSignatureHeader,
} from '@x402/core/http';
import type { PaymentPayload, PaymentRequirements } from '@x402/core/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getActiveBlocky402FeePayer,
  verifyAndSettleBlocky402Payment,
} from '@/x402/blocky402-gate';

const SAMPLE_REQUIREMENTS: PaymentRequirements = {
  scheme: 'exact',
  network: 'hedera:testnet',
  asset: '0.0.0',
  amount: '25000000',
  payTo: '0.0.11726942',
  maxTimeoutSeconds: 60,
  extra: {
    feePayer: '0.0.7162784',
    assetTransferMethod: 'cryptoTransfer',
  },
};

function makeEncodedPaymentHeader(): string {
  const payload: PaymentPayload = {
    x402Version: 2,
    resource: {
      url: 'https://verdict-swarm.vercel.app/api/x402/underwrite',
      description: 'Test',
      mimeType: 'application/json',
    },
    accepted: SAMPLE_REQUIREMENTS,
    payload: { transaction: 'mock-signed-hedera-tx-base64' },
  };
  return encodePaymentSignatureHeader(payload);
}

describe('Blocky402 x402 Gate (dynamic /supported, /verify, /settle)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('dynamically queries /supported for the active hedera:testnet feePayer and caches by facilitator URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          kinds: [
            { network: 'hedera:testnet', extra: { feePayer: '0.0.7162784' } },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const url = 'https://mock-facilitator-cache.blocky402.test';
    const first = await getActiveBlocky402FeePayer(url);
    const second = await getActiveBlocky402FeePayer(url);

    expect(first).toBe('0.0.7162784');
    expect(second).toBe('0.0.7162784');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `${url}/supported`,
      expect.objectContaining({ signal: expect.anything() })
    );
  });

  it('throws cleanly when /supported fails or omits hedera:testnet feePayer', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ kinds: [] }), { status: 200 })
    ) as unknown as typeof fetch;

    await expect(
      getActiveBlocky402FeePayer('https://missing-feepayer.blocky402.test')
    ).rejects.toThrow(/did not return a hedera:testnet feePayer/);
  });

  it('returns HTTP 402 + PAYMENT-REQUIRED when no PAYMENT-SIGNATURE header is present', async () => {
    const req = new Request('https://verdict-swarm.vercel.app/api/x402/underwrite', {
      method: 'POST',
    });

    const outcome = await verifyAndSettleBlocky402Payment({
      request: req,
      resourceDescription: 'Test underwriting',
      challengeErrorMessage: 'Payment required',
      paymentRequirementsOverride: SAMPLE_REQUIREMENTS,
    });

    expect(outcome.settled).toBe(false);
    if (!outcome.settled) {
      expect(outcome.response.status).toBe(402);
      const header = outcome.response.headers.get('PAYMENT-REQUIRED');
      expect(header).toBeTruthy();
      const decoded = decodePaymentRequiredHeader(header!);
      expect(decoded.accepts[0]?.extra?.feePayer).toBe('0.0.7162784');
      expect(decoded.accepts[0]?.asset).toBe('0.0.0');
    }
  });

  it('rejects malformed PAYMENT-SIGNATURE headers with HTTP 402 before calling facilitator', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const req = new Request('https://verdict-swarm.vercel.app/api/x402/underwrite', {
      method: 'POST',
      headers: { 'PAYMENT-SIGNATURE': '!!!not-base64-json!!!' },
    });

    const outcome = await verifyAndSettleBlocky402Payment({
      request: req,
      resourceDescription: 'Test',
      challengeErrorMessage: 'Payment required',
      paymentRequirementsOverride: SAMPLE_REQUIREMENTS,
    });

    expect(outcome.settled).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    if (!outcome.settled) {
      expect(outcome.response.status).toBe(402);
    }
  });

  it('rejects when facilitator /verify returns isValid=false (never calls /settle)', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ isValid: false, invalidReason: 'insufficient_amount' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const req = new Request('https://verdict-swarm.vercel.app/api/x402/underwrite', {
      method: 'POST',
      headers: { 'PAYMENT-SIGNATURE': makeEncodedPaymentHeader() },
    });

    const outcome = await verifyAndSettleBlocky402Payment({
      request: req,
      resourceDescription: 'Test',
      challengeErrorMessage: 'Payment required',
      facilitatorUrl: 'https://mock-verify.blocky402.test',
      paymentRequirementsOverride: SAMPLE_REQUIREMENTS,
    });

    expect(outcome.settled).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    if (!outcome.settled) {
      expect(outcome.response.status).toBe(402);
      const body = (await outcome.response.json()) as { error: string };
      expect(body.error).toContain('insufficient_amount');
    }
  });

  it('rejects when facilitator /settle returns success=false', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ isValid: true, payer: '0.0.11726910' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, errorReason: 'tx_expired' }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const req = new Request('https://verdict-swarm.vercel.app/api/x402/underwrite', {
      method: 'POST',
      headers: { 'PAYMENT-SIGNATURE': makeEncodedPaymentHeader() },
    });

    const outcome = await verifyAndSettleBlocky402Payment({
      request: req,
      resourceDescription: 'Test',
      challengeErrorMessage: 'Payment required',
      facilitatorUrl: 'https://mock-settle-fail.blocky402.test',
      paymentRequirementsOverride: SAMPLE_REQUIREMENTS,
    });

    expect(outcome.settled).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    if (!outcome.settled) {
      expect(outcome.response.status).toBe(402);
      const body = (await outcome.response.json()) as { error: string };
      expect(body.error).toContain('tx_expired');
    }
  });

  it('verifies + settles live payment and returns encoded PAYMENT-RESPONSE header and HashScan proof URL', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ isValid: true, payer: '0.0.11726910' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            transaction: '0.0.7162784@1796500000.123456789',
            network: 'hedera:testnet',
            payer: '0.0.11726910',
          }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const req = new Request('https://verdict-swarm.vercel.app/api/x402/underwrite', {
      method: 'POST',
      headers: { 'PAYMENT-SIGNATURE': makeEncodedPaymentHeader() },
    });

    const outcome = await verifyAndSettleBlocky402Payment({
      request: req,
      resourceDescription: 'Test',
      challengeErrorMessage: 'Payment required',
      facilitatorUrl: 'https://mock-settle-ok.blocky402.test',
      paymentRequirementsOverride: SAMPLE_REQUIREMENTS,
    });

    expect(outcome.settled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    if (outcome.settled) {
      expect(outcome.settlement.transaction).toBe('0.0.7162784@1796500000.123456789');
      expect(outcome.settlement.feePaidHbar).toBe(0.25);
      expect(outcome.settlement.amountTinybars).toBe('25000000');
      expect(outcome.settlement.hashscanTxUrl).toContain('0.0.7162784-1796500000-123456789');
      const decodedResp = decodePaymentResponseHeader(outcome.paymentResponseHeader);
      expect(decodedResp.success).toBe(true);
      expect(decodedResp.transaction).toBe('0.0.7162784@1796500000.123456789');
    }
  });
});
