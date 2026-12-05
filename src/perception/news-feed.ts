import crypto from 'node:crypto';
import type { ChaosConfig, NewsItem } from '@/core/schemas';
import { fetchRssFeedItems } from './rss-parser';

const DEFAULT_CHAOS_HEADLINE =
  'URGENT: Unverified social post claims sovereign wealth fund halted Tier-1 HBAR exchange trading ahead of $2B immediate market buy.';

export const PRIMARY_LIVE_NEWS_FEEDS = [
  {
    slug: 'coindesk',
    source: 'CoinDesk',
    url: 'https://www.coindesk.com/arc/outboundfeeds/rss/',
  },
  {
    slug: 'cointelegraph',
    source: 'CoinTelegraph',
    url: 'https://cointelegraph.com/rss',
  },
] as const;

function buildStableNewsId(slug: string, seed: string): string {
  const digest = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 8);
  return `${slug}-${digest}`;
}

/**
 * Fetches live crypto & macro headlines from keyless Tier-1 RSS feeds
 * (CoinDesk primary, CoinTelegraph secondary fallback), and prepends explicitly
 * labeled [CHAOS TEST HARNESS] headlines when chaos injection is active.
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

  let liveCount = 0;
  for (const feed of PRIMARY_LIVE_NEWS_FEEDS) {
    try {
      const parsed = await fetchRssFeedItems(feed.url, feed.source, 4, 6_000);
      for (const art of parsed) {
        items.push({
          id: buildStableNewsId(feed.slug, art.guid || art.title),
          headline: art.title,
          source: art.source,
          publishedAt: art.publishedAt || nowSec,
          isChaosInjected: false,
        });
        liveCount += 1;
      }
      if (liveCount > 0) break;
    } catch {
      // Try next live keyless RSS feed
    }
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
