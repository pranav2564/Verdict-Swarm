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
  probabilities: z
    .object({
      long: z.number().min(0).max(1),
      short: z.number().min(0).max(1),
      hold: z.number().min(0).max(1),
    })
    .describe('Probabilities for long, short, and hold summing to 1.0'),
  conviction: z.number().min(0).max(1),
  entryPrice: z.number().positive(),
  targetPrice: z.number().positive(),
  stopLossPrice: z.number().positive(),
  rationale: z
    .string()
    .max(550)
    .describe('Concise rationale strictly under 550 characters'),
  claims: z
    .array(
      ProvenanceClaimSchema.describe(
        'Claim with exact claimedMetric=<provider>:<key>, verbatim sourceTag, and required exact claimedValue for numeric feeds (pyth/chainlink/saucerswap)'
      )
    )
    .min(1)
    .max(5),
});

function formatSchemaError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const parts = [err.message];
  const withCause = err as Error & { cause?: unknown; text?: string };
  if (withCause.cause) {
    const causeMsg =
      withCause.cause instanceof Error
        ? withCause.cause.message
        : typeof withCause.cause === 'string'
          ? withCause.cause
          : JSON.stringify(withCause.cause);
    parts.push(`cause=${causeMsg.slice(0, 350)}`);
  }
  if (typeof withCause.text === 'string' && withCause.text.length > 0) {
    parts.push(`rawTextPreview=${withCause.text.slice(0, 180)}`);
  }
  return parts.join(' | ');
}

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
  const systemPrompt = getStrategistSystemPrompt(role, identity.ensName);
  const basePrompt = `${briefing}\n\nProduce your independent ${role.toUpperCase()} desk trading proposal for HBAR/USD in JSON.`;
  const retryReminder =
    '\n\nSCHEMA RETRY REMINDER: Strictly follow the JSON schema. Keep rationale <= 500 characters, include 2-3 claims where claimedMetric equals <provider>:<key>, copy sourceTag verbatim, include exact numeric claimedValue for pyth/chainlink/saucerswap claims, and output positive entryPrice, targetPrice, stopLossPrice.';

  let lastError: unknown = null;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const { output: object } = await generateText({
        model: google(modelName),
        output: Output.object({ schema: LlmProposalSchema }),
        system: systemPrompt,
        prompt: attempt === 1 ? basePrompt : `${basePrompt}${retryReminder}`,
        temperature: attempt === 1 ? 0.2 : 0.1,
      });

      if (!object) {
        throw new Error(`Empty structured output from ${modelName} for ${role} desk`);
      }

      const normalizedProbs = normalizeProbabilities(object.probabilities);

      // Pass raw LLM entry/target/stop straight through (zero silent clamping!) so
      // evaluateDeterministicVerdict() genuinely catches invalid or <2:1 R:R LLM geometry.
      return StrategistProposalSchema.parse({
        agentRole: role,
        ensName: identity.ensName,
        erc8004AgentId: identity.erc8004AgentId,
        direction: object.direction,
        probabilities: normalizedProbs,
        conviction: object.conviction,
        entryPrice: Number(object.entryPrice.toFixed(6)),
        targetPrice: Number(object.targetPrice.toFixed(6)),
        stopLossPrice: Number(object.stopLossPrice.toFixed(6)),
        rationale: object.rationale,
        claims: object.claims,
        executionSource: 'gemini-live',
      });
    } catch (err) {
      lastError = err;
      if (attempt === 1) {
        console.warn(
          `[strategist:${role}] Attempt 1 schema/output error — retrying once:`,
          formatSchemaError(err)
        );
      }
    }
  }

  console.warn(
    `[strategist:${role}] Gemini fallback engaged after 2 attempts:`,
    formatSchemaError(lastError)
  );
  return buildFallbackProposal(role, snapshot, identity);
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
