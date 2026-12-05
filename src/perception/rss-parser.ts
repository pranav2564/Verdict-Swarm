export interface ParsedRssItem {
  title: string;
  source: string;
  publishedAt: number;
  guid?: string;
}

const ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&#39;': "'",
  '&#039;': "'",
  '&#x27;': "'",
  '&#8216;': "'",
  '&#8217;': "'",
  '&#8220;': '"',
  '&#8221;': '"',
  '&#8211;': '-',
  '&#8212;': '-',
  '&nbsp;': ' ',
};

export function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(
      /&(?:amp|lt|gt|quot|apos|nbsp|#39|#039|#x27|#8216|#8217|#8220|#8221|#8211|#8212);/g,
      (entity) => ENTITY_MAP[entity] ?? entity
    )
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTagContent(block: string, tagName: string): string | null {
  const rx = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = rx.exec(block);
  return match?.[1] ?? null;
}

/**
 * Parses RSS 2.0 `<item>` blocks without external XML dependencies.
 * Strictly ignores `<channel>` metadata tags so feed titles are never mistaken for headlines.
 */
export function parseRssItems(
  xml: string,
  defaultSource: string,
  maxItems = 15,
  nowSec: number = Math.floor(Date.now() / 1000)
): ParsedRssItem[] {
  const items: ParsedRssItem[] = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = itemRegex.exec(xml)) !== null && items.length < maxItems) {
    const block = match[1] ?? '';
    const rawTitle = extractTagContent(block, 'title');
    if (!rawTitle) continue;

    const title = decodeXmlEntities(rawTitle);
    if (!title) continue;

    const rawPubDate = extractTagContent(block, 'pubDate');
    let publishedAt = nowSec;
    if (rawPubDate) {
      const parsedMs = Date.parse(decodeXmlEntities(rawPubDate));
      if (Number.isFinite(parsedMs) && parsedMs > 0) {
        publishedAt = Math.min(nowSec, Math.floor(parsedMs / 1000));
      }
    }

    const rawGuid = extractTagContent(block, 'guid') ?? extractTagContent(block, 'link');
    const guid = rawGuid ? decodeXmlEntities(rawGuid) : undefined;

    items.push({
      title,
      source: defaultSource,
      publishedAt,
      guid,
    });
  }

  return items;
}

export async function fetchRssFeedItems(
  url: string,
  defaultSource: string,
  maxItems = 15,
  timeoutMs = 6_000
): Promise<ParsedRssItem[]> {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/rss+xml, application/xml, text/xml, */*',
      'User-Agent': 'VerdictSwarm/1.0 (+https://github.com/Verdict-Swarm)',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`RSS HTTP ${res.status} from ${defaultSource}`);
  }
  const xml = await res.text();
  return parseRssItems(xml, defaultSource, maxItems);
}
