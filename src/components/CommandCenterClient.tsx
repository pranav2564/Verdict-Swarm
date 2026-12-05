'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AuditApiResponse,
  ChaosMode,
  CycleExecutionResultView,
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
import { BottomWorkspace } from './BottomWorkspace';
import { DecisionDeck } from './DecisionDeck';
import { MarketFeedsDrawer } from './MarketFeedsDrawer';
import { NaiveBotPanel } from './NaiveBotPanel';
import { ProvenanceInspectorModal } from './ProvenanceInspectorModal';
import { ScenarioControlBand } from './ScenarioControlBand';
import { TopHeader } from './TopHeader';

type SixStageTuple = [
  PipelineStageState,
  PipelineStageState,
  PipelineStageState,
  PipelineStageState,
  PipelineStageState,
  PipelineStageState,
];

const IDLE_STAGES: SixStageTuple = ['idle', 'idle', 'idle', 'idle', 'idle', 'idle'];

function buildProgressStages(activeIndex: number): SixStageTuple {
  return [0, 1, 2, 3, 4, 5].map((i) => {
    if (i < activeIndex) return 'done';
    if (i === activeIndex) return 'active';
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
  const [elapsedSec, setElapsedSec] = useState(0);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('hitl');
  const [feedsDrawerOpen, setFeedsDrawerOpen] = useState(false);
  const [provenanceInspection, setProvenanceInspection] = useState<{
    role: StrategistRole;
    result: ProvenanceInspectionResult;
  } | null>(null);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      const res = await fetch('/api/audit?limit=25', { cache: 'no-store' });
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

  const handleRunScenario = useCallback(
    async (
      scenario: Exclude<ScenarioKey, 'EAC'>,
      payload: {
        chaosMode: ChaosMode;
        injectedHeadline?: string;
        oracleSpikePercent?: number;
      }
    ) => {
      setActiveScenario(scenario);
      setShowingEacHighlight(false);
      setIsRunningCycle(true);
      setElapsedSec(0);
      setStageStates(buildProgressStages(0));

      const startedAtMs = Date.now();
      const stageTimer = setInterval(() => {
        const sec = (Date.now() - startedAtMs) / 1000;
        setElapsedSec(sec);
        // Smooth granular stage progression while live server pipeline runs
        let idx = 0;
        if (sec >= 9.5) idx = 5;
        else if (sec >= 7.2) idx = 4;
        else if (sec >= 5.0) idx = 3;
        else if (sec >= 2.2) idx = 2;
        else if (sec >= 0.9) idx = 1;
        setStageStates(buildProgressStages(idx));
      }, 150);

      try {
        const res = await fetch('/api/cycle/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = (await res.json()) as CycleRunApiResponse;

        if (!res.ok || !data.ok || !data.result) {
          throw new Error(data.error || `Cycle failed (HTTP ${res.status})`);
        }

        const result = data.result;
        setLatestCycle(result);
        setCycleHistory((prev) => [result, ...prev]);
        setSnapshot(result.snapshot);
        setTelemetry({
          oracleDivergencePct: result.verdict.oracleDivergencePct,
          oracleCheckPassed: result.redTeam.oracleCheckPassed,
          comparedPrices: {
            pyth: result.snapshot.pyth['HBAR/USD']?.price,
            chainlink: result.snapshot.chainlink['HBAR/USD']?.price,
            saucerswapV3: result.snapshot.saucerswapV3.midPrice,
          },
          realizedVolatility: result.verdict.realizedVolatility,
        });

        const finalStage: 'active' | 'alert' | 'escalate' =
          result.verdict.verdict === 'APPROVE_AUTONOMOUS'
            ? 'active'
            : result.verdict.verdict === 'ESCALATE_HITL'
              ? 'escalate'
              : 'alert';
        setStageStates(buildFinalStages(finalStage));

        if (result.hitlEscalation?.record) {
          const newRec = result.hitlEscalation.record;
          setHitlQueue((prev) => [
            newRec,
            ...prev.filter((r) => r.scheduleId !== newRec.scheduleId),
          ]);
          setActiveTab('hitl');
        }

        showToast(
          `Cycle ${result.cycleId}: ${result.verdict.verdict} (${result.llmTelemetry.liveGeminiCount}/4 live Gemini)`
        );

        // Refresh Mirror Node HCS stream & ERC-8004 reputation after live write
        void fetchAudit();
      } catch (err) {
        setStageStates(buildFinalStages('alert'));
        showToast(
          `Cycle error: ${err instanceof Error ? err.message : 'Unknown error'}`
        );
      } finally {
        clearInterval(stageTimer);
        setIsRunningCycle(false);
      }
    },
    [fetchAudit, showToast]
  );

  const handleRunEacRevert = useCallback(async () => {
    setActiveScenario('EAC');
    setIsRunningEac(true);
    setElapsedSec(0);
    setStageStates(['active', 'idle', 'idle', 'idle', 'idle', 'idle']);

    const startedAtMs = Date.now();
    const timer = setInterval(() => {
      setElapsedSec((Date.now() - startedAtMs) / 1000);
    }, 150);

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
      showToast(
        `Sepolia EAC Revert confirmed: ${data.proof.decodedErrorName} — Cap unchanged ($${data.proof.currentMaxNotionalAfter})`
      );
      void fetchEns(true);
    } catch (err) {
      setStageStates(['alert', 'idle', 'idle', 'idle', 'idle', 'idle']);
      showToast(
        `EAC revert test failed: ${err instanceof Error ? err.message : 'Unknown error'}`
      );
    } finally {
      clearInterval(timer);
      setIsRunningEac(false);
    }
  }, [fetchEns, showToast]);

  const handleApproveHitl = useCallback(
    async (scheduleId: string) => {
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
      }
    },
    [fetchAudit, showToast]
  );

  const handleRejectHitl = useCallback(
    async (scheduleId: string) => {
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

  const handleJumpToGovernance = useCallback(() => {
    setActiveTab('security');
    document
      .getElementById('bottom-workspace')
      ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, []);

  return (
    <div id="top">
      <TopHeader
        snapshot={latestCycle?.snapshot ?? snapshot}
        telemetry={telemetry}
        ensDirectory={ensDirectory}
        ensLoading={ensLoading}
        onJumpToGovernance={handleJumpToGovernance}
        onOpenMarketFeeds={() => setFeedsDrawerOpen(true)}
      />

      <main className="workspace">
        <ScenarioControlBand
          activeScenario={activeScenario}
          isRunningCycle={isRunningCycle}
          isRunningEac={isRunningEac}
          stageStates={stageStates}
          elapsedSec={elapsedSec}
          onRunScenario={handleRunScenario}
          onRunEacRevert={handleRunEacRevert}
        />

        <section
          className="battleground"
          aria-label="Naive Single-Agent Bot vs Verdict Swarm Battleground"
        >
          <NaiveBotPanel
            cycle={latestCycle}
            snapshot={latestCycle?.snapshot ?? snapshot}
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
          onApproveHitl={handleApproveHitl}
          onRejectHitl={handleRejectHitl}
          auditData={auditData}
          auditLoading={auditLoading}
          onRefreshAudit={() => void fetchAudit()}
          ensDirectory={ensDirectory}
          ensLoading={ensLoading}
          onRefreshEnsFresh={() => void fetchEns(true)}
          eacProof={eacProof}
          isRunningEac={isRunningEac}
          onRunEacRevert={handleRunEacRevert}
        />
      </main>

      <MarketFeedsDrawer
        open={feedsDrawerOpen}
        onClose={() => setFeedsDrawerOpen(false)}
        snapshot={latestCycle?.snapshot ?? snapshot}
        telemetry={telemetry}
        loading={perceptionLoading}
        onRefreshPerception={() => void fetchPerception()}
      />

      <ProvenanceInspectorModal
        inspection={provenanceInspection}
        onClose={() => setProvenanceInspection(null)}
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
