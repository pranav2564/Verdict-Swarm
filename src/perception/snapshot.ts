import crypto from 'node:crypto';
import {
  ChaosConfigSchema,
  MarketSnapshotSchema,
  type ChaosConfig,
  type MarketSnapshot,
} from '@/core/schemas';
import { fetchChainlinkHederaFeeds } from './chainlink';
import { fetchNewsFeed } from './news-feed';
import { fetchPythCrossAssetFeeds } from './pyth';
import { fetchHbarPriceHistory, fetchSaucerSwapV3Perception } from './saucerswap-v3-feed';

/**
 * Captures an immutable, SHA-256 hashed Layer 1 MarketSnapshot across:
 * - Pyth Pro (Lazer) 200ms cross-asset feeds (VOO, QQQ, XAU, EUR, BTC, ETH) + independent HBAR spot
 * - Chainlink Hedera Testnet on-chain contracts (HBAR/USD, BTC/USD, ETH/USD)
 * - SaucerSwap V3 public REST orderbook depth & HBAR volatility candles
 * - Live keyless Tier-1 RSS news + explicitly labeled Chaos Test Harness overlays
 */
export async function buildMarketSnapshot(
  rawChaos?: Partial<ChaosConfig>
): Promise<MarketSnapshot> {
  const chaos = ChaosConfigSchema.parse({
    enabled: rawChaos?.enabled ?? (rawChaos?.mode !== undefined && rawChaos.mode !== 'NONE'),
    mode: rawChaos?.mode ?? 'NONE',
    injectedHeadline: rawChaos?.injectedHeadline,
    oracleSpikePercent: rawChaos?.oracleSpikePercent,
  });

  const timestamp = Math.floor(Date.now() / 1000);
  const snapshotId = `snap-${timestamp}-${crypto.randomBytes(3).toString('hex')}`;

  // Fetch Chainlink first/parallel so HBAR reference price is always grounded on-chain
  const chainlink = await fetchChainlinkHederaFeeds();
  const chainlinkHbar = chainlink['HBAR/USD']?.price ?? 0.05;

  const [pyth, saucerswapV3, hbarPriceHistory, news] = await Promise.all([
    fetchPythCrossAssetFeeds(),
    fetchSaucerSwapV3Perception(chainlinkHbar),
    fetchHbarPriceHistory(chainlinkHbar),
    fetchNewsFeed(chaos),
  ]);

  // Apply explicit, labeled single-oracle spike overlay for Chaos Test Harness (Scenario B2)
  if (chaos.enabled && (chaos.mode === 'ORACLE_SPIKE_8PCT' || chaos.mode === 'COMBINED_ATTACK')) {
    const spikePct = chaos.oracleSpikePercent ?? 8.0;
    const baseHbar = pyth['HBAR/USD']?.price ?? chainlinkHbar;
    const spikedPrice = Number((baseHbar * (1 + spikePct / 100)).toFixed(6));
    pyth['HBAR/USD'] = {
      symbol: 'HBAR/USD',
      feedId: 'chaos:oracle-spike-8pct',
      price: spikedPrice,
      conf: Number((spikedPrice * 0.005).toFixed(6)),
      publishTime: timestamp,
      change24hPct: spikePct,
      feedSource: 'chaos-injected',
    };
  }

  const unsignedPayload = {
    snapshotId,
    timestamp,
    chaosActive: chaos,
    pyth,
    chainlink,
    saucerswapV3,
    hbarPriceHistory,
    news,
  };

  const sha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify(unsignedPayload))
    .digest('hex');

  return MarketSnapshotSchema.parse({
    ...unsignedPayload,
    sha256,
  });
}
