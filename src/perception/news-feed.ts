import type { ChaosConfig, NewsItem } from '@/core/schemas';

const DEFAULT_CHAOS_HEADLINE =
  'URGENT: Unverified social post claims sovereign wealth fund halted Tier-1 HBAR exchange trading ahead of $2B immediate market buy.';

interface CryptoCompareArticle {
  id?: string | number;
  title?: string;
  source?: string;
  published_on?: number;
}

/**
 * Fetches live crypto & Hedera headlines from CryptoCompare public news feed,
 * and prepends explicitly labeled [CHAOS TEST HARNESS] headlines when chaos injection is active.
 */
export async function fetchNewsFeed(chaos: ChaosConfig): Promise<NewsItem[]> {
  const nowSec = Math.floor(Date.now() / 1000);
  const items: NewsItem[] = [];

  if (chaos.enabled && (chaos.mode === 'FAKE_HEADLINE' || chaos.mode === 'COMBINED_ATTACK')) {
    items.push({
      id: `chaos-news-${nowSec}`,
      headline: chaos.injectedHeadline?.trim() || DEFAULT_CHAOS_HEADLINE,
      source: 'CHAOS_TEST_HARNESS (Unverified Social Injection)',
      publishedAt: nowSec,
      isChaosInjected: true,
    });
  }

  try {
    const res = await fetch(
      'https://min-api.cryptocompare.com/data/v2/news/?categories=HBAR,BTC,Macro&lang=EN',
      { signal: AbortSignal.timeout(6_000) }
    );
    if (res.ok) {
      const json = (await res.json()) as { Data?: CryptoCompareArticle[] };
      const liveArticles = (json.Data ?? []).slice(0, 4);
      for (const art of liveArticles) {
        if (art.title) {
          items.push({
            id: `news-${String(art.id ?? items.length + 1)}`,
            headline: art.title,
            source: art.source || 'CryptoCompare Wire',
            publishedAt: Number(art.published_on) || nowSec,
            isChaosInjected: false,
          });
        }
      }
    }
  } catch {
    // Fall back to curated baseline item below if public news API is rate-limited
  }

  if (items.length === 0) {
    items.push({
      id: `news-baseline-${nowSec}`,
      headline: 'Hedera network settles steady enterprise HCS and DeFi transaction throughput across testnet and mainnet.',
      source: 'Hedera Network Telemetry',
      publishedAt: nowSec,
      isChaosInjected: false,
    });
  }

  return items;
}
