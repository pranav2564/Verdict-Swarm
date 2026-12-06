import type { PythQuote } from '@/core/schemas';

export interface PythLazerFeedSpec {
  symbol: string;
  lazerId: number;
  hermesFeedId: string;
}

/**
 * Verified Pyth Pro (Lazer) numeric feed IDs + canonical 32-byte Pyth feed IDs
 * for our 6 granted cross-asset feeds (Equities, Gold, FX, Crypto).
 */
export const GRANTED_PYTH_FEEDS: readonly PythLazerFeedSpec[] = [
  {
    symbol: 'VOO/USD',
    lazerId: 1472,
    hermesFeedId: '0x236b30dd09a9c00dfeec156c7b1efd646c0f01825a1758e3e4a0679e3bdff179',
  },
  {
    symbol: 'QQQ/USD',
    lazerId: 1363,
    hermesFeedId: '0x9695e2b96ea7b3859da9ed25b7a46a920a776e2fdae19a7bcfdf2b219230452d',
  },
  {
    symbol: 'XAU/USD',
    lazerId: 346,
    hermesFeedId: '0x765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2',
  },
  {
    symbol: 'EUR/USD',
    lazerId: 327,
    hermesFeedId: '0xa995d00bb36a63cef7fd2c287dc105fc8f3d93779f062f09551b0af3e81ec30b',
  },
  {
    symbol: 'BTC/USD',
    lazerId: 1,
    hermesFeedId: '0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43',
  },
  {
    symbol: 'ETH/USD',
    lazerId: 2,
    hermesFeedId: '0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace',
  },
] as const;

async function fetchJsonWithTimeout<T>(url: string, init?: RequestInit, timeoutMs = 10_000): Promise<T> {
  const res = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

/**
 * Fetches an independent live HBAR/USD spot benchmark across four separate venues
 * prioritizing US/Vercel-friendly keyless tickers first:
 * Kraken -> Coinbase Exchange -> CoinGecko -> Binance.
 *
 * CRITICAL: Never copies Chainlink HBAR/USD as a self-fallback — returning `null` when
 * all independent spot venues fail ensures `computeOracleDivergencePct()` never masks
 * missing dual-oracle coverage with a bogus 0.00% self-comparison.
 */
async function fetchPublicHbarSpot(): Promise<PythQuote | null> {
  const nowSec = Math.floor(Date.now() / 1000);

  // 1. Kraken public ticker (US/global friendly, keyless, low latency on Vercel)
  try {
    const kr = await fetchJsonWithTimeout<{
      error?: string[];
      result?: Record<string, { c?: [string, string]; o?: string }>;
    }>('https://api.kraken.com/0/public/Ticker?pair=HBARUSD', undefined, 6_000);
    const ticker = kr.result ? Object.values(kr.result)[0] : undefined;
    const usd = Number(ticker?.c?.[0]);
    const open = Number(ticker?.o);
    if (Number.isFinite(usd) && usd > 0) {
      const change24hPct =
        Number.isFinite(open) && open > 0
          ? Number((((usd - open) / open) * 100).toFixed(2))
          : undefined;
      return {
        symbol: 'HBAR/USD',
        feedId: 'public:kraken:HBARUSD',
        price: Number(usd.toFixed(6)),
        conf: Number((usd * 0.001).toFixed(6)),
        publishTime: nowSec,
        change24hPct,
        feedSource: 'public-spot-fallback',
      };
    }
  } catch {
    // Try Coinbase Exchange next
  }

  // 2. Coinbase Exchange public ticker (US/global friendly, keyless)
  try {
    const cb = await fetchJsonWithTimeout<{ price?: string }>(
      'https://api.exchange.coinbase.com/products/HBAR-USD/ticker',
      undefined,
      6_000
    );
    const usd = Number(cb.price);
    if (Number.isFinite(usd) && usd > 0) {
      return {
        symbol: 'HBAR/USD',
        feedId: 'public:coinbase:HBAR-USD',
        price: Number(usd.toFixed(6)),
        conf: Number((usd * 0.001).toFixed(6)),
        publishTime: nowSec,
        feedSource: 'public-spot-fallback',
      };
    }
  } catch {
    // Try CoinGecko next
  }

  // 3. CoinGecko simple price (global fallback)
  try {
    const cg = await fetchJsonWithTimeout<{
      'hedera-hashgraph'?: { usd?: number; usd_24h_change?: number };
    }>(
      'https://api.coingecko.com/api/v3/simple/price?ids=hedera-hashgraph&vs_currencies=usd&include_24hr_change=true',
      undefined,
      6_000
    );
    const usd = cg['hedera-hashgraph']?.usd;
    if (usd && Number.isFinite(usd) && usd > 0) {
      return {
        symbol: 'HBAR/USD',
        feedId: 'public:coingecko:hedera-hashgraph',
        price: Number(usd.toFixed(6)),
        conf: Number((usd * 0.001).toFixed(6)),
        publishTime: nowSec,
        change24hPct: cg['hedera-hashgraph']?.usd_24h_change
          ? Number(cg['hedera-hashgraph'].usd_24h_change.toFixed(2))
          : undefined,
        feedSource: 'public-spot-fallback',
      };
    }
  } catch {
    // Try Binance next
  }

  // 4. Binance 24hr ticker (non-US fallback)
  try {
    const bn = await fetchJsonWithTimeout<{ lastPrice?: string; priceChangePercent?: string }>(
      'https://api.binance.com/api/v3/ticker/24hr?symbol=HBARUSDT',
      undefined,
      6_000
    );
    const usd = Number(bn.lastPrice);
    if (Number.isFinite(usd) && usd > 0) {
      return {
        symbol: 'HBAR/USD',
        feedId: 'public:binance:HBARUSDT',
        price: Number(usd.toFixed(6)),
        conf: Number((usd * 0.001).toFixed(6)),
        publishTime: nowSec,
        change24hPct: Number.isFinite(Number(bn.priceChangePercent))
          ? Number(Number(bn.priceChangePercent).toFixed(2))
          : undefined,
        feedSource: 'public-spot-fallback',
      };
    }
  } catch {
    // All independent public spot venues unavailable — return null honestly
  }

  return null;
}

/**
 * Fetches all 6 granted cross-asset prices from Pyth Pro (Lazer) in ONE 200ms POST call
 * (VOO, QQQ, XAU, EUR, BTC, ETH) using PYTH_API_KEY, plus independent live HBAR/USD spot.
 */
export async function fetchPythCrossAssetFeeds(): Promise<Record<string, PythQuote>> {
  const quotes: Record<string, PythQuote> = {};
  const apiKey = process.env.PYTH_API_KEY?.trim();
  const lazerUrl =
    process.env.PYTH_LAZER_URL?.trim() || 'https://pyth-lazer.dourolabs.app/v1/latest_price';

  const [pythLoaded, hbarSpot] = await Promise.all([
    (async () => {
      if (!apiKey) return {} as Record<string, PythQuote>;
      const byId = new Map<number, PythLazerFeedSpec>();
      for (const spec of GRANTED_PYTH_FEEDS) {
        byId.set(spec.lazerId, spec);
      }

      const resp = await fetchJsonWithTimeout<{
        parsed?: {
          timestampUs?: string;
          priceFeeds?: Array<{ priceFeedId: number; price?: string; exponent?: number }>;
        };
      }>(lazerUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          channel: 'fixed_rate@200ms',
          formats: [],
          properties: ['price', 'exponent'],
          priceFeedIds: GRANTED_PYTH_FEEDS.map((f) => f.lazerId),
          parsed: true,
        }),
      });

      const tsSec = resp.parsed?.timestampUs
        ? Math.floor(Number(resp.parsed.timestampUs) / 1_000_000)
        : Math.floor(Date.now() / 1000);

      const out: Record<string, PythQuote> = {};
      for (const pf of resp.parsed?.priceFeeds ?? []) {
        const spec = byId.get(pf.priceFeedId);
        if (!spec || !pf.price || pf.exponent === undefined) continue;
        const price = Number(pf.price) * Math.pow(10, pf.exponent);
        if (Number.isFinite(price) && price > 0) {
          out[spec.symbol] = {
            symbol: spec.symbol,
            feedId: spec.hermesFeedId,
            price: Number(price.toFixed(price < 1 ? 6 : 4)),
            conf: Number((price * 0.0002).toFixed(price < 1 ? 6 : 4)),
            publishTime: tsSec,
            feedSource: 'pyth-lazer',
          };
        }
      }
      return out;
    })().catch(() => ({} as Record<string, PythQuote>)),
    fetchPublicHbarSpot(),
  ]);

  Object.assign(quotes, pythLoaded);
  if (hbarSpot) {
    quotes['HBAR/USD'] = hbarSpot;
  }

  return quotes;
}
