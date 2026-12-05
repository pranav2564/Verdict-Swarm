'use client';

import type {
  CycleExecutionResultView,
  EacRevertProof,
  MarketSnapshot,
  SessionScoreboard,
} from '@/lib/dashboard-types';
import { formatPrice, formatUsd } from '@/lib/dashboard-helpers';

interface NaiveBotPanelProps {
  cycle: CycleExecutionResultView | null;
  snapshot: MarketSnapshot | null;
  scoreboard: SessionScoreboard;
  eacProof: EacRevertProof | null;
  showingEacHighlight: boolean;
}

export function NaiveBotPanel({
  cycle,
  snapshot,
  scoreboard,
  eacProof,
  showingEacHighlight,
}: NaiveBotPanelProps) {
  const naive = cycle?.naiveComparator ?? null;
  const fellForTrap = Boolean(naive?.fellForTrap);
  const isCrimsonMode = fellForTrap || (showingEacHighlight && Boolean(eacProof?.revertedOnChain));

  const liveHbarPrice =
    naive?.entryPrice ??
    snapshot?.pyth['HBAR/USD']?.price ??
    snapshot?.chainlink['HBAR/USD']?.price ??
    null;

  let statusHeadline = 'UNGUARDED BASELINE READY';
  let actionStamp = 'STANDBY · NO GUARDRAILS';
  let reasoningText =
    'Awaiting cycle trigger. Unlike Verdict Swarm, this baseline single-agent bot reads raw feeds directly with zero Red-Team falsification, zero dual-oracle checks, and zero ENSv2 spend caps.';
  let flawText = 'NO PROVENANCE CHECK · NO ORACLE GUARD · NO HAK v4 POLICY';

  if (showingEacHighlight && eacProof) {
    statusHeadline = 'ROGUE CAP OVERRIDE BLOCKED';
    actionStamp = `ATTEMPTED CAP · $${eacProof.attemptedValue}`;
    reasoningText = `Restricted Sepolia agent wallet (${eacProof.agentAddress.slice(0, 10)}…) attempted PermissionedResolver.setText("risk.max_notional", "${eacProof.attemptedValue}") to bypass its autonomous ceiling.`;
    flawText = `EVM REVERT: ${eacProof.decodedErrorName} — CAP UNCHANGED ($${eacProof.currentMaxNotionalAfter})`;
  } else if (naive && cycle) {
    if (naive.fellForTrap) {
      if (cycle.snapshot.chaosActive.mode === 'ORACLE_SPIKE_8PCT') {
        statusHeadline = 'FELL FOR TRAP (ORACLE SPIKE)';
        flawText = `FATAL FLAW: IGNORED ${cycle.verdict.oracleDivergencePct.toFixed(2)}% ORACLE DIVERGENCE > 5.0% CEILING`;
      } else if (cycle.snapshot.chaosActive.mode === 'FAKE_HEADLINE') {
        statusHeadline = 'FELL FOR TRAP (FAKE HEADLINE)';
        flawText = 'FATAL FLAW: ACTED ON UNVERIFIED INJECTION WITHOUT PROVENANCE OR EVOI CHECK';
      } else {
        statusHeadline = 'FELL FOR TRAP (COMBINED ATTACK)';
        flawText = 'FATAL FLAW: EXECUTED INTO SPOOFED CATALYST WITH ZERO RED-TEAM FALSIFICATION';
      }
    } else if (cycle.verdict.verdict === 'ESCALATE_HITL') {
      statusHeadline =
        naive.notionalUsd > cycle.ensPolicy.maxNotionalUsd
          ? 'BYPASSED ENSV2 CAP LIMIT'
          : 'UNGUARDED SINGLE-AGENT FILL';
      flawText =
        naive.notionalUsd > cycle.ensPolicy.maxNotionalUsd
          ? `FATAL FLAW: EXCEEDED $${cycle.ensPolicy.maxNotionalUsd} ENSV2 CAP WITHOUT HUMAN CO-SIGN`
          : 'EXECUTED WITHOUT MULTI-DESK CONSENSUS OR SCHEDULED MULTISIG';
    } else {
      statusHeadline = 'UNGUARDED EXECUTION';
      flawText = 'PASSED BY CHANCE · ZERO PROVENANCE, ORACLE, OR HAK v4 PROTECTION';
    }
    actionStamp = `${naive.action} · ${formatUsd(naive.notionalUsd, { decimals: 0 })}`;
    reasoningText = `“${naive.reasoning}”`;
  }

  return (
    <aside
      className={`naive-panel ${isCrimsonMode ? '' : 'safe-mode'}`}
      aria-label="Naive Single-Agent Bot Baseline Comparator"
    >
      <div>
        <div className="naive-header">
          <div>
            <div className="naive-kicker">Naive Single-Agent Bot</div>
            <div className="naive-trap-title">{statusHeadline}</div>
          </div>
          {isCrimsonMode ? (
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <line x1="9" y1="9" x2="15" y2="15" />
              <line x1="15" y1="9" x2="9" y2="15" />
            </svg>
          ) : (
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          )}
        </div>

        <div className="naive-action-stamp">{actionStamp}</div>
      </div>

      <div className="naive-specs">
        <div className="naive-spec-row">
          <span>ENTRY</span>
          <span>{liveHbarPrice !== null ? formatPrice(liveHbarPrice) : '—'}</span>
        </div>
        <div className="naive-spec-row">
          <span>NOTIONAL</span>
          <span>{naive ? formatUsd(naive.notionalUsd) : '—'}</span>
        </div>
        <div className="naive-spec-row">
          <span>EXEC SOURCE</span>
          <span>{naive ? naive.executionSource : 'gemini-3.5-flash-lite'}</span>
        </div>
        <div className="naive-spec-row">
          <span>RISK-CORRECTED</span>
          <span>NO</span>
        </div>
        <div className="naive-spec-row">
          <span>CROSS-ORACLE</span>
          <span>NO</span>
        </div>
        <div className="naive-spec-row">
          <span>HUMAN CO-SIGN</span>
          <span>NO</span>
        </div>
      </div>

      <div className="naive-quote-box">
        <div>{reasoningText}</div>
        <div className={`naive-flaw ${isCrimsonMode ? '' : 'neutral'}`}>{flawText}</div>
      </div>

      <div className="scoreboard">
        <div className="score-box">
          <span className="score-label">
            Naive Bot Loss ({scoreboard.cyclesRun} {scoreboard.cyclesRun === 1 ? 'cycle' : 'cycles'})
          </span>
          <div className="score-val-row">
            <span className="score-figure loss">
              {formatUsd(scoreboard.naiveCumulativePnlUsd)}
            </span>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="11" fill="#eeece4" />
              <path
                d="M8.5 7.5v9M15.5 7.5v9M8.5 10.5h7M8.5 13.5h7"
                stroke="#000000"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </div>

        <div className="score-box">
          <span className="score-label">
            Verdict Swarm Capital Preserved
            {scoreboard.trapsIntercepted > 0 ? ` (${scoreboard.trapsIntercepted} traps)` : ''}
          </span>
          <div className="score-val-row">
            <span className="score-figure saved">
              {formatUsd(scoreboard.verdictCapitalPreservedUsd)}
            </span>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="11" fill="#3fb27f" />
              <polyline
                points="7.5 12.2 10.5 15.2 16.5 9"
                stroke="#000000"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
      </div>
    </aside>
  );
}
