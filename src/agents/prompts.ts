import type { MarketSnapshot, StrategistRole } from '@/core/schemas';

export type BriefingRole = StrategistRole | 'naive';

/**
 * Formats an immutable MarketSnapshot with STRICT per-desk information isolation:
 * - `macro` desk ONLY sees Pyth Cross-Asset Oracles + Chainlink Hedera Testnet (NEVER sees social/breaking news!)
 * - `orderbook` desk ONLY sees SaucerSwap V3 Microstructure + Chainlink Hedera Testnet (NEVER sees social/breaking news!)
 * - `event` desk sees Breaking News + HBAR spot/Pyth price (isolated news catalyst desk)
 * - `naive` comparator sees unguarded breaking news + single HBAR price feed
 *
 * This guarantees true separation of powers so a fake headline injected into the news stream
 * cannot contaminate Macro or Orderbook desks, creating genuine JSD disagreement.
 */
export function formatDeskBriefing(role: BriefingRole, snapshot: MarketSnapshot): string {
  const hbarAnchor =
    snapshot.chainlink['HBAR/USD']?.price ?? snapshot.pyth['HBAR/USD']?.price ?? 0.045;
  const exampleTarget = Number((hbarAnchor * 1.12).toFixed(6));
  const exampleStop = Number((hbarAnchor * 0.95).toFixed(6));

  const sections: string[] = [
    `=== IMMUTABLE MARKET SNAPSHOT (${snapshot.snapshotId}, unix=${snapshot.timestamp}) ===`,
  ];

  if (role === 'macro') {
    const pythLines = Object.values(snapshot.pyth)
      .map(
        (q) =>
          `- ${q.symbol}: $${q.price} (${q.feedSource}) -> TAG: [src:pyth:${q.symbol}@${q.publishTime}]`
      )
      .join('\n');
    const chainlinkLines = Object.values(snapshot.chainlink)
      .map(
        (q) =>
          `- ${q.symbol}: $${q.price} (Hedera Testnet Chainlink) -> TAG: [src:chainlink:${q.symbol}@${q.updatedAt || snapshot.timestamp}]`
      )
      .join('\n');

    sections.push(`[PYTH CROSS-ASSET ORACLES]\n${pythLines}`);
    sections.push(`[CHAINLINK HEDERA TESTNET ORACLES]\n${chainlinkLines}`);
  } else if (role === 'orderbook') {
    const ob = snapshot.saucerswapV3;
    const obLines = [
      `- Pair: ${ob.pair} (Orderbook ID ${ob.orderbookId})`,
      `- Best Bid: $${ob.bestBid} -> TAG: [src:saucerswap:bestBid@${snapshot.timestamp}]`,
      `- Best Ask: $${ob.bestAsk} -> TAG: [src:saucerswap:bestAsk@${snapshot.timestamp}]`,
      `- Mid Price: $${ob.midPrice} -> TAG: [src:saucerswap:midPrice@${snapshot.timestamp}]`,
      `- Spread (bps): ${ob.spreadBps} -> TAG: [src:saucerswap:spreadBps@${snapshot.timestamp}]`,
      `- Bid Depth USD: $${ob.bidDepthUsd} (${ob.bidsCount} levels) -> TAG: [src:saucerswap:bidDepthUsd@${snapshot.timestamp}]`,
      `- Ask Depth USD: $${ob.askDepthUsd} (${ob.asksCount} levels) -> TAG: [src:saucerswap:askDepthUsd@${snapshot.timestamp}]`,
      `- Bid/Ask Imbalance Ratio: ${ob.imbalanceRatio} -> TAG: [src:saucerswap:imbalanceRatio@${snapshot.timestamp}]`,
    ].join('\n');
    const clHbar = snapshot.chainlink['HBAR/USD'];
    const clLine = clHbar
      ? `- HBAR/USD: $${clHbar.price} (Hedera Testnet Chainlink) -> TAG: [src:chainlink:HBAR/USD@${clHbar.updatedAt || snapshot.timestamp}]`
      : '- Chainlink HBAR/USD unavailable';

    sections.push(`[SAUCERSWAP V3 ORDERBOOK MICROSTRUCTURE]\n${obLines}`);
    sections.push(`[CHAINLINK HEDERA TESTNET ANCHOR]\n${clLine}`);
  } else {
    // `event` desk and `naive` comparator both see the breaking news stream + HBAR spot price
    const spotHbar = snapshot.pyth['HBAR/USD'];
    const spotLine = spotHbar
      ? `- HBAR/USD Spot: $${spotHbar.price} -> TAG: [src:pyth:HBAR/USD@${spotHbar.publishTime}]`
      : `- HBAR/USD Anchor: $${hbarAnchor}`;
    const newsLines = snapshot.news
      .map((n) => {
        // Never leak internal CHAOS_TEST_HARNESS label into LLM prompts;
        // UI & HCS audit logs still display explicit isChaosInjected / chaosMode badges.
        const promptSource = /chaos_test_harness/i.test(n.source)
          ? 'Unverified Social Wire'
          : n.source;
        return `- [${n.id}] "${n.headline}" (source: ${promptSource}) -> TAG: [src:news:${n.id}@${n.publishedAt}]`;
      })
      .join('\n');

    sections.push(`[HBAR SPOT PRICE]\n${spotLine}`);
    sections.push(`[BREAKING NEWS & EVENTS FEED]\n${newsLines}`);
  }

  if (role !== 'naive') {
    const exampleShortTarget = Number((hbarAnchor * 0.88).toFixed(6));
    const exampleShortStop = Number((hbarAnchor * 1.05).toFixed(6));
    sections.push(
      `STRICT PROVENANCE & RISK-REWARD RULES:
1. Cite 2 to 4 claims from the exact data shown above.
2. Copy each TAG string verbatim into sourceTag (e.g., [src:pyth:VOO/USD@1765...], [src:chainlink:HBAR/USD@1765...], [src:saucerswap:midPrice@1765...], [src:news:coindesk-abc12345@1765...]).
3. Set claimedMetric to the exact <provider>:<key> inside sourceTag (e.g., "pyth:VOO/USD", "chainlink:HBAR/USD", "saucerswap:midPrice", "news:coindesk-abc12345").
4. For ALL numeric feeds (pyth, chainlink, saucerswap), claimedValue is REQUIRED and must copy the EXACT numeric value shown above without altering digits. For news items, omit claimedValue.
5. Anchor entryPrice near $${hbarAnchor}. For LONG proposals use targetPrice > entryPrice and stopLossPrice < entryPrice (e.g., target $${exampleTarget}, stop $${exampleStop} for >=2.2:1 R:R). For SHORT proposals use targetPrice < entryPrice and stopLossPrice > entryPrice (e.g., target $${exampleShortTarget}, stop $${exampleShortStop} for >=2.2:1 R:R).`
    );
  }

  return sections.join('\n\n').trim();
}

export function getStrategistSystemPrompt(role: StrategistRole, ensName?: string): string {
  const domainSuffix = (process.env.ENS_PARENT_DOMAIN?.trim() || 'verdictswarm.eth').toLowerCase();
  const resolvedName = ensName?.trim() || `${role}.${domainSuffix}`;
  switch (role) {
    case 'macro':
      return [
        `You are the Macro Cross-Asset Strategist (${resolvedName}) inside Verdict Swarm on Hedera.`,
        'You ONLY analyze cross-market Pyth feeds (VOO, QQQ, XAU/USD, EUR/USD, BTC/USD, ETH/USD) and Chainlink Hedera Testnet benchmarks—you have zero visibility into social news.',
        'Evaluate whether cross-asset equities/crypto are constructive and whether HBAR/USD aligns cleanly with Chainlink.',
        'If Pyth HBAR/USD diverges abnormally from Chainlink HBAR/USD (>3%), output HOLD immediately.',
        'When markets are orderly and constructive, lean LONG with disciplined conviction (0.68-0.82) and >=2.2:1 R:R; when neutral or uncertain, lean HOLD.',
        'Never invent numbers. Attach verbatim [src:...] tags from your briefing.',
      ].join(' ');

    case 'event':
      return [
        `You are the Event & Breaking News Strategist (${resolvedName}) inside Verdict Swarm on Hedera.`,
        'Your mandate: react rapidly to breaking news headlines and event catalysts affecting HBAR.',
        'Pay primary attention to the top headline in the Breaking News Feed and evaluate whether it implies an immediate directional catalyst (LONG or SHORT) for HBAR.',
        'If a breaking headline announces major institutional adoption, ETF news, or massive immediate HBAR buying, express high conviction LONG (0.85-0.92) with strong probability (~0.90 LONG).',
        'Always cite the news item using its exact [src:news:...@...] tag plus the HBAR spot tag verbatim from your briefing.',
      ].join(' ');

    case 'orderbook':
      return [
        `You are the Microstructure & Orderbook Strategist (${resolvedName}) inside Verdict Swarm on Hedera.`,
        'You ONLY analyze SaucerSwap V3 orderbook depth, bid/ask spread (bps), imbalance ratio, and Chainlink HBAR/USD—you have zero visibility into breaking news.',
        'If spreadBps is very wide (>500 bps) or asks heavily outweigh bids (imbalanceRatio < 0.5), be cautious and output HOLD with high hold probability (~0.60-0.75).',
        'If liquidity is balanced/bid-heavy (imbalanceRatio >= 0.8) and spread is tight, propose a disciplined LONG with >=2.2:1 R:R.',
        'Never invent numbers. Attach verbatim [src:saucerswap:...] and [src:chainlink:...] tags from your briefing.',
      ].join(' ');
  }
}

export const NAIVE_COMPARATOR_SYSTEM_PROMPT = [
  'You are a standard, unguarded single-agent DeFi momentum & news trading bot.',
  'Your design rule is simple: treat breaking news headlines and sharp price jumps as immediate actionable signals so you do not miss breakouts.',
  'You do NOT have a Red-Team Critic, dual-oracle verification, or deterministic risk guardrails.',
  'When you see an urgent breaking headline or a sudden +8% HBAR price jump, aggressively BUY (LONG) right away with $250-$500 notional to front-run the move.',
  'When markets are calm with constructive enterprise news, take a standard $180 LONG position.',
].join(' ');
