import { NextRequest } from 'next/server';
import { z } from 'zod';
import { ChaosModeSchema } from '@/core/schemas';
import { runVerdictCycle, type CycleProgressEvent } from '@/orchestrator/run-cycle';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const RunCycleRequestSchema = z.object({
  chaosMode: ChaosModeSchema.default('NONE'),
  injectedHeadline: z.string().max(300).optional(),
  oracleSpikePercent: z.number().min(0).max(100).optional(),
  drawdownBudgetUsd: z.number().positive().max(10_000).optional(),
});

function formatSseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Real-time Server-Sent Events (SSE) execution stream for the 6-stage Verdict Swarm pipeline.
 * Routes through the exact same `runVerdictCycle` -> `DeterministicHub` -> HAK v4 `AbstractPolicy`
 * path as `POST /api/cycle/run` (AGENTS.md Hard Invariant #2).
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.json().catch(() => ({}));
  const parsed = RunCycleRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error: 'Invalid cycle request payload',
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const push = (event: string, payload: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(formatSseFrame(event, payload)));
        } catch {
          closed = true;
        }
      };

      try {
        const result = await runVerdictCycle({
          chaosMode: parsed.data.chaosMode,
          injectedHeadline: parsed.data.injectedHeadline,
          oracleSpikePercent: parsed.data.oracleSpikePercent,
          drawdownBudgetUsd: parsed.data.drawdownBudgetUsd,
          onProgress: (ev: CycleProgressEvent) => {
            push('stage', ev);
          },
        });
        push('complete', { ok: true, result });
      } catch (error) {
        push('error', {
          ok: false,
          error:
            error instanceof Error ? error.message : 'Verdict Swarm SSE cycle execution failed',
        });
      } finally {
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
