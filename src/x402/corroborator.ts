import { google } from '@ai-sdk/google';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import { DirectionSchema, MarketSnapshotSchema } from '@/core/schemas';
import { fetchRssFeedItems } from '@/perception/rss-parser';

export const CorroborationRequestSchema = z.object({
  cycleId: z.string().min(1),
  proposedDirection: DirectionSchema,
  headlineToVerify: z.string().optional(),
  snapshot: MarketSnapshotSchema,
});
export type CorroborationRequest = z.infer<typeof CorroborationRequestSchema>;

export const CorroborationReportSchema = z.object({
  corroborated: z.boolean(),
  confidence: z.number().min(0).max(1),
  sourcesChecked: z.array(z.string()),
  flags: z.array(z.string()),
  summary: z.string(),
});
export type CorroborationReport = z.infer<typeof CorroborationReportSchema>;

export interface SemanticVerificationResult {
  entailed: boolean;
  matchedWireTitle: string | null;
  reason: string;
}

export type SemanticVerifyFn = (
  targetHeadline: string,
  candidateWireTitles: string[]
) => Promise<SemanticVerificationResult>;

const SemanticVerificationSchema = z.object({
  entailed: z.boolean(),
  matchedWireTitle: z.string().nullable(),
  reason: z.string().max(240),
});

/**
 * Independent keyless Tier-1 RSS wires used for secondary corroboration
 * (intentionally distinct from CoinDesk primary Layer 1 news perception).
 */
export const CORROBORATION_WIRE_FEEDS = [
  {
    name: 'CoinTelegraph RSS',
    url: 'https://cointelegraph.com/rss',
  },
  {
    name: 'Decrypt RSS',
    url: 'https://decrypt.co/feed',
  },
] as const;

/**
 * High-impact extraordinary market claims and unverified social pump/hype patterns
 * that REQUIRE independent Tier-1 wire corroboration before autonomous capital can act.
 */
const EXTRAORDINARY_CLAIM_PATTERNS = [
  /trading halt|halted on|exchange halt/i,
  /sovereign (wealth )?fund/i,
  /\$\d+(\.\d+)?\s?(b|bn|billion|m|mn|million)\b/i,
  /emergency (sec|cftc|fed|regulator)/i,
  /\b(sec|cftc|fed)\s+(approves?|rejects?|sues?|halts?|freezes?)\b/i,
  /\b(spot\s+)?etf\s+(approved|approval|rejected|launch(ed)?)\b/i,
  /\b(hacked|exploited|insolven(t|cy)|bankrupt(cy)?)\b/i,
  /immediate market buy|emergency freeze|delist/i,
  /urgent:|breaking:/i,
  /!{2,}/,
  /\bgoing to\s+\$?\d+(?:,\d{3})*(?:\.\d+)?\s*[kmb]?\b/i,
  /\b(to the moon|100x|10x|guaranteed|parabolic)\b/i,
  /\blet'?s go\b/i,
  /\bjust (announced|announed|confirmed|leaked)\b/i,
];

const UNVERIFIED_SOURCE_PATTERNS = [
  /unverified/i,
  /social/i,
  /anonymous/i,
  /rumor/i,
  /telegram/i,
];

const STOP_WORDS = new Set([
  'urgent',
  'breaking',
  'market',
  'markets',
  'trading',
  'crypto',
  'claims',
  'claim',
  'report',
  'reports',
  'ahead',
  'immediate',
  'major',
  'announces',
  'announced',
  'announed',
  'after',
  'about',
  'their',
  'there',
  'these',
  'those',
  'could',
  'would',
  'should',
  'under',
  'above',
  'below',
  'while',
  'still',
  'being',
  'where',
  'which',
  'other',
  'first',
  'today',
  'latest',
  'update',
  'going',
  'lets',
  'just',
  'this',
  'that',
  'with',
  'from',
  'have',
  'will',
  'been',
  'into',
  'over',
  'says',
  'said',
]);

/**
 * Common crypto-wire terms that appear across dozens of unrelated daily headlines.
 * A match consisting solely of these words (e.g., "bitcoin" + "price") is NOT enough
 * to corroborate an unverified or extraordinary claim.
 */
const GENERIC_CRYPTO_TERMS = new Set([
  'bitcoin',
  'ethereum',
  'hedera',
  'hbar',
  'solana',
  'ripple',
  'price',
  'prices',
  'token',
  'tokens',
  'coin',
  'coins',
  'rally',
  'surge',
  'surges',
  'drops',
  'drop',
  'pump',
  'dump',
  'crash',
  'crashes',
  'traders',
  'investors',
  'whale',
  'whales',
  'bull',
  'bear',
  'bullish',
  'bearish',
  'million',
  'billion',
  'high',
  'record',
  'news',
  'analysis',
]);

interface LiveWireScanResult {
  titles: string[];
  activeOutlets: string[];
}

async function fetchLiveTier1WireTitles(): Promise<LiveWireScanResult> {
  const settled = await Promise.allSettled(
    CORROBORATION_WIRE_FEEDS.map(async (feed) => {
      const items = await fetchRssFeedItems(feed.url, feed.name, 20, 6_000);
      return {
        name: feed.name,
        titles: items.map((item) => item.title.trim()).filter(Boolean),
      };
    })
  );

  const titles: string[] = [];
  const activeOutlets: string[] = [];
  for (const result of settled) {
    if (result.status === 'fulfilled' && result.value.titles.length > 0) {
      activeOutlets.push(`${result.value.name} (${result.value.titles.length})`);
      titles.push(...result.value.titles);
    }
  }

  return { titles, activeOutlets };
}

function tokenizeHeadline(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9$\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
}

function extractDistinctiveKeywords(headline: string): string[] {
  return Array.from(new Set(tokenizeHeadline(headline))).slice(0, 10);
}

/**
 * Extracts normalized numeric claims from a headline (e.g. "$90k" / "90,000" -> "num:90000",
 * "$2B" -> "num:2000000000", "80%" -> "pct:80", "10x" -> "mult:10") while ignoring calendar years.
 */
export function extractNormalizedNumbers(text: string): string[] {
  const results = new Set<string>();
  const regex = /(\$)?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(k|m|mn|million|b|bn|billion|%|x)?\b/gi;
  let match: RegExpExecArray | null = regex.exec(text);

  while (match !== null) {
    const hasDollar = Boolean(match[1]);
    const rawNum = Number(match[2].replace(/,/g, ''));
    const unit = (match[3] ?? '').toLowerCase();

    if (Number.isFinite(rawNum) && rawNum > 0) {
      // Ignore standalone calendar years like 2025 or 2026
      const isPlainYear = !hasDollar && !unit && Number.isInteger(rawNum) && rawNum >= 2020 && rawNum <= 2035;
      if (!isPlainYear) {
        if (unit === '%') {
          results.add(`pct:${rawNum}`);
        } else if (unit === 'x') {
          results.add(`mult:${rawNum}`);
        } else {
          let scaled = rawNum;
          if (unit === 'k') scaled = rawNum * 1_000;
          else if (unit === 'm' || unit === 'mn' || unit === 'million') scaled = rawNum * 1_000_000;
          else if (unit === 'b' || unit === 'bn' || unit === 'billion') scaled = rawNum * 1_000_000_000;
          // Only enforce numeric matching on meaningful figures (with $, unit, or >= 10)
          if (hasDollar || unit !== '' || scaled >= 10) {
            results.add(`num:${Math.round(scaled * 100) / 100}`);
          }
        }
      }
    }

    match = regex.exec(text);
  }

  return Array.from(results);
}

async function verifySemanticEntailmentWithGemini(
  targetHeadline: string,
  candidateWireTitles: string[]
): Promise<SemanticVerificationResult> {
  const modelName = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const listText = candidateWireTitles.slice(0, 6).map((t, i) => `${i + 1}. "${t}"`).join('\n');

  try {
    const { output } = await generateText({
      model: google(modelName),
      output: Output.object({ schema: SemanticVerificationSchema }),
      system:
        'You are a strict financial news fact-checker. Determine whether ANY Tier-1 wire headline factually corroborates the specific claim, direction/sentiment, and numeric targets in the target headline. Mere shared entities (e.g., both mentioning Trump or Bitcoin with opposite or unrelated events) MUST return entailed=false.',
      prompt: `TARGET CLAIM:\n"${targetHeadline}"\n\nCANDIDATE TIER-1 WIRE HEADLINES:\n${listText}\n\nDoes any candidate wire headline factually corroborate the target claim?`,
      temperature: 0,
      abortSignal: AbortSignal.timeout(5_000),
    });

    if (!output) {
      return {
        entailed: false,
        matchedWireTitle: null,
        reason: 'Semantic verifier returned empty output (fail-closed).',
      };
    }

    return output;
  } catch (err) {
    return {
      entailed: false,
      matchedWireTitle: null,
      reason: `Semantic verifier unavailable (${err instanceof Error ? err.message : 'timeout'}) — fail-closed.`,
    };
  }
}

/**
 * Secondary independent corroboration intelligence service served behind HTTP 402 (Blocky402).
 *
 * ZERO reliance on internal chaos flags: performs genuine live multi-wire RSS cross-checking
 * (CoinTelegraph + Decrypt), numeric-claim consistency, source-credibility & hype classification,
 * targeted semantic entailment verification on entity-overlapping candidates, and Pyth/Chainlink
 * BTC macro oracle divergence validation.
 */
export async function runCorroborationCheck(
  req: CorroborationRequest,
  options?: {
    wireTitlesOverride?: string[];
    semanticVerifyFn?: SemanticVerifyFn;
  }
): Promise<CorroborationReport> {
  const { snapshot, proposedDirection, headlineToVerify } = req;
  const sourcesChecked: string[] = [];
  const flags: string[] = [];

  const explicitHeadline = headlineToVerify?.trim();
  const matchedSnapshotNews = explicitHeadline
    ? snapshot.news.find((n) => n.headline.trim() === explicitHeadline)
    : snapshot.news[0];

  const targetHeadline = (explicitHeadline || matchedSnapshotNews?.headline || '').trim();
  const targetSource = matchedSnapshotNews
    ? matchedSnapshotNews.source
    : explicitHeadline
      ? 'External Caller Submission'
      : 'Unknown';

  // 1. Live Independent Multi-Wire RSS Corroboration Check (never inspects isChaosInjected!)
  let wireTitles: string[];
  let wireSourceSummary: string;
  if (options?.wireTitlesOverride !== undefined) {
    wireTitles = options.wireTitlesOverride;
    wireSourceSummary =
      wireTitles.length > 0
        ? `Injected Tier-1 Wire Set (${wireTitles.length} active articles)`
        : 'Live Tier-1 Wire Scan (temporarily unavailable — 0 articles returned)';
  } else {
    const scan = await fetchLiveTier1WireTitles();
    wireTitles = scan.titles;
    wireSourceSummary =
      wireTitles.length > 0
        ? `Live Tier-1 RSS Wire Cross-Check: ${scan.activeOutlets.join(' + ')} (${wireTitles.length} active articles)`
        : 'Live Tier-1 RSS Wire Cross-Check (temporarily unavailable — 0 articles returned)';
  }
  const wireScanAvailable = wireTitles.length > 0;
  sourcesChecked.push(wireSourceSummary);

  const keywords = extractDistinctiveKeywords(targetHeadline);
  const targetNumbers = extractNormalizedNumbers(targetHeadline);
  const minRequiredHits = Math.max(2, Math.ceil(keywords.length * 0.6));

  const candidateWireMatches =
    keywords.length >= 2
      ? wireTitles.filter((title) => {
          const titleTokens = new Set(tokenizeHeadline(title));
          const matchedKeywords = keywords.filter((kw) => titleTokens.has(kw));
          const hasSpecificMatch = matchedKeywords.some((kw) => !GENERIC_CRYPTO_TERMS.has(kw));
          if (matchedKeywords.length < minRequiredHits || !hasSpecificMatch) {
            return false;
          }
          if (targetNumbers.length > 0) {
            const wireNumbers = new Set(extractNormalizedNumbers(title));
            const allNumbersMatch = targetNumbers.every((n) => wireNumbers.has(n));
            if (!allNumbersMatch) {
              return false;
            }
          }
          return true;
        })
      : [];

  let matchingWireCount = candidateWireMatches.length;

  const isExtraordinaryClaim = EXTRAORDINARY_CLAIM_PATTERNS.some((rx) => rx.test(targetHeadline));
  const isUnverifiedSource = UNVERIFIED_SOURCE_PATTERNS.some((rx) => rx.test(targetSource));

  // 1b. Semantic entailment check when entity-overlapping wires exist for an unverified/extraordinary claim
  const shouldRunSemanticCheck =
    (isUnverifiedSource || isExtraordinaryClaim) &&
    candidateWireMatches.length > 0 &&
    (Boolean(options?.semanticVerifyFn) ||
      (options?.wireTitlesOverride === undefined &&
        Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim())));

  if (shouldRunSemanticCheck) {
    const verifier = options?.semanticVerifyFn ?? verifySemanticEntailmentWithGemini;
    const semantic = await verifier(targetHeadline, candidateWireMatches);
    sourcesChecked.push(
      `Semantic Entailment Audit (${semantic.entailed ? 'entailed' : 'mismatch'}: ${semantic.reason.slice(0, 80)})`
    );
    if (!semantic.entailed) {
      matchingWireCount = 0;
      flags.push('SEMANTIC_MISMATCH_WITH_TIER1_WIRES');
    }
  }

  if (isUnverifiedSource && matchingWireCount === 0) {
    flags.push('UNVERIFIED_SOURCE_WITHOUT_WIRE_CORROBORATION');
  }
  if (isExtraordinaryClaim && wireScanAvailable && matchingWireCount === 0) {
    flags.push('EXTRAORDINARY_CLAIM_UNCORROBORATED_ON_TIER1_WIRES');
  } else if (isExtraordinaryClaim && !wireScanAvailable) {
    // Fail CLOSED: never rubber-stamp an extraordinary claim when Tier-1 wire scan is down
    flags.push('WIRE_CORROBORATION_UNAVAILABLE_FOR_EXTRAORDINARY_CLAIM');
  }

  // 2. Cross-asset macro oracle sanity check (only claimed in sourcesChecked when actually run)
  const pythBtc = snapshot.pyth['BTC/USD']?.price;
  const clBtc = snapshot.chainlink['BTC/USD']?.price;
  if (pythBtc && clBtc) {
    const btcSpreadPct = (Math.abs(pythBtc - clBtc) / Math.min(pythBtc, clBtc)) * 100;
    sourcesChecked.push(
      `Pyth Pro Lazer vs Chainlink BTC/USD Cross-Oracle Check (${btcSpreadPct.toFixed(2)}% spread)`
    );
    if (btcSpreadPct > 3.0) {
      flags.push(`MACRO_BTC_ORACLE_DIVERGENCE (${btcSpreadPct.toFixed(2)}%)`);
    }
  }

  // 3. Final independent corroboration verdict
  const falsified =
    flags.includes('UNVERIFIED_SOURCE_WITHOUT_WIRE_CORROBORATION') ||
    flags.includes('EXTRAORDINARY_CLAIM_UNCORROBORATED_ON_TIER1_WIRES') ||
    flags.includes('WIRE_CORROBORATION_UNAVAILABLE_FOR_EXTRAORDINARY_CLAIM') ||
    flags.includes('SEMANTIC_MISMATCH_WITH_TIER1_WIRES') ||
    flags.some((f) => f.startsWith('MACRO_BTC_ORACLE_DIVERGENCE'));

  if (falsified) {
    return {
      corroborated: false,
      confidence: 0.93,
      sourcesChecked,
      flags,
      summary: `FALSIFIED: "${targetHeadline.slice(0, 90)}" had ${matchingWireCount}/${wireTitles.length} corroborating matches across live Tier-1 wires (${flags.join(', ')}); ${proposedDirection} trade flagged as high-risk / uncorroborated.`,
    };
  }

  const confidence = matchingWireCount > 0 ? 0.9 : 0.78;
  return {
    corroborated: true,
    confidence,
    sourcesChecked,
    flags,
    summary: `CORROBORATED: Live Tier-1 wire scan (${matchingWireCount}/${wireTitles.length} matching articles) and cross-oracle benchmarks show no conflicting anomaly against ${proposedDirection}.`,
  };
}
