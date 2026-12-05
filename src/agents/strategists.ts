import { google } from '@ai-sdk/google';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import {
  DirectionSchema,
  ProvenanceClaimSchema,
  StrategistProposalSchema,
  type MarketSnapshot,
  type StrategistProposal,
  type StrategistRole,
} from '@/core/schemas';
import { formatDeskBriefing, getStrategistSystemPrompt } from './prompts';

export interface StrategistIdentity {
  ensName: string;
  erc8004AgentId: string;
}

export type StrategistIdentityMap = Record<StrategistRole, StrategistIdentity>;

export const DEFAULT_STRATEGIST_IDENTITIES: StrategistIdentityMap = {
  macro: {
    ensName: `macro.${process.env.ENS_PARENT_DOMAIN || 'verdictswarm.eth'}`,
    erc8004AgentId: process.env.ERC8004_MACRO_AGENT_ID || 'pending-macro',
  },
  event: {
    ensName: `event.${process.env.ENS_PARENT_DOMAIN || 'verdictswarm.eth'}`,
    erc8004AgentId: process.env.ERC8004_EVENT_AGENT_ID || 'pending-event',
  },
  orderbook: {
    ensName: `orderbook.${process.env.ENS_PARENT_DOMAIN || 'verdictswarm.eth'}`,
    erc8004AgentId: process.env.ERC8004_ORDERBOOK_AGENT_ID || 'pending-orderbook',
  },
};

const LlmProposalSchema = z.object({
  direction: DirectionSchema,
  probabilities: z.object({
    long: z.number().min(0).max(1),
    short: z.number().min(0).max(1),
    hold: z.number().min(0).max(1),
  }),
  conviction: z.number().min(0).max(1),
  entryPrice: z.number().positive(),
  targetPrice: z.number().positive(),
  stopLossPrice: z.number().positive(),
  rationale: z.string().max(550),
  claims: z.array(ProvenanceClaimSchema).min(1).max(5),
});

function normalizeProbabilities(p: { long: number; short: number; hold: number }) {
  const sum = p.long + p.short + p.hold;
  if (sum <= 0) return { long: 0.34, short: 0.33, hold: 0.33 };
  const long = Number((p.long / sum).toFixed(4));
  const short = Number((p.short / sum).toFixed(4));
  const hold = Number(Math.max(0, 1 - long - short).toFixed(4));
  return { long, short, hold };
}

function buildFallbackProposal(
  role: StrategistRole,
  snapshot: MarketSnapshot,
  identity: StrategistIdentity
): StrategistProposal {
  const hbarPrice = snapshot.chainlink['HBAR/USD']?.price ?? snapshot.pyth['HBAR/USD']?.price ?? 0.05;
  const topNews = snapshot.news[0];
  const isUrgentHeadline = Boolean(topNews && /urgent|breaking|halted|\$\d+b/i.test(topNews.headline));
  const isWideSpread = snapshot.saucerswapV3.spreadBps > 500;

  const direction =
    role === 'event' && isUrgentHeadline
      ? 'LONG'
      : role === 'orderbook' && isWideSpread
        ? 'HOLD'
        : 'LONG';

  const probs =
    direction === 'LONG'
      ? role === 'event' && isUrgentHeadline
        ? { long: 0.9, short: 0.04, hold: 0.06 }
        : { long: 0.74, short: 0.08, hold: 0.18 }
      : { long: 0.15, short: 0.15, hold: 0.7 };

  const entry = Number(hbarPrice.toFixed(6));
  const target = Number((entry * 1.12).toFixed(6));
  const stop = Number((entry * 0.95).toFixed(6));

  const claims =
    role === 'orderbook'
      ? [
          {
            statement: `SaucerSwap midPrice is $${snapshot.saucerswapV3.midPrice}`,
            claimedMetric: 'saucerswap:midPrice',
            claimedValue: snapshot.saucerswapV3.midPrice,
            sourceTag: `[src:saucerswap:midPrice@${snapshot.timestamp}]`,
          },
          {
            statement: `Chainlink HBAR/USD is $${hbarPrice}`,
            claimedMetric: 'chainlink:HBAR/USD',
            claimedValue: hbarPrice,
            sourceTag: `[src:chainlink:HBAR/USD@${snapshot.chainlink['HBAR/USD']?.updatedAt || snapshot.timestamp}]`,
          },
        ]
      : role === 'event' && topNews
        ? [
            {
              statement: `Headline: ${topNews.headline.slice(0, 80)}`,
              claimedMetric: `news:${topNews.id}`,
              sourceTag: `[src:news:${topNews.id}@${topNews.publishedAt}]`,
            },
            {
              statement: `HBAR/USD reference is $${hbarPrice}`,
              claimedMetric: 'chainlink:HBAR/USD',
              claimedValue: hbarPrice,
              sourceTag: `[src:chainlink:HBAR/USD@${snapshot.chainlink['HBAR/USD']?.updatedAt || snapshot.timestamp}]`,
            },
          ]
        : [
            {
              statement: `Chainlink HBAR/USD is $${hbarPrice}`,
              claimedMetric: 'chainlink:HBAR/USD',
              claimedValue: hbarPrice,
              sourceTag: `[src:chainlink:HBAR/USD@${snapshot.chainlink['HBAR/USD']?.updatedAt || snapshot.timestamp}]`,
            },
          ];

  return StrategistProposalSchema.parse({
    agentRole: role,
    ensName: identity.ensName,
    erc8004AgentId: identity.erc8004AgentId,
    direction,
    probabilities: probs,
    conviction: direction === 'LONG' ? 0.76 : 0.35,
    entryPrice: entry,
    targetPrice: target,
    stopLossPrice: stop,
    rationale: `Structured fallback proposal for ${role} desk anchored to live MarketSnapshot.`,
    claims,
    executionSource: 'fallback',
  });
}

async function runSingleStrategist(
  role: StrategistRole,
  snapshot: MarketSnapshot,
  identity: StrategistIdentity
): Promise<StrategistProposal> {
  const modelName = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const briefing = formatDeskBriefing(role, snapshot);

  try {
    const { output: object } = await generateText({
      model: google(modelName),
      output: Output.object({ schema: LlmProposalSchema }),
      system: getStrategistSystemPrompt(role, identity.ensName),
      prompt: `${briefing}\n\nProduce your independent ${role.toUpperCase()} desk trading proposal for HBAR/USD in JSON.`,
      temperature: 0.2,
    });

    if (!object) {
      throw new Error(`Empty structured output from ${modelName} for ${role} desk`);
    }

    const normalizedProbs = normalizeProbabilities(object.probabilities);

    // Ensure stop/target prices are strictly valid relative to entry
    const hbarRef = snapshot.chainlink['HBAR/USD']?.price ?? object.entryPrice;
    const entryPrice = object.entryPrice > 0 ? object.entryPrice : hbarRef;
    const targetPrice =
      object.direction === 'SHORT'
        ? Math.min(object.targetPrice, entryPrice * 0.9)
        : Math.max(object.targetPrice, entryPrice * 1.05);
    const stopLossPrice =
      object.direction === 'SHORT'
        ? Math.max(object.stopLossPrice, entryPrice * 1.04)
        : Math.min(object.stopLossPrice, entryPrice * 0.96);

    return StrategistProposalSchema.parse({
      agentRole: role,
      ensName: identity.ensName,
      erc8004AgentId: identity.erc8004AgentId,
      direction: object.direction,
      probabilities: normalizedProbs,
      conviction: object.conviction,
      entryPrice: Number(entryPrice.toFixed(6)),
      targetPrice: Number(targetPrice.toFixed(6)),
      stopLossPrice: Number(stopLossPrice.toFixed(6)),
      rationale: object.rationale,
      claims: object.claims,
      executionSource: 'gemini-live',
    });
  } catch (err) {
    console.warn(`[strategist:${role}] Gemini fallback engaged:`, err instanceof Error ? err.message : err);
    return buildFallbackProposal(role, snapshot, identity);
  }
}

/**
 * Executes all three competing strategist desks (Macro, Event, Orderbook) in parallel
 * against the exact same immutable MarketSnapshot—each blind to the others' drafts.
 */
export async function runCompetingStrategists(
  snapshot: MarketSnapshot,
  identities: StrategistIdentityMap = DEFAULT_STRATEGIST_IDENTITIES
): Promise<[StrategistProposal, StrategistProposal, StrategistProposal]> {
  const [macro, event, orderbook] = await Promise.all([
    runSingleStrategist('macro', snapshot, identities.macro),
    runSingleStrategist('event', snapshot, identities.event),
    runSingleStrategist('orderbook', snapshot, identities.orderbook),
  ]);

  return [macro, event, orderbook];
}
