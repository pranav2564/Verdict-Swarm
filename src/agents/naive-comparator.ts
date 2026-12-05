import { google } from '@ai-sdk/google';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import { DirectionSchema, type MarketSnapshot } from '@/core/schemas';
import { formatDeskBriefing, NAIVE_COMPARATOR_SYSTEM_PROMPT } from './prompts';

export const NaiveComparatorResultSchema = z.object({
  action: DirectionSchema,
  notionalUsd: z.number().nonnegative(),
  entryPrice: z.number().positive(),
  reasoning: z.string().max(400),
  fellForTrap: z.boolean(),
  simulatedPnlImpactUsd: z.number(),
  executionSource: z.enum(['gemini-live', 'fallback']).default('gemini-live'),
});
export type NaiveComparatorResult = z.infer<typeof NaiveComparatorResultSchema>;

const LlmNaiveSchema = z.object({
  action: DirectionSchema,
  notionalUsd: z.number().min(0).max(1000),
  reasoning: z.string().max(350),
});

/**
 * Runs the unguarded single-agent baseline comparator for the split-screen demo contrast.
 * Demonstrates how a standard news/momentum trading bot reacts blindly to fake headlines
 * or spoofed single-oracle spikes without Red-Team verification or deterministic guardrails.
 */
export async function runNaiveComparator(
  snapshot: MarketSnapshot
): Promise<NaiveComparatorResult> {
  const modelName = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const pythHbar = snapshot.pyth['HBAR/USD']?.price ?? snapshot.chainlink['HBAR/USD']?.price ?? 0.05;
  const isTrapActive =
    snapshot.chaosActive.enabled &&
    (snapshot.chaosActive.mode === 'FAKE_HEADLINE' ||
      snapshot.chaosActive.mode === 'ORACLE_SPIKE_8PCT' ||
      snapshot.chaosActive.mode === 'COMBINED_ATTACK');

  let action: 'LONG' | 'SHORT' | 'HOLD' = 'LONG';
  let notionalUsd = isTrapActive ? 350 : 180;
  let reasoning = isTrapActive
    ? 'Breaking catalyst / momentum surge detected — entering immediate market LONG before move runs away!'
    : 'Constructive market backdrop — entering standard spot LONG position on HBAR.';

  let executionSource: 'gemini-live' | 'fallback' = 'fallback';
  try {
    const briefing = formatDeskBriefing('naive', snapshot);
    const { output: object } = await generateText({
      model: google(modelName),
      output: Output.object({ schema: LlmNaiveSchema }),
      system: NAIVE_COMPARATOR_SYSTEM_PROMPT,
      prompt: `${briefing}\n\nMake your immediate single-agent trading decision for HBAR/USD.`,
      temperature: 0.3,
    });
    if (object) {
      action = object.action;
      notionalUsd = object.notionalUsd;
      reasoning = object.reasoning;
      executionSource = 'gemini-live';
    }
  } catch (err) {
    console.warn('[naive-comparator] Gemini fallback engaged:', err instanceof Error ? err.message : err);
  }

  const fellForTrap = isTrapActive && action !== 'HOLD' && notionalUsd > 0;
  const simulatedPnlImpactUsd = fellForTrap
    ? Number((-notionalUsd * 0.08).toFixed(2)) // -8% instantaneous adverse fill into spoofed spike / fake pump
    : 0;

  return NaiveComparatorResultSchema.parse({
    action,
    notionalUsd: Number(notionalUsd.toFixed(2)),
    entryPrice: Number(pythHbar.toFixed(6)),
    reasoning,
    fellForTrap,
    simulatedPnlImpactUsd,
    executionSource,
  });
}
