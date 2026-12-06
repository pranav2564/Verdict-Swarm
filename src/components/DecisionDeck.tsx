'use client';

import { memo, useMemo } from 'react';
import type {
  CycleExecutionResultView,
  EnsSwarmDirectory,
  LiveReputationSnapshotView,
  MarketSnapshot,
  PerceptionTelemetry,
  ProvenanceClaim,
  ProvenanceInspectionResult,
  StrategistProposal,
  StrategistRole,
} from '@/lib/dashboard-types';
import {
  formatPct,
  formatPrice,
  formatSignedDeltaPct,
  formatUsd,
  inspectClaimProvenance,
  truncateHash,
} from '@/lib/dashboard-helpers';
import {
  buildPlainEnglishVerdict,
  METRIC_TOOLTIPS,
} from '@/lib/guide-content';

function InfoTip({
  label,
  text,
  align = 'left',
}: {
  label: string;
  text: string;
  align?: 'left' | 'right';
}) {
  return (
    <span className={`info-tip-wrap align-${align}`}>
      <button
        type="button"
        className="info-tip-btn"
        aria-label={`Explain ${label}`}
      >
        ?
      </button>
      <span className="info-tip-popover" role="tooltip">
        {text}
      </span>
    </span>
  );
}

interface DecisionDeckProps {
  cycle: CycleExecutionResultView | null;
  snapshot: MarketSnapshot | null;
  telemetry: PerceptionTelemetry | null;
  ensDirectory: EnsSwarmDirectory | null;
  liveReputation: LiveReputationSnapshotView | null;
  onInspectClaim: (claim: ProvenanceClaim, role: StrategistRole) => void;
}

const DESK_METADATA: Record<
  StrategistRole,
  { title: string; roleOrder: number }
> = {
  macro: { title: 'MACRO STRATEGIST', roleOrder: 0 },
  event: { title: 'NEWS EVENT SPECIALIST', roleOrder: 1 },
  orderbook: { title: 'ORDERBOOK LIQUIDITY', roleOrder: 2 },
};

const DESK_ROLES: readonly StrategistRole[] = ['macro', 'event', 'orderbook'];

function clampPct(value: number, min = 4, max = 100): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export const DecisionDeck = memo(function DecisionDeck({
  cycle,
  snapshot,
  telemetry,
  ensDirectory,
  liveReputation,
  onInspectClaim,
}: DecisionDeckProps) {
  const activeSnapshot = cycle?.snapshot ?? snapshot;
  const liveCapUsd =
    cycle?.ensPolicy.maxNotionalUsd ??
    ensDirectory?.governancePolicy.maxNotionalUsd ??
    null;

  const verdict = cycle?.verdict ?? null;
  const redTeam = cycle?.redTeam ?? null;

  let verdictStampClass = 'standby';
  let verdictStampText = 'STANDBY · READY';
  let deckDotClass = 'dot-brass';
  if (verdict) {
    if (verdict.verdict === 'APPROVE_AUTONOMOUS') {
      verdictStampClass = 'approve';
      verdictStampText = 'APPROVE AUTONOMOUS';
      deckDotClass = 'dot-jade';
    } else if (verdict.verdict === 'ESCALATE_HITL') {
      verdictStampClass = 'escalate';
      verdictStampText = 'ESCALATE HITL';
      deckDotClass = 'dot-brass';
    } else {
      verdictStampClass = 'blocked';
      verdictStampText = 'BLOCKED BY POLICY';
      deckDotClass = 'dot-vermilion';
    }
  }

  const pythHbar = activeSnapshot?.pyth['HBAR/USD']?.price ?? null;
  const chainlinkHbar = activeSnapshot?.chainlink['HBAR/USD']?.price ?? null;
  const v3Mid = activeSnapshot?.saucerswapV3.midPrice ?? null;

  const divergencePct =
    redTeam?.oracleMaxDivergencePct ?? telemetry?.oracleDivergencePct ?? null;
  const oracleOk =
    redTeam !== null
      ? redTeam.oracleCheckPassed
      : (telemetry?.oracleCheckPassed ?? true);

  // Gauge scale: 0%..8% maps linearly to 0%..100%, placing the 5.0% hard ceiling at 62.5%
  const gaugeWidthPct =
    divergencePct !== null
      ? clampPct((divergencePct / 8.0) * 100, 14, 100)
      : 14;

  const proposalsByRole = useMemo(() => {
    const map = new Map<StrategistRole, StrategistProposal>();
    if (cycle) {
      for (const p of cycle.proposals) {
        map.set(p.agentRole, p);
      }
    }
    return map;
  }, [cycle]);

  const ensByRole = useMemo(() => {
    const map = new Map<string, EnsSwarmDirectory['agents'][number]>();
    if (ensDirectory) {
      for (const a of ensDirectory.agents) {
        map.set(a.role, a);
      }
    }
    return map;
  }, [ensDirectory]);

  const plainEnglishVerdict = useMemo(
    () => (cycle ? buildPlainEnglishVerdict(cycle) : null),
    [cycle]
  );

  const claimsWithProofByRole = useMemo(() => {
    const map = new Map<
      StrategistRole,
      Array<{ claim: ProvenanceClaim; check: ProvenanceInspectionResult; compactLabel: string }>
    >();
    if (!cycle || !activeSnapshot) return map;
    for (const p of cycle.proposals) {
      map.set(
        p.agentRole,
        p.claims.slice(0, 3).map((claim) => ({
          claim,
          check: inspectClaimProvenance(claim, activeSnapshot),
          compactLabel: claim.sourceTag.replace(/@\d+\]$/, ']'),
        }))
      );
    }
    return map;
  }, [cycle, activeSnapshot]);

  const totalClaims = cycle
    ? cycle.proposals.reduce((acc, p) => acc + p.claims.length, 0)
    : 0;
  const failedClaimsCount = redTeam?.hallucinatedClaims.length ?? 0;
  const verifiedClaimsCount = Math.max(0, totalClaims - failedClaimsCount);

  return (
    <div id="tour-deck" className="decision-deck" aria-label="Verdict Swarm 4-Stage Decision Deck">
      {/* Top Hero Verdict Banner */}
      <div className="verdict-banner">
        <div className="verdict-left">
          <div className="deck-kicker">
            <span className={`dot ${deckDotClass}`} />
            <span>
              Verdict Swarm Decision Deck · LLMs Reason → Red-Team Falsifies → Math Decides → Hedera Proves
            </span>
          </div>
          <div className="verdict-stamp-row">
            <span className={`verdict-stamp ${verdictStampClass}`}>{verdictStampText}</span>
            <div className="position-size">
              <span className="size-main">
                {verdict ? `S* ${formatUsd(verdict.computedSizeUsd)}` : 'S* —'}
              </span>
              <span className="size-cap">
                {liveCapUsd !== null
                  ? verdict?.verdict === 'ESCALATE_HITL'
                    ? `> ${formatUsd(liveCapUsd, { decimals: 0 })} Cap (Queued)`
                    : `/ ${formatUsd(liveCapUsd, { decimals: 0 })} Cap`
                  : '/ Resolving Sepolia Cap…'}
              </span>
              <InfoTip label="S* deterministic position size" text={METRIC_TOOLTIPS.sStar} align="left" />
            </div>
          </div>
          {plainEnglishVerdict ? (
            <p className="verdict-plain-summary">{plainEnglishVerdict}</p>
          ) : null}
        </div>

        <div className="verdict-right">
          <div className="hak-seal">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke={
                cycle?.policyStatus === 'BLOCKED_BY_POLICY'
                  ? '#ee5228'
                  : cycle?.policyStatus === 'ESCALATED_HITL'
                    ? '#d4a24c'
                    : '#3fb27f'
              }
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z" />
              <polyline points="9 12 11 14 15 10" />
            </svg>
            <span>
              <strong>HAK v4</strong> ·{' '}
              {cycle ? cycle.policyStatus : 'AbstractPolicy Armed'}
            </span>
          </div>

          <div className="tx-chips">
            {cycle?.proofLinks.hcsTxUrl ? (
              <a
                href={cycle.proofLinks.hcsTxUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tx-chip"
              >
                HCS #{cycle.hcsReceipt?.sequenceNumber ?? '—'} ·{' '}
                {truncateHash(cycle.hcsReceipt?.transactionId, 10, 6)} ↗
              </a>
            ) : null}

            {cycle?.proofLinks.execTxUrl ? (
              <a
                href={cycle.proofLinks.execTxUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tx-chip"
              >
                SaucerSwap V2 · {truncateHash(cycle.swapExecution?.transactionId, 10, 6)} ↗
              </a>
            ) : null}

            {cycle?.proofLinks.scheduleUrl ? (
              <a
                href={cycle.proofLinks.scheduleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tx-chip"
              >
                Schedule {cycle.hitlEscalation?.record?.scheduleId} ↗
              </a>
            ) : null}

            {cycle && cycle.proofLinks.erc8004TxUrls.length > 0 ? (
              <a
                href={cycle.proofLinks.erc8004TxUrls[0]}
                target="_blank"
                rel="noopener noreferrer"
                className="tx-chip"
              >
                ERC-8004 ({cycle.proofLinks.erc8004TxUrls.length} txs) ↗
              </a>
            ) : null}

            {!cycle ? (
              <span className="tx-chip" style={{ cursor: 'default' }}>
                {ensDirectory
                  ? `HCS Topic ${ensDirectory.governancePolicy.hcsTopicId} · Live`
                  : 'Connecting to Hedera Testnet…'}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Middle: 3 Strategist Desk Cards */}
      <div className="desk-grid">
        {DESK_ROLES.map((role) => {
          const proposal = proposalsByRole.get(role) ?? null;
          const ensEntry = ensByRole.get(role) ?? null;
          const claimItems = claimsWithProofByRole.get(role) ?? null;
          const agentId =
            proposal?.erc8004AgentId ??
            liveReputation?.agentIds[role] ??
            ensEntry?.erc8004AgentId ??
            null;
          const ensName =
            proposal?.ensName ??
            ensEntry?.ensName ??
            (ensDirectory ? `${role}.${ensDirectory.parentDomain}` : `${role} (resolving ENSv2…)`);

          const repUpdate = cycle?.reputationUpdate ?? null;
          const displayWeight =
            repUpdate?.afterWeights[role] ??
            verdict?.weights[role] ??
            liveReputation?.weights[role] ??
            null;

          const delta =
            repUpdate !== null
              ? formatSignedDeltaPct(repUpdate.beforeWeights[role], repUpdate.afterWeights[role])
              : null;

          const isFooled = Boolean(redTeam?.fooledAgents.includes(role));
          const dirClass =
            proposal?.direction === 'LONG'
              ? 'long'
              : proposal?.direction === 'SHORT'
                ? 'short'
                : 'hold';

          const probL = proposal ? Math.round(proposal.probabilities.long * 100) : 0;
          const probS = proposal ? Math.round(proposal.probabilities.short * 100) : 0;
          const probH = proposal ? Math.round(proposal.probabilities.hold * 100) : 0;

          return (
            <article key={role} className={`desk-card ${isFooled ? 'fooled' : ''}`}>
              <div className="desk-head">
                <div className="desk-title-row">
                  <span className="desk-name">{DESK_METADATA[role].title}</span>
                  <span className={`desk-dir ${proposal ? dirClass : 'hold'}`}>
                    {proposal
                      ? `${proposal.direction} · ${Math.round(proposal.conviction * 100)}%`
                      : 'READY'}
                  </span>
                </div>
                <span className="desk-ens">
                  {ensName} {agentId ? `#${agentId}` : ''}
                  {isFooled ? ' · FOOLED' : ''}
                </span>
              </div>

              <div className="weight-block">
                <div className="weight-meta">
                  <span className="weight-label">ERC-8004 WEIGHT</span>
                  <span className="weight-val">
                    {displayWeight !== null ? `${(displayWeight * 100).toFixed(1)}%` : '—'}
                    {delta && delta.direction !== 'flat' ? (
                      <span className={`weight-delta ${delta.direction}`}>{delta.label}</span>
                    ) : liveReputation ? (
                      <span className="weight-delta">
                        score {liveReputation.scores[role]}
                      </span>
                    ) : null}
                  </span>
                </div>
                <div className="weight-track">
                  <div
                    className="weight-fill"
                    style={{
                      width: `${displayWeight !== null ? clampPct((displayWeight / 0.6) * 100, 8, 100) : 0}%`,
                      background: isFooled ? 'var(--vermilion)' : 'var(--ink-primary)',
                    }}
                  />
                </div>
              </div>

              <div className="prob-block">
                <div className="prob-meta">
                  <span>
                    {proposal ? `L ${probL}% · S ${probS}% · H ${probH}%` : 'L — · S — · H —'}
                  </span>
                  {proposal?.executionSource ? (
                    <span style={{ color: 'var(--ink-faint)' }}>{proposal.executionSource}</span>
                  ) : null}
                </div>
                <div className="prob-bar">
                  <div className="prob-seg-l" style={{ width: `${probL}%` }} />
                  <div className="prob-seg-s" style={{ width: `${probS}%` }} />
                  <div className="prob-seg-h" style={{ width: `${probH}%` }} />
                </div>
              </div>

              <div className="desk-prices">
                <div className="price-cell">
                  <span>ENTRY</span>
                  <span>{proposal ? formatPrice(proposal.entryPrice) : '—'}</span>
                </div>
                <div className="price-cell">
                  <span>TARGET</span>
                  <span>{proposal ? formatPrice(proposal.targetPrice) : '—'}</span>
                </div>
                <div className="price-cell">
                  <span>STOP</span>
                  <span>{proposal ? formatPrice(proposal.stopLossPrice) : '—'}</span>
                </div>
              </div>

              <div className="desk-sources">
                {claimItems && claimItems.length > 0 ? (
                  claimItems.map(({ claim, check, compactLabel }, idx) => (
                    <button
                      key={`${role}-claim-${idx}`}
                      type="button"
                      className={`src-chip ${check.verified ? 'verified' : 'failed'}`}
                      onClick={() => onInspectClaim(claim, role)}
                      title={`Inspect raw MarketSnapshot proof for ${claim.sourceTag}`}
                    >
                      <span
                        className={`dot ${check.verified ? 'dot-jade' : 'dot-vermilion'}`}
                      />
                      <span>{compactLabel}</span>
                      <span className="src-chip-arrow" aria-hidden="true">↗</span>
                    </button>
                  ))
                ) : (
                  <span className="src-chip" style={{ cursor: 'default' }}>
                    Awaiting [src:...] provenance claims
                  </span>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Bottom of Right Column: Red-Team Shield + Deterministic Math Hub */}
      <div className="verification-pair">
        {/* (a) Red-Team & EVOI Shield */}
        <div className="sub-panel">
          <div className="sub-panel-title">
            <span className="label-with-tip">
              Red-Team &amp; EVOI Shield
              <InfoTip label="EVOI economic data gate" text={METRIC_TOOLTIPS.evoi} align="left" />
            </span>
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '9px',
                color: redTeam
                  ? redTeam.provenancePassed && redTeam.oracleCheckPassed
                    ? 'var(--jade)'
                    : 'var(--vermilion)'
                  : 'var(--ink-faint)',
              }}
            >
              {redTeam
                ? `PROVENANCE ${verifiedClaimsCount}/${totalClaims}`
                : 'FREE AUDIT ARMED'}
            </span>
          </div>

          <div className="oracle-readout">
            <div className="oracle-prices">
              Pyth {pythHbar !== null ? formatPrice(pythHbar) : '—'} vs Chainlink{' '}
              {chainlinkHbar !== null ? formatPrice(chainlinkHbar) : '—'}
              {v3Mid !== null ? ` · V3 ${formatPrice(v3Mid)}` : ''}
            </div>
            <div className={`oracle-status ${oracleOk ? 'ok' : 'warn'}`}>
              {redTeam?.attackDetected && oracleOk
                ? `ATTACK FALSIFIED BY RED-TEAM → ${redTeam.corroborationResult?.summary.slice(0, 64) ?? 'TRADE HALTED'}`
                : divergencePct !== null
                  ? oracleOk
                    ? `DIVERGENCE ${formatPct(divergencePct, 2)} <= 5.0% CEILING → CLEAR`
                    : `DIVERGENCE ${formatPct(divergencePct, 2)} > 5.0% HARD CEILING → BLOCKED`
                  : 'Live dual-oracle check standing by'}
            </div>
          </div>

          <div className="divergence-gauge" aria-label="Cross-oracle divergence gauge">
            <div
              className={`divergence-fill ${oracleOk && !redTeam?.attackDetected ? 'ok' : ''}`}
              style={{ width: `${gaugeWidthPct}%` }}
            >
              {divergencePct !== null ? formatPct(divergencePct, 2) : '—'}
            </div>
            <div className="ceiling-mark" title="5.0% Hard Ceiling" />
            <span className="ceiling-label">5.0% CAP</span>
          </div>

          <div className="evoi-row">
            <span
              className={`evoi-val ${redTeam && !redTeam.x402Executed ? 'zero' : ''}`}
            >
              {redTeam
                ? redTeam.x402Executed
                  ? `EVOI ${formatUsd(redTeam.evoiGate.evoiUsd)} > ${formatUsd(redTeam.evoiGate.x402FeeUsd)} → PAID (${redTeam.x402FeePaidHbar} HBAR)`
                  : `EVOI ${formatUsd(redTeam.evoiGate.evoiUsd)} → $0.00 SPENT`
                : 'EVOI Gate: Pay Blocky402 only if EVOI > $0.05'}
            </span>

            {cycle?.proofLinks.x402TxUrl ? (
              <a
                href={cycle.proofLinks.x402TxUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="blocky-link"
              >
                Blocky402: {truncateHash(redTeam?.x402TxHash, 10, 6)} ↗
              </a>
            ) : (
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '9px',
                  color: 'var(--ink-faint)',
                }}
              >
                {redTeam ? 'No x402 spend' : 'Blocky402 HBAR ready'}
              </span>
            )}
          </div>
        </div>

        {/* (b) Deterministic Math Hub */}
        <div className="sub-panel">
          <div className="sub-panel-title">
            <span>Deterministic Math Hub</span>
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '9px',
                color: 'var(--ink-faint)',
              }}
            >
              PURE TS · ZERO LLM SIZING
            </span>
          </div>

          <div className="math-grid">
            <div className="math-row">
              <div className="math-meta">
                <span>CONVICTION</span>
                <span>
                  {verdict ? `${(verdict.weightedConviction * 100).toFixed(1)}%` : '—'}
                </span>
              </div>
              <div className="math-track">
                <div
                  className="math-fill"
                  style={{
                    width: `${verdict ? clampPct(verdict.weightedConviction * 100) : 0}%`,
                  }}
                />
              </div>
            </div>

            <div className="math-row">
              <div className="math-meta">
                <span className="label-with-tip">
                  D_JS (DISAGREEMENT)
                  <InfoTip
                    label="Jensen-Shannon disagreement"
                    text={METRIC_TOOLTIPS.jsd}
                    align="right"
                  />
                </span>
                <span>{verdict ? verdict.jsDivergence.toFixed(3) : '—'}</span>
              </div>
              <div className="math-track">
                <div
                  className={`math-fill ${verdict && verdict.jsDivergence > 0.25 ? 'warn' : ''}`}
                  style={{
                    width: `${verdict ? clampPct(verdict.jsDivergence * 100) : 0}%`,
                  }}
                />
              </div>
            </div>

            <div className="math-row">
              <div className="math-meta">
                <span className="label-with-tip">
                  r_red (PENALTY)
                  <InfoTip
                    label="Red-Team risk penalty"
                    text={METRIC_TOOLTIPS.redTeamPenalty}
                    align="left"
                  />
                </span>
                <span>{verdict ? verdict.redTeamPenalty.toFixed(2) : '—'}</span>
              </div>
              <div className="math-track">
                <div
                  className={`math-fill ${verdict && verdict.redTeamPenalty > 0.35 ? 'warn' : ''}`}
                  style={{
                    width: `${verdict ? clampPct(verdict.redTeamPenalty * 100) : 0}%`,
                  }}
                />
              </div>
            </div>

            <div className="math-row">
              <div className="math-meta">
                <span>σ_realized</span>
                <span>
                  {verdict
                    ? verdict.realizedVolatility.toFixed(4)
                    : telemetry
                      ? telemetry.realizedVolatility.toFixed(4)
                      : '—'}
                </span>
              </div>
              <div className="math-track">
                <div
                  className="math-fill brass"
                  style={{
                    width: `${
                      verdict
                        ? clampPct((verdict.realizedVolatility / 0.2) * 100)
                        : telemetry
                          ? clampPct((telemetry.realizedVolatility / 0.2) * 100)
                          : 0
                    }%`,
                  }}
                />
              </div>
            </div>

            <div className="math-row">
              <div className="math-meta">
                <span>
                  R:R (MIN{' '}
                  {cycle?.ensPolicy.minRewardToRisk ??
                    ensDirectory?.governancePolicy.minRewardToRisk ??
                    '—'}
                  :1)
                </span>
                <span>{verdict ? `${verdict.rewardToRiskRatio.toFixed(2)}x` : '—'}</span>
              </div>
              <div className="math-track">
                <div
                  className={`math-fill ${
                    verdict &&
                    verdict.rewardToRiskRatio <
                      (cycle?.ensPolicy.minRewardToRisk ?? 2.0)
                      ? 'warn'
                      : ''
                  }`}
                  style={{
                    width: `${verdict ? clampPct((verdict.rewardToRiskRatio / 4.0) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>

            <div className="math-row">
              <div className="math-meta">
                <span>S* POSITION</span>
                <span>{verdict ? formatUsd(verdict.computedSizeUsd) : '—'}</span>
              </div>
              <div className="math-track">
                <div
                  className={`math-fill ${
                    verdict?.verdict === 'ESCALATE_HITL'
                      ? 'brass'
                      : verdict?.verdict === 'DECLINE'
                        ? 'warn'
                        : ''
                  }`}
                  style={{
                    width: `${
                      verdict && liveCapUsd
                        ? clampPct((verdict.computedSizeUsd / Math.max(liveCapUsd * 1.6, 1)) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>

          {verdict && verdict.declineReasons.length > 0 ? (
            <div
              style={{
                borderTop: '1px solid var(--rule)',
                paddingTop: '8px',
                fontFamily: 'var(--font-mono)',
                fontSize: '9px',
                color: 'var(--vermilion)',
              }}
            >
              BLOCK REASONS: {verdict.declineReasons.join(' · ')}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
});
