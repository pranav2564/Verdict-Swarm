'use client';

import { memo, useEffect, useState } from 'react';
import { parseCustomChaosInput } from '@/lib/dashboard-helpers';
import type {
  ChaosMode,
  PipelineStageState,
  ScenarioKey,
  WorkspaceTab,
} from '@/lib/dashboard-types';
import {
  SCENARIO_BRIEFS,
  type MissionProgressSummary,
  type NextActionCue,
  type ScenarioPreviewKey,
} from '@/lib/guide-content';

interface ScenarioControlBandProps {
  activeScenario: ScenarioKey | null;
  isRunningCycle: boolean;
  isRunningEac: boolean;
  isBusyHitl: boolean;
  stageStates: [
    PipelineStageState,
    PipelineStageState,
    PipelineStageState,
    PipelineStageState,
    PipelineStageState,
    PipelineStageState,
  ];
  runStartedAtMs: number | null;
  lastDurationSec: number;
  stageDetail: string | null;
  autoRunEnabled: boolean;
  autoRunCountdownSec: number;
  missionProgress: MissionProgressSummary;
  nextActionCue: NextActionCue;
  onJumpToTab: (tab: WorkspaceTab) => void;
  onStartTour: () => void;
  onToggleAutoRun: () => void;
  onRunScenario: (
    scenario: Exclude<ScenarioKey, 'EAC'>,
    payload: {
      chaosMode: ChaosMode;
      injectedHeadline?: string;
      oracleSpikePercent?: number;
    }
  ) => void;
  onRunEacRevert: () => void;
}

/**
 * Isolated leaf clock so 200ms timer ticks never re-render ScenarioControlBand
 * or the surrounding Command Center tree during live SSE runs.
 */
function LiveElapsedClock({
  startedAtMs,
  suffix = 's',
  className,
}: {
  startedAtMs: number | null;
  suffix?: string;
  className?: string;
}) {
  const [elapsedSec, setElapsedSec] = useState(() =>
    startedAtMs !== null ? Math.max(0, (Date.now() - startedAtMs) / 1000) : 0
  );

  useEffect(() => {
    if (startedAtMs === null) {
      setElapsedSec(0);
      return;
    }
    setElapsedSec(Math.max(0, (Date.now() - startedAtMs) / 1000));
    const timer = setInterval(() => {
      setElapsedSec((Date.now() - startedAtMs) / 1000);
    }, 200);
    return () => clearInterval(timer);
  }, [startedAtMs]);

  return (
    <span className={className}>
      {elapsedSec.toFixed(1)}
      {suffix}
    </span>
  );
}

const PIPELINE_STEPS = [
  { num: '01', label: 'Sepolia ENSv2' },
  { num: '02', label: 'Market Snapshot' },
  { num: '03', label: 'Isolated Desks' },
  { num: '04', label: 'Red-Team & EVOI' },
  { num: '05', label: 'Deterministic Math' },
  { num: '06', label: 'Hedera Settlement' },
] as const;

function StepIcon({ index }: { index: number }) {
  switch (index) {
    case 0:
      return (
        <svg className="step-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12.55a11 11 0 0 1 14.08 0" />
          <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
          <circle cx="12" cy="19" r="1" />
        </svg>
      );
    case 1:
      return (
        <svg className="step-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="3 17 9 11 13 15 21 7" />
          <polyline points="16 7 21 7 21 12" />
        </svg>
      );
    case 2:
      return (
        <svg className="step-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="5" r="2.5" />
          <circle cx="5" cy="18" r="2.5" />
          <circle cx="19" cy="18" r="2.5" />
          <line x1="12" y1="7.5" x2="6.5" y2="15.8" />
          <line x1="12" y1="7.5" x2="17.5" y2="15.8" />
        </svg>
      );
    case 3:
      return (
        <svg className="step-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z" />
          <polyline points="9 12 11 14 15 10" />
        </svg>
      );
    case 4:
      return (
        <svg className="step-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <line x1="8.5" y1="15.5" x2="15.5" y2="8.5" />
          <circle cx="9.2" cy="9.2" r="1" />
          <circle cx="14.8" cy="14.8" r="1" />
        </svg>
      );
    default:
      return (
        <svg className="step-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="4" y="4" width="6" height="6" />
          <rect x="14" y="14" width="6" height="6" />
          <line x1="10" y1="7" x2="17" y2="7" />
          <line x1="17" y1="7" x2="17" y2="14" />
        </svg>
      );
  }
}

export const ScenarioControlBand = memo(function ScenarioControlBand({
  activeScenario,
  isRunningCycle,
  isRunningEac,
  isBusyHitl,
  stageStates,
  runStartedAtMs,
  lastDurationSec,
  stageDetail,
  autoRunEnabled,
  autoRunCountdownSec,
  missionProgress,
  nextActionCue,
  onJumpToTab,
  onStartTour,
  onToggleAutoRun,
  onRunScenario,
  onRunEacRevert,
}: ScenarioControlBandProps) {
  const [customOpen, setCustomOpen] = useState(false);
  const [customHeadline, setCustomHeadline] = useState('');
  const [customSpikePct, setCustomSpikePct] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);
  const [hoveredScenario, setHoveredScenario] = useState<ScenarioPreviewKey | null>(null);

  const busy = isRunningCycle || isRunningEac || isBusyHitl;
  const activeBrief = hoveredScenario ? SCENARIO_BRIEFS[hoveredScenario] : null;

  const previewBind = (key: ScenarioPreviewKey) => ({
    onMouseEnter: () => setHoveredScenario(key),
    onMouseLeave: () => setHoveredScenario((curr) => (curr === key ? null : curr)),
    onFocus: () => setHoveredScenario(key),
    onBlur: () => setHoveredScenario((curr) => (curr === key ? null : curr)),
  });

  const handleRunCustom = () => {
    const parsed = parseCustomChaosInput(customHeadline, customSpikePct);
    if (!parsed.ok) {
      setCustomError(parsed.error);
      return;
    }
    setCustomError(null);
    onRunScenario('CUSTOM', parsed.payload);
  };

  return (
    <section
      id="tour-controls"
      className="control-band"
      aria-label="Scenario Controls and Pipeline Stepper"
    >
      <div className="scenario-bar">
        <div className="scenario-group">
          <span className="scenario-label">Scenario</span>
          <button
            type="button"
            disabled={busy}
            className={`scenario-chip primary-cta ${activeScenario === 'A' ? 'active' : ''}`}
            onClick={() => onRunScenario('A', { chaosMode: 'NONE' })}
            {...previewBind('A')}
          >
            <span className="dot dot-jade" />
            <span>{isRunningCycle && activeScenario === 'A' ? 'Running Live Cycle…' : 'Run Live Cycle (A)'}</span>
            {missionProgress.completedIds.live ? (
              <span className="chip-check" aria-label="Completed">✓</span>
            ) : null}
          </button>

          <span className="harness-tag">[CHAOS TEST HARNESS]</span>

          <button
            type="button"
            disabled={busy}
            className={`scenario-chip ${activeScenario === 'B1' ? 'active' : ''}`}
            onClick={() => onRunScenario('B1', { chaosMode: 'FAKE_HEADLINE' })}
            {...previewBind('B1')}
          >
            <span className="dot dot-brass" />
            <span>Fake Headline B1</span>
            {missionProgress.completedIds.trap ? (
              <span className="chip-check" aria-label="Completed">✓</span>
            ) : null}
          </button>

          <button
            type="button"
            disabled={busy}
            className={`scenario-chip ${activeScenario === 'B2' ? 'active' : ''}`}
            onClick={() => onRunScenario('B2', { chaosMode: 'ORACLE_SPIKE_8PCT' })}
            {...previewBind('B2')}
          >
            <span className="dot dot-brass" />
            <span>8% Oracle Spike B2</span>
          </button>

          <button
            type="button"
            disabled={busy}
            className={`scenario-chip ${activeScenario === 'C' ? 'active' : ''}`}
            onClick={() => onRunScenario('C', { chaosMode: 'HIGH_VALUE_ESCALATION' })}
            {...previewBind('C')}
          >
            <span
              className={`dot dot-brass ${missionProgress.hasPendingHitl ? 'dot-pulse' : ''}`}
            />
            <span>High-Value &gt; Cap C</span>
            {missionProgress.completedIds.hitl ? (
              <span className="chip-check" aria-label="Completed">✓</span>
            ) : null}
          </button>

          <button
            type="button"
            disabled={busy}
            className={`scenario-chip ${customOpen ? 'active' : ''}`}
            onClick={() => setCustomOpen((prev) => !prev)}
            aria-expanded={customOpen}
            {...previewBind('CUSTOM')}
          >
            <span>Custom Chaos {customOpen ? '▴' : '▾'}</span>
          </button>
        </div>

        <div className="scenario-right-group">
          <button
            type="button"
            className={`scenario-chip autorun-chip ${autoRunEnabled ? 'armed' : ''}`}
            onClick={onToggleAutoRun}
            aria-pressed={autoRunEnabled}
            title="Autonomous 60-second loop running live Scenario A through the exact same DeterministicHub + HAK v4 AbstractPolicy path"
            {...previewBind('AUTORUN')}
          >
            <span
              className={`dot ${autoRunEnabled ? 'dot-jade dot-pulse' : ''}`}
              style={autoRunEnabled ? undefined : { background: 'var(--ink-faint)' }}
            />
            <span>
              {autoRunEnabled
                ? isRunningCycle
                  ? 'Auto-Run · Running…'
                  : `Auto-Run · ${autoRunCountdownSec}s`
                : 'Auto-Run 60s'}
            </span>
          </button>

          <button
            type="button"
            disabled={busy}
            className={`scenario-chip eac-btn ${activeScenario === 'EAC' ? 'active' : ''}`}
            onClick={onRunEacRevert}
            {...previewBind('EAC')}
          >
            <span className="dot dot-vermilion" />
            <span>{isRunningEac ? 'Testing Sepolia EAC…' : 'Test EAC Revert'}</span>
            {missionProgress.completedIds.eac ? (
              <span className="chip-check" aria-label="Completed">✓</span>
            ) : null}
          </button>
        </div>
      </div>

      {customOpen ? (
        <div className="custom-chaos-tray">
          <span className="harness-tag" style={{ margin: 0 }}>
            CUSTOM INJECTION
          </span>
          <input
            type="text"
            className="custom-input"
            style={{ flex: '1 1 280px' }}
            placeholder="Custom fake breaking headline (optional, max 300 chars)…"
            maxLength={300}
            value={customHeadline}
            onChange={(e) => {
              setCustomHeadline(e.target.value);
              if (customError) setCustomError(null);
            }}
            aria-label="Custom fake breaking headline"
          />
          <input
            type="number"
            className="custom-input"
            style={{ width: '132px' }}
            placeholder="Spike % (e.g. 9.5)"
            min={0.1}
            max={100}
            step={0.5}
            value={customSpikePct}
            onChange={(e) => {
              setCustomSpikePct(e.target.value);
              if (customError) setCustomError(null);
            }}
            aria-label="Custom oracle spike percentage"
          />
          <button
            type="button"
            disabled={busy}
            className="scenario-chip eac-btn"
            onClick={handleRunCustom}
          >
            <span>Execute Custom Chaos</span>
          </button>
          {customError ? (
            <span
              role="alert"
              style={{
                flexBasis: '100%',
                fontFamily: 'var(--font-mono)',
                fontSize: '9.5px',
                color: 'var(--vermilion)',
              }}
            >
              {customError}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="stepper" role="list" aria-label="6-Stage Flight-Deck Execution Pipeline">
        {PIPELINE_STEPS.map((step, idx) => {
          const st = stageStates[idx];
          const cls = st === 'idle' ? 'step-cell' : `step-cell ${st}`;
          const showTimer =
            (isRunningCycle || isRunningEac) && (st === 'active' || st === 'alert' || st === 'escalate');

          return (
            <div key={step.num} className={cls} role="listitem">
              <span className="step-num">{step.num}</span>
              <StepIcon index={idx} />
              <span className="step-label">{step.label}</span>
              {showTimer ? (
                <LiveElapsedClock startedAtMs={runStartedAtMs} className="step-timer" />
              ) : null}
            </div>
          );
        })}
      </div>

      {(isRunningCycle || isRunningEac) && stageDetail ? (
        <div className="sse-telemetry-bar" aria-live="polite">
          <span>
            <strong>LIVE SSE STREAM</strong> · {stageDetail}
          </span>
          <LiveElapsedClock startedAtMs={runStartedAtMs} suffix="s elapsed" />
        </div>
      ) : activeBrief ? (
        <div className="sse-telemetry-bar hint-bar" aria-live="polite">
          <span>
            <strong className={activeBrief.isChaos ? 'tone-vermilion' : 'tone-brass'}>
              {activeBrief.label.toUpperCase()}
            </strong>{' '}
            · {activeBrief.summary}
          </span>
          <span className="hint-duration">{activeBrief.estDuration}</span>
        </div>
      ) : (
        <div className={`sse-telemetry-bar hint-bar tone-${nextActionCue.tone}`} aria-live="polite">
          <span className="hint-text">
            <strong className={`tone-${nextActionCue.tone}`}>{nextActionCue.kicker}</strong> ·{' '}
            {nextActionCue.message}
          </span>
          <div className="hint-right">
            {stageDetail && lastDurationSec > 0 ? (
              <span className="hint-elapsed">{lastDurationSec.toFixed(1)}s</span>
            ) : null}
            {nextActionCue.ctaLabel && nextActionCue.targetTab ? (
              <button
                type="button"
                className="hint-cta"
                onClick={() => onJumpToTab(nextActionCue.targetTab!)}
              >
                {nextActionCue.ctaLabel}
              </button>
            ) : null}
            <button
              type="button"
              className="hint-guide-link"
              onClick={onStartTour}
            >
              {missionProgress.completedCount}/{missionProgress.totalCount} · Tour
            </button>
          </div>
        </div>
      )}
    </section>
  );
});
