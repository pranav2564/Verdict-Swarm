import type { SaucerSwapOrderbook } from '@/core/schemas';

interface RawBook {
  id?: string | number;
  orderbookId?: string | number;
  baseTokenId?: string;
  quoteTokenId?: string;
  baseSymbol?: string;
  quoteSymbol?: string;
  status?: string;
}

interface RawLevel {
  price?: string | number;
  size?: string | number;
  quantity?: string | number;
  amount?: string | number;
}

async function fetchJson<T>(url: string, timeoutMs = 8_000): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

function parseLevelPrice(level: unknown): { price: number; qty: number } | null {
  if (Array.isArray(level) && level.length >= 2) {
    const price = Number(level[0]);
    const qty = Number(level[1]);
    if (Number.isFinite(price) && price > 0 && Number.isFinite(qty) && qty >= 0) {
      return { price, qty };
    }
    return null;
  }
  if (level && typeof level === 'object') {
    const obj = level as RawLevel;
    const price = Number(obj.price);
    const qty = Number(obj.size ?? obj.quantity ?? obj.amount ?? 0);
    if (Number.isFinite(price) && price > 0 && Number.isFinite(qty) && qty >= 0) {
      return { price, qty };
    }
  }
  return null;
}

/**
 * Fetches live SaucerSwap V3 Orderbook depth via public REST API (serverless-safe).
 * Tries Testnet Orderbook API first, falling back cleanly to live Mainnet V3 Orderbook API
 * for read-only microstructure perception when Testnet returns 503.
 */
export async function fetchSaucerSwapV3Perception(
  referenceHbarPrice: number
): Promise<SaucerSwapOrderbook> {
  const candidates = [
    process.env.SAUCERSWAP_V3_API_URL || 'https://testnet-orderbook-api.saucerswap.finance',
    process.env.SAUCERSWAP_V3_FALLBACK_API_URL || 'https://orderbook-api.saucerswap.finance',
  ];

  const safeRef = Number.isFinite(referenceHbarPrice) && referenceHbarPrice > 0 ? referenceHbarPrice : 0.05;

  for (const baseUrl of candidates) {
    try {
      const booksRaw = await fetchJson<unknown>(`${baseUrl}/books`, 7_000);
      const list: RawBook[] = Array.isArray(booksRaw)
        ? (booksRaw as RawBook[])
        : (booksRaw as { orderbooks?: RawBook[]; books?: RawBook[]; data?: RawBook[] }).orderbooks ??
          (booksRaw as { books?: RawBook[] }).books ??
          (booksRaw as { data?: RawBook[] }).data ??
          [];

      if (!Array.isArray(list) || list.length === 0) continue;

      // Prefer live native HBAR/USDC orderbook (baseTokenId '0.0.0' -> Book 1 on SaucerSwap V3)
      // or WHBAR pairs (0.0.1456986 mainnet / 0.0.15058 testnet)
      const preferred =
        list.find((b) => b.baseTokenId === '0.0.0') ??
        list.find((b) =>
          [b.baseTokenId, b.quoteTokenId, b.baseSymbol, b.quoteSymbol]
            .filter(Boolean)
            .some((v) => String(v).toUpperCase().includes('HBAR') || v === '0.0.1456986' || v === '0.0.15058')
        ) ??
        list[0];

      const orderbookId = String(preferred.id ?? preferred.orderbookId ?? '1');
      const isNativeHbar = preferred.baseTokenId === '0.0.0';
      const pair =
        preferred.baseSymbol && preferred.quoteSymbol
          ? `${preferred.baseSymbol}/${preferred.quoteSymbol}`
          : isNativeHbar
            ? 'HBAR/USDC'
            : preferred.baseTokenId === '0.0.1456986' || preferred.baseTokenId === '0.0.15058'
              ? 'WHBAR/USDC'
              : `BOOK-${orderbookId} (${preferred.baseTokenId ?? 'BASE'}/${preferred.quoteTokenId ?? 'USDC'})`;

      let parsedBids: Array<{ price: number; qty: number }> = [];
      let parsedAsks: Array<{ price: number; qty: number }> = [];
      let rawBestBidQuote: number | null = null;
      let rawBestAskQuote: number | null = null;

      try {
        const depth = await fetchJson<{
          bids?: unknown[];
          asks?: unknown[];
          bestBidQuote?: string | number | null;
          bestAskQuote?: string | number | null;
        }>(`${baseUrl}/depth/${encodeURIComponent(orderbookId)}`, 7_000);
        parsedBids = (depth.bids ?? []).map(parseLevelPrice).filter((x): x is { price: number; qty: number } => x !== null);
        parsedAsks = (depth.asks ?? []).map(parseLevelPrice).filter((x): x is { price: number; qty: number } => x !== null);
        const bb = Number(depth.bestBidQuote);
        const ba = Number(depth.bestAskQuote);
        if (Number.isFinite(bb) && bb > 0) rawBestBidQuote = bb;
        if (Number.isFinite(ba) && ba > 0) rawBestAskQuote = ba;
      } catch {
        // Depth fetch optional; fallback to reference pricing below
      }

      const bestBid =
        rawBestBidQuote ??
        (parsedBids.length > 0 ? Math.max(...parsedBids.map((b) => b.price)) : Number((safeRef * 0.999).toFixed(6)));
      const bestAsk =
        rawBestAskQuote ??
        (parsedAsks.length > 0 ? Math.min(...parsedAsks.map((a) => a.price)) : Number((safeRef * 1.001).toFixed(6)));
      const midPrice =
        bestBid > 0 && bestAsk > 0
          ? Number(((bestBid + bestAsk) / 2).toFixed(6))
          : Number(safeRef.toFixed(6));

      const spreadBps =
        midPrice > 0 ? Number((((bestAsk - bestBid) / midPrice) * 10_000).toFixed(2)) : 20;

      const bidDepthUsd = Number(
        parsedBids.reduce((acc, b) => acc + b.price * b.qty, 0).toFixed(2)
      );
      const askDepthUsd = Number(
        parsedAsks.reduce((acc, a) => acc + a.price * a.qty, 0).toFixed(2)
      );

      const imbalanceRatio =
        askDepthUsd > 0
          ? Number((bidDepthUsd / askDepthUsd).toFixed(3))
          : bidDepthUsd > 0
            ? 2.0
            : 1.0;

      return {
        orderbookId,
        pair,
        sourceUrl: baseUrl,
        bestBid,
        bestAsk,
        midPrice,
        spreadBps: Math.max(0, spreadBps),
        bidDepthUsd,
        askDepthUsd,
        imbalanceRatio,
        bidsCount: parsedBids.length,
        asksCount: parsedAsks.length,
      };
    } catch {
      continue;
    }
  }

  return {
    orderbookId: 'fallback-whbar-usdc',
    pair: 'WHBAR/USDC',
    sourceUrl: 'fallback',
    bestBid: Number((safeRef * 0.999).toFixed(6)),
    bestAsk: Number((safeRef * 1.001).toFixed(6)),
    midPrice: Number(safeRef.toFixed(6)),
    spreadBps: 20,
    bidDepthUsd: 0,
    askDepthUsd: 0,
    imbalanceRatio: 1.0,
    bidsCount: 0,
    asksCount: 0,
  };
}

/**
 * Downsamples a high-frequency price array (e.g., CoinGecko's ~288 five-minute points
 * over 24h) evenly across the full window to `targetCount` points so realized volatility
 * reflects the full 24h span rather than just the final 2 hours.
 */
function downsampleEvenly(values: readonly number[], targetCount = 24): number[] {
  if (values.length <= targetCount) return [...values];
  const out: number[] = [];
  const step = (values.length - 1) / (targetCount - 1);
  for (let i = 0; i < targetCount; i++) {
    out.push(values[Math.round(i * step)]);
  }
  return out;
}

/**
 * Fetches 24 hourly HBAR/USD closes for deterministic realized volatility (sigma_realized).
 * Prioritizes US/global serverless-friendly 1h candle venues (Kraken OHLC -> Coinbase -> Binance ->
 * evenly downsampled CoinGecko 24h) so Vercel US deployments never suffer geo-block volatility distortion.
 */
export async function fetchHbarPriceHistory(referenceHbarPrice: number): Promise<number[]> {
  // 1. Kraken Public OHLC (US/global friendly, keyless, true 60-minute candles)
  try {
    const kraken = await fetchJson<{
      error?: string[];
      result?: Record<string, unknown>;
    }>('https://api.kraken.com/0/public/OHLC?pair=HBARUSD&interval=60', 6_000);
    const pairKey = Object.keys(kraken.result ?? {}).find((k) => k !== 'last');
    const candles = pairKey ? (kraken.result?.[pairKey] as unknown[]) : null;
    if (Array.isArray(candles)) {
      const closes = candles
        .slice(-24)
        .map((row) => (Array.isArray(row) ? Number(row[4]) : NaN))
        .filter((p) => Number.isFinite(p) && p > 0);
      if (closes.length >= 10) {
        return closes;
      }
    }
  } catch {
    // Fallback to Coinbase Exchange
  }

  // 2. Coinbase Exchange Public Candles (US/global friendly, keyless, true 3600s candles)
  try {
    const cb = await fetchJson<Array<unknown[]>>(
      'https://api.exchange.coinbase.com/products/HBAR-USD/candles?granularity=3600',
      6_000
    );
    if (Array.isArray(cb)) {
      const closes = cb
        .slice(0, 24)
        .reverse()
        .map((row) => (Array.isArray(row) ? Number(row[4]) : NaN))
        .filter((p) => Number.isFinite(p) && p > 0);
      if (closes.length >= 10) {
        return closes;
      }
    }
  } catch {
    // Fallback to Binance
  }

  // 3. Binance 1h klines (works in non-US regions)
  try {
    const klines = await fetchJson<Array<unknown[]>>(
      'https://api.binance.com/api/v3/klines?symbol=HBARUSDT&interval=1h&limit=24',
      6_000
    );
    const closes = klines
      .map((row) => Number(row[4]))
      .filter((p) => Number.isFinite(p) && p > 0);
    if (closes.length >= 10) {
      return closes;
    }
  } catch {
    // Try CoinGecko market chart fallback
  }

  // 4. CoinGecko 24h market chart — evenly downsampled across full 24h span
  try {
    const chart = await fetchJson<{ prices?: Array<[number, number]> }>(
      'https://api.coingecko.com/api/v3/coins/hedera-hashgraph/market_chart?vs_currency=usd&days=1',
      6_000
    );
    const prices = (chart.prices ?? [])
      .map((pt) => Number(pt[1]))
      .filter((p) => Number.isFinite(p) && p > 0);
    if (prices.length >= 10) {
      return downsampleEvenly(prices, 24);
    }
  } catch {
    // Deterministic modest baseline around live reference price so volatility engine never starves
  }

  const base = Number.isFinite(referenceHbarPrice) && referenceHbarPrice > 0 ? referenceHbarPrice : 0.05;
  const offsets = [-0.012, -0.008, -0.004, 0.001, -0.003, 0.005, 0.009, 0.004, 0.007, 0.002, -0.002, 0.0];
  return offsets.map((o) => Number((base * (1 + o)).toFixed(6)));
}
