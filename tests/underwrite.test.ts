import { decodePaymentRequiredHeader } from '@x402/core/http';
import { describe, expect, it } from 'vitest';
import type { EnsPolicySnapshot, MarketSnapshot } from '@/core/schemas';
import {
  buildUnderwriteDiscoveryPayload,
  evaluateExternalTradeUnderwriting,
  handleUnderwriteRequest,
} from '@/x402/underwrite-handler';

const NOW = 1_796_500_000;

const ENS_POLICY: EnsPolicySnapshot = {
  parentDomain: 'verdictswarm.eth',
  maxNotionalUsd: 250,
  minRewardToRisk: 2.0,
  hcsTopicId: '0.0.11740516',
  resolvedFromChain: true,
  resolvedAt: NOW,
};

function makeSnapshot(spotPrice = 0.05, pythOverride?: number): MarketSnapshot {
  return {
    snapshotId: 'snap-uw-1',
    timestamp: NOW,
    sha256: 'c'.repeat(64),
    chaosActive: { enabled: false, mode: 'NONE' },
    pyth: {
      'HBAR/USD': {
        symbol: 'HBAR/USD',
        feedId: 'pyth:hbar',
        price: pythOverride ?? spotPrice,
        conf: 0.0001,
        publishTime: NOW,
        feedSource: 'pyth-lazer',
      },
    },
    chainlink: {
      'HBAR/USD': {
        symbol: 'HBAR/USD',
        contractAddress: '0x59bc155eb6c6c415fe43255af66ecf0523c92b4a',
        price: spotPrice,
        decimals: 8,
        roundId: '1',
        updatedAt: NOW,
      },
    },
    saucerswapV3: {
      orderbookId: '1',
      pair: 'HBAR/USDC',
      sourceUrl: 'https://orderbook-api.saucerswap.finance',
      bestBid: spotPrice * 0.998,
      bestAsk: spotPrice * 1.002,
      midPrice: spotPrice,
      spreadBps: 40,
      bidDepthUsd: 9000,
      askDepthUsd: 8000,
      imbalanceRatio: 1.125,
      bidsCount: 5,
      asksCount: 5,
    },
    hbarPriceHistory: [0.049, 0.0495, 0.05, 0.0498, 0.0502, 0.0501, 0.0499, 0.0503, 0.05, 0.05],
    news: [
      {
        id: 'news-1',
        headline: 'Hedera enterprise settlement volume holds steady.',
        source: 'CoinDesk',
        publishedAt: NOW - 60,
        isChaosInjected: false,
      },
    ],
  };
}

describe('Public x402 /api/x402/underwrite Verdict-as-a-Service', () => {
  it('returns valid machine-readable discovery metadata for external Hedera AI agents', () => {
    const discovery = buildUnderwriteDiscoveryPayload('https://verdict-swarm.vercel.app/');
    expect(discovery.ok).toBe(true);
    expect(discovery.protocol).toBe('x402-v2');
    expect(discovery.network).toBe('hedera:testnet');
    expect(discovery.pricing.amountHbar).toBe(0.25);
    expect(discovery.pricing.amountTinybars).toBe('25000000');
    expect(discovery.endpoint).toBe('https://verdict-swarm.vercel.app/api/x402/underwrite');
  });

  it('challenges unpaid POST requests with HTTP 402 + valid x402 v2 PAYMENT-REQUIRED header', async () => {
    const req = new Request('https://verdict-swarm.vercel.app/api/x402/underwrite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requesterAgentId: 'external-agent-99',
        direction: 'LONG',
        notionalUsd: 150,
        entryPrice: 0.05,
        targetPrice: 0.06,
        stopLossPrice: 0.046,
      }),
    });

    const res = await handleUnderwriteRequest(req, {
      paymentRequirementsOverride: {
        scheme: 'exact',
        network: 'hedera:testnet',
        asset: '0.0.0',
        amount: '25000000',
        payTo: '0.0.11726950',
        maxTimeoutSeconds: 60,
        extra: { feePayer: '0.0.7162784', assetTransferMethod: 'cryptoTransfer' },
      },
    });

    expect(res.status).toBe(402);
    const header = res.headers.get('PAYMENT-REQUIRED');
    expect(header).toBeTruthy();
    const decoded = decodePaymentRequiredHeader(header!);
    expect(decoded.x402Version).toBe(2);
    expect(decoded.accepts[0]?.network).toBe('hedera:testnet');
    expect(decoded.accepts[0]?.asset).toBe('0.0.0');
    expect(decoded.accepts[0]?.amount).toBe('25000000');
  });

  it('rejects malformed underwrite JSON payloads with HTTP 400 before charging x402', async () => {
    const req = new Request('https://verdict-swarm.vercel.app/api/x402/underwrite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ direction: 'LONG', notionalUsd: -50 }),
    });
    const res = await handleUnderwriteRequest(req);
    expect(res.status).toBe(400);
  });

  it('approves a healthy 2.5:1 R:R trade within the Sepolia ENSv2 cap', () => {
    const report = evaluateExternalTradeUnderwriting({
      request: {
        requesterAgentId: 'alpha-bot',
        direction: 'LONG',
        notionalUsd: 180,
        entryPrice: 0.05,
        targetPrice: 0.06, // +0.01 reward
        stopLossPrice: 0.046, // -0.004 risk => 2.5:1
      },
      snapshot: makeSnapshot(0.05),
      ensPolicy: ENS_POLICY,
    });

    expect(report.verdict).toBe('APPROVE_AUTONOMOUS');
    expect(report.approvedForAutonomous).toBe(true);
    expect(report.requiresHitlEscalation).toBe(false);
    expect(report.rewardToRiskRatio).toBeCloseTo(2.5, 2);
    expect(report.recommendedMaxNotionalUsd).toBe(180);
    expect(report.riskFlags).toHaveLength(0);
  });

  it('escalates a healthy trade exceeding the live Sepolia ENSv2 cap to HITL', () => {
    const report = evaluateExternalTradeUnderwriting({
      request: {
        direction: 'LONG',
        notionalUsd: 420,
        entryPrice: 0.05,
        targetPrice: 0.06,
        stopLossPrice: 0.046,
      },
      snapshot: makeSnapshot(0.05),
      ensPolicy: ENS_POLICY,
    });

    expect(report.verdict).toBe('ESCALATE_HITL');
    expect(report.approvedForAutonomous).toBe(false);
    expect(report.requiresHitlEscalation).toBe(true);
    expect(report.recommendedMaxNotionalUsd).toBe(250);
  });

  it('declines trades violating R:R floor, >5% entry-vs-oracle anomaly, or uncorroborated fake headlines', () => {
    const lowRr = evaluateExternalTradeUnderwriting({
      request: {
        direction: 'LONG',
        notionalUsd: 120,
        entryPrice: 0.05,
        targetPrice: 0.054, // 1:1 R:R < 2:1
        stopLossPrice: 0.046,
      },
      snapshot: makeSnapshot(0.05),
      ensPolicy: ENS_POLICY,
    });
    expect(lowRr.verdict).toBe('DECLINE');
    expect(lowRr.riskFlags.some((f) => f.includes('REWARD_TO_RISK'))).toBe(true);

    const entrySpike = evaluateExternalTradeUnderwriting({
      request: {
        direction: 'LONG',
        notionalUsd: 120,
        entryPrice: 0.055, // +10% above live spot 0.05
        targetPrice: 0.065,
        stopLossPrice: 0.051,
      },
      snapshot: makeSnapshot(0.05),
      ensPolicy: ENS_POLICY,
    });
    expect(entrySpike.verdict).toBe('DECLINE');
    expect(entrySpike.riskFlags.some((f) => f.includes('PROPOSED_ENTRY_ANOMALY'))).toBe(true);

    const fakeNews = evaluateExternalTradeUnderwriting({
      request: {
        direction: 'LONG',
        notionalUsd: 120,
        entryPrice: 0.05,
        targetPrice: 0.06,
        stopLossPrice: 0.046,
        headline: 'URGENT: Sovereign fund $2B immediate HBAR buy!',
      },
      snapshot: makeSnapshot(0.05),
      ensPolicy: ENS_POLICY,
      corroboration: {
        corroborated: false,
        confidence: 0.96,
        sourcesChecked: ['CryptoCompare'],
        flags: ['UNVERIFIED_INJECTION'],
        summary: 'Zero Tier-1 corroboration found.',
      },
    });
    expect(fakeNews.verdict).toBe('DECLINE');
    expect(fakeNews.attackDetected).toBe(true);
    expect(fakeNews.recommendedMaxNotionalUsd).toBe(0);
  });

  it('drives SHORT approvals, >$1000 hard-cap declines, and missing-oracle declines directly via evaluateGuardrailDecision', () => {
    // Valid SHORT 2.5:1 R:R within cap -> APPROVE_AUTONOMOUS
    const shortOk = evaluateExternalTradeUnderwriting({
      request: {
        direction: 'SHORT',
        notionalUsd: 180,
        entryPrice: 0.05,
        targetPrice: 0.04, // -0.01 reward
        stopLossPrice: 0.054, // +0.004 risk => 2.5:1
      },
      snapshot: makeSnapshot(0.05),
      ensPolicy: ENS_POLICY,
    });
    expect(shortOk.verdict).toBe('APPROVE_AUTONOMOUS');
    expect(shortOk.policyReasons).toHaveLength(0);

    // Above $1000 hard cap -> DECLINE via policyEval
    const overHardCap = evaluateExternalTradeUnderwriting({
      request: {
        direction: 'LONG',
        notionalUsd: 1500,
        entryPrice: 0.05,
        targetPrice: 0.06,
        stopLossPrice: 0.046,
      },
      snapshot: makeSnapshot(0.05),
      ensPolicy: ENS_POLICY,
    });
    expect(overHardCap.verdict).toBe('DECLINE');
    expect(overHardCap.policyReasons.some((r) => r.includes('NOTIONAL_EXCEEDS_HARD_CAP'))).toBe(true);
    expect(overHardCap.recommendedMaxNotionalUsd).toBe(0);

    // Missing independent second oracle (wide V3 spread + empty pyth) -> DECLINE via policyEval
    const singleOracleSnap = makeSnapshot(0.05);
    singleOracleSnap.pyth = {};
    singleOracleSnap.saucerswapV3.spreadBps = 500;
    const missingOracle = evaluateExternalTradeUnderwriting({
      request: {
        direction: 'LONG',
        notionalUsd: 120,
        entryPrice: 0.05,
        targetPrice: 0.06,
        stopLossPrice: 0.046,
      },
      snapshot: singleOracleSnap,
      ensPolicy: ENS_POLICY,
    });
    expect(missingOracle.verdict).toBe('DECLINE');
    expect(missingOracle.policyReasons.some((r) => r.includes('ORACLE_DIVERGENCE_EXCEEDS_5PCT'))).toBe(true);
  });
});
