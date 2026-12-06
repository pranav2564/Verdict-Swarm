'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AuditApiResponse,
  ChaosMode,
  CycleExecutionResultView,
  CycleProgressEventView,
  CycleRunApiResponse,
  EacRevertApiResponse,
  EacRevertProof,
  EnsResolveApiResponse,
  EnsSwarmDirectory,
  HitlApproveApiResponse,
  HitlRejectApiResponse,
  MarketSnapshot,
  PendingHitlRecordView,
  PerceptionApiResponse,
  PerceptionTelemetry,
  PipelineStageState,
  ProvenanceClaim,
  ProvenanceInspectionResult,
  ScenarioKey,
  StrategistRole,
  WorkspaceTab,
} from '@/lib/dashboard-types';
import {
  computeSessionScoreboard,
  inspectClaimProvenance,
} from '@/lib/dashboard-helpers';
import {
  buildNextActionCue,
  computeMissionProgress,
  parseDeepLinkScenario,
} from '@/lib/guide-content';
import { BottomWorkspace } from './BottomWorkspace';
import { DecisionDeck } from './DecisionDeck';
import { MarketFeedsDrawer } from './MarketFeedsDrawer';
import { NaiveBotPanel } from './NaiveBotPanel';
import { ProvenanceInspectorModal } from './ProvenanceInspectorModal';
import { ScenarioControlBand } from './ScenarioControlBand';
import { TopHeader } from './TopHeader';

const SpotlightTour = dynamic(
  () => import('./SpotlightTour').then((m) => m.SpotlightTour),
  { ssr: false }
);

type SixStageTuple = [
  PipelineStageState,
  PipelineStageState,
  PipelineStageState,
  PipelineStageState,
  PipelineStageState,
  PipelineStageState,
];

const IDLE_STAGES: SixStageTuple = ['idle', 'idle', 'idle', 'idle', 'idle', 'idle'];
const AUTO_RUN_INTERVAL_SEC = 60;

function buildProgressStages(activeIndex: number, completed = false): SixStageTuple {
  return [0, 1, 2, 3, 4, 5].map((i) => {
    if (i < activeIndex) return 'done';
    if (i === activeIndex) return completed ? 'done' : 'active';
    return 'idle';
  }) as SixStageTuple;
}

function buildFinalStages(finalState: 'active' | 'alert' | 'escalate'): SixStageTuple {
  return ['done', 'done', 'done', 'done', 'done', finalState];
}

export function CommandCenterClient() {
  const [snapshot, setSnapshot] = useState<MarketSnapshot | null>(null);
  const [telemetry, setTelemetry] = useState<PerceptionTelemetry | null>(null);
  const [perceptionLoading, setPerceptionLoading] = useState(true);

  const [ensDirectory, setEnsDirectory] = useState<EnsSwarmDirectory | null>(null);
  const [ensLoading, setEnsLoading] = useState(true);

  const [auditData, setAuditData] = useState<AuditApiResponse | null>(null);
  const [auditLoading, setAuditLoading] = useState(true);

  const [hitlQueue, setHitlQueue] = useState<PendingHitlRecordView[]>([]);
  const [hitlBusyScheduleId, setHitlBusyScheduleId] = useState<string | null>(null);

  const [activeScenario, setActiveScenario] = useState<ScenarioKey | null>(null);
  const [latestCycle, setLatestCycle] = useState<CycleExecutionResultView | null>(null);
  const [cycleHistory, setCycleHistory] = useState<CycleExecutionResultView[]>([]);
  const [isRunningCycle, setIsRunningCycle] = useState(false);

  const [eacProof, setEacProof] = useState<EacRevertProof | null>(null);
  const [isRunningEac, setIsRunningEac] = useState(false);
  const [showingEacHighlight, setShowingEacHighlight] = useState(false);

  const [stageStates, setStageStates] = useState<SixStageTuple>(IDLE_STAGES);
  const [stageDetail, setStageDetail] = useState<string | null>(null);
  const [runStartedAtMs, setRunStartedAtMs] = useState<number | null>(null);
  const [lastDurationSec, setLastDurationSec] = useState(0);

  const [autoRunEnabled, setAutoRunEnabled] = useState(false);
  const [autoRunCountdownSec, setAutoRunCountdownSec] = useState(AUTO_RUN_INTERVAL_SEC);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('hitl');
  const [feedsDrawerOpen, setFeedsDrawerOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [provenanceInspection, setProvenanceInspection] = useState<{
    role: StrategistRole;
    result: ProvenanceInspectionResult;
  } | null>(null);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Synchronous re-entrancy lock so rapid double-clicks or cross-button clicks
  // within the same React commit frame can never launch concurrent on-chain writes.
  const actionInFlightRef = useRef(false);
  const deepLinkHandledRef = useRef(false);

  const showToast = useCallback((message: string) => {
    setToastMsg(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMsg(null);
    }, 4000);
  }, []);

  const fetchPerception = useCallback(async () => {
    setPerceptionLoading(true);
    try {
      const res = await fetch('/api/perception', { cache: 'no-store' });
      const data = (await res.json()) as PerceptionApiResponse;
      if (data.ok && data.snapshot && data.telemetry) {
        setSnapshot(data.snapshot);
        setTelemetry(data.telemetry);
      } else if (data.error) {
        showToast(`Perception error: ${data.error}`);
      }
    } catch (err) {
      showToast(
        `Perception fetch failed: ${err instanceof Error ? err.message : 'Network error'}`
      );
    } finally {
      setPerceptionLoading(false);
    }
  }, [showToast]);

  const fetchEns = useCallback(
    async (fresh = true) => {
      setEnsLoading(true);
      try {
        const res = await fetch(`/api/ens/resolve?fresh=${fresh ? '1' : '0'}`, {
          cache: 'no-store',
        });
        const data = (await res.json()) as EnsResolveApiResponse;
        if (data.ok && data.directory) {
          setEnsDirectory(data.directory);
        } else if (data.error) {
          showToast(`Sepolia ENSv2 error: ${data.error}`);
        }
      } catch (err) {
        showToast(
          `Sepolia ENSv2 fetch failed: ${err instanceof Error ? err.message : 'Network error'}`
        );
      } finally {
        setEnsLoading(false);
      }
    },
    [showToast]
  );

  const fetchAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      const res = await fetch('/api/audit?limit=100', { cache: 'no-store' });
      const data = (await res.json()) as AuditApiResponse;
      if (data.ok) {
        setAuditData(data);
        if (Array.isArray(data.hitlQueue)) {
          setHitlQueue(data.hitlQueue);
        }
      } else if (data.error) {
        showToast(`Mirror Node audit error: ${data.error}`);
      }
    } catch (err) {
      showToast(
        `Audit fetch failed: ${err instanceof Error ? err.message : 'Network error'}`
      );
    } finally {
      setAuditLoading(false);
    }
  }, [showToast]);

  // Parallel initial hydration (zero waterfalls)
  useEffect(() => {
    void Promise.allSettled([fetchPerception(), fetchEns(true), fetchAudit()]);
  }, [fetchPerception, fetchEns, fetchAudit]);

  // Close drawers cleanly on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFeedsDrawerOpen(false);
        setTourOpen(false);
        setProvenanceInspection(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Cleanup toast timeout
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const scoreboard = useMemo(
    () => computeSessionScoreboard(cycleHistory),
    [cycleHistory]
  );

  const missionProgress = useMemo(
    () => computeMissionProgress(cycleHistory, hitlQueue, eacProof),
    [cycleHistory, hitlQueue, eacProof]
  );

  const nextActionCue = useMemo(
    () =>
      buildNextActionCue({
        latestCycle,
        activeScenario,
        hitlQueue,
        eacProof,
        showingEacHighlight,
      }),
    [latestCycle, activeScenario, hitlQueue, eacProof, showingEacHighlight]
  );

  const handleRunScenario = useCallback(
    async (
      scenario: Exclude<ScenarioKey, 'EAC'>,
      payload: {
        chaosMode: ChaosMode;
        injectedHeadline?: string;
        oracleSpikePercent?: number;
      },
      options?: { fromAutoRun?: boolean }
    ) => {
      if (actionInFlightRef.current) {
        return;
      }
      actionInFlightRef.current = true;

      if (!options?.fromAutoRun) {
        if (scenario !== 'A') {
          setAutoRunEnabled(false);
        } else {
          // Give armed Auto-Run a fresh 60s window after a manual Scenario A run
          setAutoRunCountdownSec(AUTO_RUN_INTERVAL_SEC);
        }
      }

      setActiveScenario(scenario);
      setShowingEacHighlight(false);
      setIsRunningCycle(true);
      const startedAtMs = Date.now();
      setRunStartedAtMs(startedAtMs);
      setLastDurationSec(0);
      setStageStates(buildProgressStages(0, false));
      setStageDetail('Opening live SSE pipeline stream…');

      let lastStageIndexSeen = -1;
      let sseStreamStarted = false;

      try {
        let result: CycleExecutionResultView | null = null;

        const streamRes = await fetch('/api/cycle/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const contentType = streamRes.headers.get('content-type') ?? '';
        if (streamRes.ok && streamRes.body && contentType.includes('text/event-stream')) {
          sseStreamStarted = true;
          const reader = streamRes.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let buffer = '';

          const processSseFrame = (rawFrame: string) => {
            if (!rawFrame.trim()) return;
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of rawFrame.split('\n')) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }

            const dataStr = dataLines.join('\n');
            if (!dataStr) return;

            if (eventName === 'stage') {
              try {
                const ev = JSON.parse(dataStr) as CycleProgressEventView;
                if (typeof ev.stageIndex === 'number') {
                  lastStageIndexSeen = Math.max(lastStageIndexSeen, ev.stageIndex);
                  setStageStates(buildProgressStages(ev.stageIndex, ev.status === 'completed'));
                }
                if (ev.detail) setStageDetail(ev.detail);
              } catch {
                // Ignore malformed intermediate stage frame
              }
            } else if (eventName === 'complete') {
              const donePayload = JSON.parse(dataStr) as CycleRunApiResponse;
              if (donePayload.ok && donePayload.result) {
                result = donePayload.result;
              } else {
                throw new Error(donePayload.error || 'Cycle stream completed without result');
              }
            } else if (eventName === 'error') {
              let errMessage = 'SSE cycle stream failed';
              try {
                const errPayload = JSON.parse(dataStr) as { error?: string };
                if (errPayload.error) errMessage = errPayload.error;
              } catch {
                // Use default error message
              }
              throw new Error(errMessage);
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) {
              buffer += decoder.decode();
              if (buffer.trim()) {
                processSseFrame(buffer.replace(/\r\n/g, '\n'));
              }
              break;
            }
            buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

            let boundaryIdx = buffer.indexOf('\n\n');
            while (boundaryIdx !== -1) {
              const rawFrame = buffer.slice(0, boundaryIdx);
              buffer = buffer.slice(boundaryIdx + 2);
              processSseFrame(rawFrame);
              boundaryIdx = buffer.indexOf('\n\n');
            }
          }
        } else {
          // Graceful fallback to non-streaming POST /api/cycle/run
          setStageDetail('SSE unavailable — falling back to POST /api/cycle/run…');
          const fallbackRes = await fetch('/api/cycle/run', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = (await fallbackRes.json()) as CycleRunApiResponse;
          if (!fallbackRes.ok || !data.ok || !data.result) {
            throw new Error(data.error || `Cycle failed (HTTP ${fallbackRes.status})`);
          }
          result = data.result;
        }

        if (!result) {
          if (sseStreamStarted && lastStageIndexSeen >= 0) {
            // Do not blindly re-submit after stages started (avoids duplicate on-chain swaps);
            // refresh Mirror Node audit stream so any settled HCS/HITL proof surfaces immediately.
            void fetchAudit();
            throw new Error(
              `SSE stream ended early after stage ${lastStageIndexSeen + 1}/6 — refreshed Mirror Node ledger to verify settlement`
            );
          }
          throw new Error('Cycle completed without returning a verdict payload');
        }

        const finalResult: CycleExecutionResultView = result;

        setLatestCycle(finalResult);
        setCycleHistory((prev) => [finalResult, ...prev]);
        setSnapshot(finalResult.snapshot);
        setTelemetry({
          oracleDivergencePct: finalResult.verdict.oracleDivergencePct,
          oracleCheckPassed: finalResult.redTeam.oracleCheckPassed,
          comparedPrices: {
            pyth: finalResult.snapshot.pyth['HBAR/USD']?.price,
            chainlink: finalResult.snapshot.chainlink['HBAR/USD']?.price,
            saucerswapV3: finalResult.snapshot.saucerswapV3.midPrice,
          },
          realizedVolatility: finalResult.verdict.realizedVolatility,
        });

        const finalStage: 'active' | 'alert' | 'escalate' =
          finalResult.verdict.verdict === 'APPROVE_AUTONOMOUS'
            ? 'active'
            : finalResult.verdict.verdict === 'ESCALATE_HITL'
              ? 'escalate'
              : 'alert';
        setStageStates(buildFinalStages(finalStage));
        setStageDetail(
          `Completed ${finalResult.cycleId} · ${finalResult.verdict.verdict} (${finalResult.llmTelemetry.liveGeminiCount}/4 live Gemini)`
        );

        if (finalResult.hitlEscalation?.record) {
          const newRec = finalResult.hitlEscalation.record;
          setHitlQueue((prev) => [
            newRec,
            ...prev.filter((r) => r.scheduleId !== newRec.scheduleId),
          ]);
          setActiveTab('hitl');
        }

        showToast(
          `Cycle ${finalResult.cycleId}: ${finalResult.verdict.verdict} (${finalResult.llmTelemetry.liveGeminiCount}/4 live Gemini)`
        );

        // Refresh Mirror Node HCS stream & ERC-8004 reputation after live write
        void fetchAudit();
      } catch (err) {
        setStageStates(buildFinalStages('alert'));
        const msg = err instanceof Error ? err.message : 'Unknown error';
        setStageDetail(`Error: ${msg}`);
        if (options?.fromAutoRun) {
          setAutoRunEnabled(false);
        }
        if (sseStreamStarted && lastStageIndexSeen >= 0) {
          void fetchAudit();
        }
        showToast(`Cycle error: ${msg}`);
      } finally {
        setRunStartedAtMs(null);
        setLastDurationSec((Date.now() - startedAtMs) / 1000);
        setIsRunningCycle(false);
        actionInFlightRef.current = false;
      }
    },
    [fetchAudit, showToast]
  );

  const handleToggleAutoRun = useCallback(() => {
    const next = !autoRunEnabled;
    setAutoRunEnabled(next);
    if (next) {
      setAutoRunCountdownSec(AUTO_RUN_INTERVAL_SEC);
      showToast(
        'Auto-Run 60s armed — live Scenario A will execute every 60s via DeterministicHub + HAK v4 AbstractPolicy'
      );
    } else {
      showToast('Auto-Run 60s paused');
    }
  }, [autoRunEnabled, showToast]);

  // Non-overlapping 60s autonomous loop countdown (StrictMode-safe: single-shot setTimeout per tick)
  useEffect(() => {
    if (!autoRunEnabled || isRunningCycle || isRunningEac || hitlBusyScheduleId !== null) {
      return;
    }

    if (autoRunCountdownSec <= 0) {
      setAutoRunCountdownSec(AUTO_RUN_INTERVAL_SEC);
      void handleRunScenario('A', { chaosMode: 'NONE' }, { fromAutoRun: true });
      return;
    }

    const timer = setTimeout(() => {
      setAutoRunCountdownSec((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => clearTimeout(timer);
  }, [
    autoRunEnabled,
    autoRunCountdownSec,
    isRunningCycle,
    isRunningEac,
    hitlBusyScheduleId,
    handleRunScenario,
  ]);

  const handleRunEacRevert = useCallback(async () => {
    if (actionInFlightRef.current) {
      return;
    }
    actionInFlightRef.current = true;
    setAutoRunEnabled(false);
    setActiveScenario('EAC');
    setIsRunningEac(true);
    const startedAtMs = Date.now();
    setRunStartedAtMs(startedAtMs);
    setLastDurationSec(0);
    setStageStates(['active', 'idle', 'idle', 'idle', 'idle', 'idle']);
    setStageDetail('Testing live Sepolia ENSv2 EAC unauthorized risk.max_notional write…');

    try {
      const res = await fetch('/api/ens/test-eac-revert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attemptedMaxNotionalUsd: '50000' }),
      });
      const data = (await res.json()) as EacRevertApiResponse;
      if (!res.ok || !data.ok || !data.proof) {
        throw new Error(data.error || `EAC revert test failed (HTTP ${res.status})`);
      }

      setEacProof(data.proof);
      setShowingEacHighlight(true);
      setActiveTab('security');
      setStageStates(['alert', 'idle', 'idle', 'idle', 'idle', 'idle']);
      setStageDetail(
        `Sepolia EAC Revert confirmed: ${data.proof.decodedErrorName} — Cap unchanged ($${data.proof.currentMaxNotionalAfter})`
      );
      showToast(
        `Sepolia EAC Revert confirmed: ${data.proof.decodedErrorName} — Cap unchanged ($${data.proof.currentMaxNotionalAfter})`
      );
      void fetchEns(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      setStageStates(['alert', 'idle', 'idle', 'idle', 'idle', 'idle']);
      setStageDetail(`Sepolia EAC error: ${msg}`);
      showToast(`EAC revert test failed: ${msg}`);
    } finally {
      setRunStartedAtMs(null);
      setLastDurationSec((Date.now() - startedAtMs) / 1000);
      setIsRunningEac(false);
      actionInFlightRef.current = false;
    }
  }, [fetchEns, showToast]);

  const handleApproveHitl = useCallback(
    async (scheduleId: string) => {
      if (actionInFlightRef.current) {
        return;
      }
      actionInFlightRef.current = true;
      setHitlBusyScheduleId(scheduleId);
      try {
        const res = await fetch('/api/hitl/approve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scheduleId, executeSwapAfterSign: true }),
        });
        const data = (await res.json()) as HitlApproveApiResponse;
        if (!res.ok || !data.ok || !data.result?.approved) {
          throw new Error(
            data.result?.error || data.error || `Co-sign failed (HTTP ${res.status})`
          );
        }

        if (data.result.record) {
          const updated = data.result.record;
          setHitlQueue((prev) =>
            prev.map((r) => (r.scheduleId === updated.scheduleId ? updated : r))
          );
        }
        showToast(
          `Schedule ${scheduleId} co-signed on Hedera Testnet${
            data.result.swapResult?.transactionId
              ? ` · SaucerSwap V2 tx ${data.result.swapResult.transactionId}`
              : ''
          }`
        );
        void fetchAudit();
      } catch (err) {
        showToast(
          `HITL co-sign error: ${err instanceof Error ? err.message : 'Unknown error'}`
        );
      } finally {
        setHitlBusyScheduleId(null);
        actionInFlightRef.current = false;
      }
    },
    [fetchAudit, showToast]
  );

  const handleRejectHitl = useCallback(
    async (scheduleId: string) => {
      if (actionInFlightRef.current) {
        return;
      }
      actionInFlightRef.current = true;
      setHitlBusyScheduleId(scheduleId);
      try {
        const res = await fetch('/api/hitl/reject', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scheduleId,
            reason: 'Rejected by Risk Reviewer in Verdict Swarm Command Center',
          }),
        });
        const data = (await res.json()) as HitlRejectApiResponse;
        if (!res.ok || !data.ok || !data.result?.rejected) {
          throw new Error(
            data.result?.error || data.error || `Reject failed (HTTP ${res.status})`
          );
        }

        if (data.result.record) {
          const updated = data.result.record;
          setHitlQueue((prev) =>
            prev.map((r) => (r.scheduleId === updated.scheduleId ? updated : r))
          );
        }
        showToast(`Schedule ${scheduleId} deleted on-chain & logged to HCS`);
        void fetchAudit();
      } catch (err) {
        showToast(
          `HITL reject error: ${err instanceof Error ? err.message : 'Unknown error'}`
        );
      } finally {
        setHitlBusyScheduleId(null);
        actionInFlightRef.current = false;
      }
    },
    [fetchAudit, showToast]
  );

  const handleInspectClaim = useCallback(
    (claim: ProvenanceClaim, role: StrategistRole) => {
      const snap = latestCycle?.snapshot ?? snapshot;
      if (!snap) return;
      const result = inspectClaimProvenance(claim, snap);
      setProvenanceInspection({ role, result });
    },
    [latestCycle, snapshot]
  );

  const handleJumpToTab = useCallback((tab: WorkspaceTab) => {
    setActiveTab(tab);
    document
      .getElementById('bottom-workspace')
      ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, []);

  const handleJumpToGovernance = useCallback(() => {
    handleJumpToTab('security');
  }, [handleJumpToTab]);

  const handleOpenMarketFeeds = useCallback(() => setFeedsDrawerOpen(true), []);
  const handleCloseMarketFeeds = useCallback(() => setFeedsDrawerOpen(false), []);
  const handleStartTour = useCallback(() => setTourOpen(true), []);
  const handleCloseTour = useCallback(() => setTourOpen(false), []);
  const handleCloseProvenance = useCallback(() => setProvenanceInspection(null), []);
  const handleRefreshAudit = useCallback(() => {
    void fetchAudit();
  }, [fetchAudit]);
  const handleRefreshEnsFresh = useCallback(() => {
    void fetchEns(true);
  }, [fetchEns]);
  const handleRefreshPerception = useCallback(() => {
    void fetchPerception();
  }, [fetchPerception]);
  const handleLaunchLiveCycle = useCallback(() => {
    void handleRunScenario('A', { chaosMode: 'NONE' });
  }, [handleRunScenario]);

  const activeSnapshot = latestCycle?.snapshot ?? snapshot;
  const isBusyHitl = hitlBusyScheduleId !== null;
  const globalActionBusy = isRunningCycle || isRunningEac || isBusyHitl;

  // One-shot deep-link handoff from /how-it-works (`/?run=A|B1|B2|C|EAC` or `/?tour=1`)
  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const runTarget = parseDeepLinkScenario(params.get('run'));
    const wantTour = params.get('tour') === '1';

    if (!runTarget && !wantTour) return;
    deepLinkHandledRef.current = true;

    // Immediately clean URL so refreshing never re-submits an on-chain cycle
    window.history.replaceState(null, '', window.location.pathname);

    if (wantTour) {
      setTourOpen(true);
      return;
    }

    if (runTarget === 'A') {
      void handleRunScenario('A', { chaosMode: 'NONE' });
    } else if (runTarget === 'B1') {
      void handleRunScenario('B1', { chaosMode: 'FAKE_HEADLINE' });
    } else if (runTarget === 'B2') {
      void handleRunScenario('B2', { chaosMode: 'ORACLE_SPIKE_8PCT' });
    } else if (runTarget === 'C') {
      void handleRunScenario('C', { chaosMode: 'HIGH_VALUE_ESCALATION' });
    } else if (runTarget === 'EAC') {
      void handleRunEacRevert();
    }
  }, [handleRunScenario, handleRunEacRevert]);

  return (
    <div id="top">
      <TopHeader
        snapshot={activeSnapshot}
        telemetry={telemetry}
        ensDirectory={ensDirectory}
        ensLoading={ensLoading}
        onJumpToGovernance={handleJumpToGovernance}
        onOpenMarketFeeds={handleOpenMarketFeeds}
        onStartTour={handleStartTour}
      />

      <main className="workspace">
        <ScenarioControlBand
          activeScenario={activeScenario}
          isRunningCycle={isRunningCycle}
          isRunningEac={isRunningEac}
          isBusyHitl={isBusyHitl}
          stageStates={stageStates}
          runStartedAtMs={runStartedAtMs}
          lastDurationSec={lastDurationSec}
          stageDetail={stageDetail}
          autoRunEnabled={autoRunEnabled}
          autoRunCountdownSec={autoRunCountdownSec}
          missionProgress={missionProgress}
          nextActionCue={nextActionCue}
          onJumpToTab={handleJumpToTab}
          onStartTour={handleStartTour}
          onToggleAutoRun={handleToggleAutoRun}
          onRunScenario={handleRunScenario}
          onRunEacRevert={handleRunEacRevert}
        />

        <section
          className="battleground"
          aria-label="Naive Single-Agent Bot vs Verdict Swarm Battleground"
        >
          <NaiveBotPanel
            cycle={latestCycle}
            snapshot={activeSnapshot}
            scoreboard={scoreboard}
            eacProof={eacProof}
            showingEacHighlight={showingEacHighlight}
          />

          <DecisionDeck
            cycle={latestCycle}
            snapshot={snapshot}
            telemetry={telemetry}
            ensDirectory={ensDirectory}
            liveReputation={auditData?.reputation ?? null}
            onInspectClaim={handleInspectClaim}
          />
        </section>

        <BottomWorkspace
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          hitlQueue={hitlQueue}
          hitlBusyScheduleId={hitlBusyScheduleId}
          globalActionBusy={globalActionBusy}
          onApproveHitl={handleApproveHitl}
          onRejectHitl={handleRejectHitl}
          auditData={auditData}
          auditLoading={auditLoading}
          onRefreshAudit={handleRefreshAudit}
          ensDirectory={ensDirectory}
          ensLoading={ensLoading}
          onRefreshEnsFresh={handleRefreshEnsFresh}
          eacProof={eacProof}
          isRunningEac={isRunningEac}
          onRunEacRevert={handleRunEacRevert}
        />
      </main>

      <MarketFeedsDrawer
        open={feedsDrawerOpen}
        onClose={handleCloseMarketFeeds}
        snapshot={activeSnapshot}
        telemetry={telemetry}
        loading={perceptionLoading}
        onRefreshPerception={handleRefreshPerception}
      />

      {tourOpen ? (
        <SpotlightTour
          open={tourOpen}
          onClose={handleCloseTour}
          onLaunchLiveCycle={handleLaunchLiveCycle}
        />
      ) : null}

      <ProvenanceInspectorModal
        inspection={provenanceInspection}
        onClose={handleCloseProvenance}
      />

      <div
        className={`toast ${toastMsg ? 'show' : ''}`}
        role="status"
        aria-live="polite"
      >
        {toastMsg ?? ''}
      </div>
    </div>
  );
}
