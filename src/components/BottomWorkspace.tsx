'use client';

import dynamic from 'next/dynamic';
import { memo, useMemo, useState } from 'react';
import type {
  AuditApiResponse,
  EacRevertProof,
  EnsSwarmDirectory,
  PendingHitlRecordView,
  WorkspaceTab,
} from '@/lib/dashboard-types';
import {
  buildHashScanScheduleUrl,
  buildHashScanTxUrl,
  decodeReturnBytesSummary,
  formatUsd,
  formatUtcTimestamp,
  truncateHash,
} from '@/lib/dashboard-helpers';

const ProofTelemetryChart = dynamic(
  () => import('./ProofTelemetryChart').then((m) => m.ProofTelemetryChart),
  {
    ssr: false,
    loading: () => (
      <div
        className="sec-card"
        style={{
          marginBottom: '16px',
          minHeight: '190px',
          justifyContent: 'center',
          alignItems: 'center',
          fontFamily: 'var(--font-mono)',
          fontSize: '10px',
          color: 'var(--ink-faint)',
        }}
      >
        Loading ERC-8004 &amp; HCS risk telemetry charts…
      </div>
    ),
  }
);

interface BottomWorkspaceProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  hitlQueue: PendingHitlRecordView[];
  hitlBusyScheduleId: string | null;
  globalActionBusy: boolean;
  onApproveHitl: (scheduleId: string) => void;
  onRejectHitl: (scheduleId: string) => void;
  auditData: AuditApiResponse | null;
  auditLoading: boolean;
  onRefreshAudit: () => void;
  ensDirectory: EnsSwarmDirectory | null;
  ensLoading: boolean;
  onRefreshEnsFresh: () => void;
  eacProof: EacRevertProof | null;
  isRunningEac: boolean;
  onRunEacRevert: () => void;
}

export const BottomWorkspace = memo(function BottomWorkspace({
  activeTab,
  onSelectTab,
  hitlQueue,
  hitlBusyScheduleId,
  globalActionBusy,
  onApproveHitl,
  onRejectHitl,
  auditData,
  auditLoading,
  onRefreshAudit,
  ensDirectory,
  ensLoading,
  onRefreshEnsFresh,
  eacProof,
  isRunningEac,
  onRunEacRevert,
}: BottomWorkspaceProps) {
  const [expandedScheduleIds, setExpandedScheduleIds] = useState<Record<string, boolean>>({});

  const { pendingHitl, resolvedHitl } = useMemo(() => {
    const pending: PendingHitlRecordView[] = [];
    const resolved: PendingHitlRecordView[] = [];
    for (const item of hitlQueue) {
      if (item.status === 'PENDING') pending.push(item);
      else resolved.push(item);
    }
    return { pendingHitl: pending, resolvedHitl: resolved };
  }, [hitlQueue]);

  const verdicts = auditData?.auditStream?.verdicts ?? [];
  const verifiedEnsCount = useMemo(
    () =>
      ensDirectory
        ? ensDirectory.agents.filter((a) => a.ensip25BidirectionalVerified).length
        : 0,
    [ensDirectory]
  );
  const totalEnsCount = ensDirectory?.agents.length ?? 4;

  const toggleInspector = (scheduleId: string) => {
    setExpandedScheduleIds((prev) => ({
      ...prev,
      [scheduleId]: !prev[scheduleId],
    }));
  };

  return (
    <section
      id="bottom-workspace"
      className="bottom-workspace"
      aria-label="Governance, Ledger and Security Workspace"
    >
      <div className="tab-bar" role="tablist">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'hitl' ? 'active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'hitl'}
          data-tab="hitl"
          onClick={() => onSelectTab('hitl')}
        >
          <span>HITL Co-Sign Queue</span>
          <span className="tab-count">({pendingHitl.length} Pending)</span>
        </button>

        <button
          type="button"
          className={`tab-btn ${activeTab === 'ledger' ? 'active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'ledger'}
          data-tab="ledger"
          onClick={() => onSelectTab('ledger')}
        >
          <span>On-Chain Proof Ledger</span>
          <span className="tab-count">({verdicts.length} HCS)</span>
        </button>

        <button
          type="button"
          className={`tab-btn ${activeTab === 'security' ? 'active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'security'}
          data-tab="security"
          onClick={() => onSelectTab('security')}
        >
          <span>ENSv2 &amp; EAC Security</span>
          <span className="tab-count">
            {ensDirectory ? `(${verifiedEnsCount}/${totalEnsCount} Verified)` : '(Resolving…)'}
          </span>
        </button>
      </div>

      {/* TAB 1: HITL Co-Sign Queue */}
      {activeTab === 'hitl' ? (
        <div className="tab-panel-body" role="tabpanel">
          {pendingHitl.length === 0 ? (
            <div className="sec-card">
              <div className="sec-head" style={{ paddingBottom: '10px' }}>
                <div className="sec-head-left">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#d4a24c"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z" />
                    <polyline points="9 12 11 14 15 10" />
                  </svg>
                  <div>
                    <div className="sec-title">NO PENDING HITL SCHEDULED TRANSACTIONS</div>
                    <div className="sec-sub">
                      Trigger &ldquo;High-Value &gt; Cap C&rdquo; to create a live Hedera Native Scheduled
                      Transaction + inspectable HAK v4 RETURN_BYTES payload requiring Human Co-Signer
                      approval.
                    </div>
                  </div>
                </div>
              </div>
              {resolvedHitl.length > 0 ? (
                <div className="ledger-list">
                  {resolvedHitl.map((rec) => (
                    <div key={rec.scheduleId} className="ledger-row">
                      <span
                        className={`dot ${rec.status === 'APPROVED' ? 'dot-jade' : 'dot-vermilion'}`}
                      />
                      <span className="ledger-label">
                        {rec.status} · Schedule {rec.scheduleId} ({rec.direction}{' '}
                        {formatUsd(rec.notionalUsd)})
                      </span>
                      <span className="ledger-hash">
                        <a
                          href={rec.hashscanScheduleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tx-chip"
                        >
                          Schedule ↗
                        </a>
                        {rec.hashscanApprovalTxUrl ? (
                          <a
                            href={rec.hashscanApprovalTxUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="tx-chip"
                          >
                            Co-Sign Tx ↗
                          </a>
                        ) : null}
                        {rec.hashscanSwapTxUrl ? (
                          <a
                            href={rec.hashscanSwapTxUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="tx-chip"
                          >
                            SaucerSwap V2 ↗
                          </a>
                        ) : null}
                        {rec.hashscanRejectTxUrl ? (
                          <a
                            href={rec.hashscanRejectTxUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="tx-chip"
                          >
                            Delete Tx ↗
                          </a>
                        ) : null}
                      </span>
                      <span className="ledger-time">
                        {formatUtcTimestamp(rec.resolvedAt ?? rec.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {pendingHitl.map((record) => {
                const isExpanded = Boolean(expandedScheduleIds[record.scheduleId]);
                const decoded = decodeReturnBytesSummary(record.returnBytes);
                const isThisScheduleBusy = hitlBusyScheduleId === record.scheduleId;
                const actionDisabled = globalActionBusy || isThisScheduleBusy;

                return (
                  <div key={record.scheduleId} className="hitl-banner">
                    <div className="hitl-top">
                      <span className="hitl-title">
                        Human-In-The-Loop Escalation · Hedera Scheduled Transaction ({record.cycleId})
                      </span>
                      <span className="hitl-stamp">
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                          <line x1="12" y1="9" x2="12" y2="13" />
                          <line x1="12" y1="17" x2="12.01" y2="17" />
                        </svg>
                        <span>ESCALATE HITL</span>
                      </span>
                    </div>

                    <div className="hitl-card">
                      <div className="hitl-id-block">
                        <span className="hitl-meta-label">Hedera ScheduleId</span>
                        <span className="hitl-schedule-id">{record.scheduleId}</span>
                        <a
                          href={record.hashscanScheduleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hitl-hashscan"
                        >
                          HashScan Schedule: {record.scheduleId} ↗
                        </a>
                      </div>

                      <div className="hitl-size-block">
                        <span className="hitl-meta-label">
                          Proposed {record.direction} Size (Co-Signer {record.humanCosignerAccountId})
                        </span>
                        <span className="hitl-amount">{formatUsd(record.notionalUsd)}</span>
                        <span className="hitl-cap-note">
                          &gt; {formatUsd(record.maxAutonomousNotionalUsd, { decimals: 0 })} ENSv2
                          Autonomous Cap · R:R {record.rewardToRisk.toFixed(2)}x ·{' '}
                          {record.executionHbar} HBAR testnet settlement
                        </span>
                      </div>

                      <div className="hitl-actions">
                        <button
                          type="button"
                          className="btn-cosign"
                          disabled={actionDisabled}
                          onClick={() => onApproveHitl(record.scheduleId)}
                        >
                          {isThisScheduleBusy ? 'Signing On-Chain…' : 'Human Co-Sign & Execute'}
                        </button>
                        <button
                          type="button"
                          className="btn-reject"
                          disabled={actionDisabled}
                          onClick={() => onRejectHitl(record.scheduleId)}
                        >
                          {isThisScheduleBusy ? 'Submitting…' : 'Reject Schedule'}
                        </button>
                      </div>

                      <button
                        type="button"
                        className="inspector-toggle"
                        aria-expanded={isExpanded}
                        onClick={() => toggleInspector(record.scheduleId)}
                      >
                        <span>
                          RETURN_BYTES INSPECTOR · HAK v4 AgentMode.RETURN_BYTES Frozen Payload
                        </span>
                        <span>{isExpanded ? '▾ COLLAPSE' : '▸ EXPAND'}</span>
                      </button>

                      {isExpanded ? (
                        <div className="inspector-body">
                          {decoded ? (
                            <>
                              <div>
                                type: {decoded.type} | bytes: {decoded.byteLength} B (valid=
                                {String(decoded.valid)})
                              </div>
                              <div>
                                payerAccountId: {decoded.payerAccountId} | txId:{' '}
                                {decoded.transactionId}
                              </div>
                              <div>
                                schedule: {record.scheduleId} | expiresAt:{' '}
                                {formatUtcTimestamp(decoded.expiresAt)} | memo:{' '}
                                {decoded.memo || '—'}
                              </div>
                              <div>hexPreview: {decoded.hexPreview}</div>
                              <div>base64: {record.returnBytes?.bytesBase64}</div>
                            </>
                          ) : (
                            <div>No RETURN_BYTES payload attached to this schedule record.</div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}

              {resolvedHitl.length > 0 ? (
                <div className="sec-card">
                  <div className="sec-title">RECENTLY RESOLVED HITL SCHEDULES</div>
                  <div className="ledger-list">
                    {resolvedHitl.map((rec) => (
                      <div key={rec.scheduleId} className="ledger-row">
                        <span
                          className={`dot ${rec.status === 'APPROVED' ? 'dot-jade' : 'dot-vermilion'}`}
                        />
                        <span className="ledger-label">
                          {rec.status} · {rec.scheduleId} ({rec.direction}{' '}
                          {formatUsd(rec.notionalUsd)})
                        </span>
                        <span className="ledger-hash">
                          <a
                            href={rec.hashscanScheduleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="tx-chip"
                          >
                            Schedule ↗
                          </a>
                          {rec.hashscanSwapTxUrl ? (
                            <a
                              href={rec.hashscanSwapTxUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="tx-chip"
                            >
                              Swap Tx ↗
                            </a>
                          ) : null}
                        </span>
                        <span className="ledger-time">
                          {formatUtcTimestamp(rec.resolvedAt ?? rec.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 2: On-Chain Proof Ledger */}
      {activeTab === 'ledger' ? (
        <div className="tab-panel-body" role="tabpanel">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '14px',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--ink-secondary)' }}>
              HEDERA MIRROR NODE STREAM · HCS TOPIC{' '}
              <strong style={{ color: 'var(--ink-primary)' }}>
                {auditData?.topicId ?? 'Resolving…'}
              </strong>{' '}
              ({auditData?.topicSource ?? 'live'})
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              {auditData?.hashscanTopicUrl ? (
                <a
                  href={auditData.hashscanTopicUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tx-chip"
                >
                  Open HCS Topic on HashScan ↗
                </a>
              ) : null}
              <button
                type="button"
                className="scenario-chip"
                disabled={auditLoading}
                onClick={onRefreshAudit}
              >
                <span>{auditLoading ? 'Polling Mirror Node…' : 'Refresh Mirror Node'}</span>
              </button>
            </div>
          </div>

          <ProofTelemetryChart
            reputation={auditData?.reputation ?? null}
            verdicts={verdicts}
          />

          <div className="ledger-list">
            {verdicts.length === 0 ? (
              <div
                style={{
                  padding: '20px 0',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '10px',
                  color: 'var(--ink-faint)',
                }}
              >
                {auditLoading
                  ? 'Fetching live HCS audit stream from Hedera Testnet Mirror Node…'
                  : 'No structured Verdict Swarm HCS entries fetched yet.'}
              </div>
            ) : (
              verdicts.map((entry) => {
                const p = entry.payload;
                const isApproved = p.verdict === 'APPROVE_AUTONOMOUS';
                const isEscalated = p.verdict === 'ESCALATE_HITL';

                return (
                  <div key={`${entry.sequenceNumber}-${p.cycleId}`} className="ledger-row">
                    <span
                      className={`dot ${
                        isApproved ? 'dot-jade' : isEscalated ? 'dot-brass' : 'dot-vermilion'
                      }`}
                    />
                    <span className="ledger-label">
                      HCS #{entry.sequenceNumber} · {p.verdict} ({p.direction}{' '}
                      {formatUsd(p.sizeUsd)})
                      {p.chaosMode !== 'NONE' ? (
                        <span
                          style={{
                            marginLeft: '8px',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '9px',
                            color: 'var(--vermilion)',
                          }}
                        >
                          [{p.chaosMode}]
                        </span>
                      ) : null}
                    </span>

                    <span className="ledger-hash">
                      <a
                        href={entry.hashscanTopicUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="tx-chip"
                      >
                        Topic #{entry.sequenceNumber} ↗
                      </a>
                      {p.execTx ? (
                        <a
                          href={buildHashScanTxUrl(p.execTx)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tx-chip"
                        >
                          Swap {truncateHash(p.execTx, 8, 5)} ↗
                        </a>
                      ) : null}
                      {p.x402Tx ? (
                        <a
                          href={buildHashScanTxUrl(p.x402Tx)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tx-chip"
                        >
                          x402 {truncateHash(p.x402Tx, 8, 5)} ↗
                        </a>
                      ) : (
                        <span className="tx-chip" style={{ cursor: 'default' }}>
                          $0 x402
                        </span>
                      )}
                      {p.scheduleId ? (
                        <a
                          href={buildHashScanScheduleUrl(p.scheduleId)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tx-chip"
                        >
                          Schedule {p.scheduleId} ↗
                        </a>
                      ) : null}
                    </span>

                    <span className="ledger-time">{formatUtcTimestamp(p.ts)}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}

      {/* TAB 3: ENSv2 & EAC Security */}
      {activeTab === 'security' ? (
        <div className="tab-panel-body" role="tabpanel">
          <div className="security-grid">
            {/* Left Security Card: Live Sepolia ENSv2 Directory & Governance */}
            <div className="sec-card">
              <div className="sec-head">
                <div className="sec-head-left">
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#d4a24c"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z" />
                    <polyline points="9 12 11 14 15 10" />
                  </svg>
                  <div>
                    <div className="sec-title">
                      SEPOLIA ENSV2 ·{' '}
                      {ensDirectory
                        ? `${verifiedEnsCount}/${totalEnsCount} ENSIP-25 VERIFIED`
                        : 'RESOLVING LIVE…'}
                    </div>
                    <div className="sec-sub">
                      {ensDirectory
                        ? `${ensDirectory.parentDomain} · Resolved ${formatUtcTimestamp(ensDirectory.resolvedAt)}`
                        : 'Querying Sepolia PermissionedResolver dynamically (zero hardcoded values)'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className="scenario-chip"
                  disabled={ensLoading}
                  onClick={onRefreshEnsFresh}
                >
                  <span>{ensLoading ? 'Refreshing…' : 'Refresh (?fresh=1)'}</span>
                </button>
              </div>

              {ensDirectory ? (
                <>
                  <div className="sec-rows">
                    <div className="sec-row">
                      <span className="sec-row-left">risk.max_notional</span>
                      <span className="sec-status-brass">
                        {formatUsd(ensDirectory.governancePolicy.maxNotionalUsd, { decimals: 0 })}
                      </span>
                    </div>
                    <div className="sec-row">
                      <span className="sec-row-left">risk.min_rr</span>
                      <span className="sec-status-ok">
                        {ensDirectory.governancePolicy.minRewardToRisk.toFixed(1)} : 1
                      </span>
                    </div>
                    <div className="sec-row">
                      <span className="sec-row-left">hedera.hcs_topic</span>
                      <span className="sec-status-ok">
                        {ensDirectory.governancePolicy.hcsTopicId}
                      </span>
                    </div>
                    <div className="sec-row">
                      <span className="sec-row-left">PermissionedResolver</span>
                      {ensDirectory.explorerLinks.resolverEtherscanUrl ? (
                        <a
                          href={ensDirectory.explorerLinks.resolverEtherscanUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tx-chip"
                        >
                          {truncateHash(ensDirectory.resolverAddress, 8, 6)} ↗
                        </a>
                      ) : (
                        <span>{truncateHash(ensDirectory.resolverAddress, 8, 6)}</span>
                      )}
                    </div>
                    <div className="sec-row">
                      <span className="sec-row-left">Public x402 Underwrite API</span>
                      <a
                        href="/api/x402/underwrite"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="tx-chip"
                      >
                        /api/x402/underwrite (0.25 HBAR) ↗
                      </a>
                    </div>
                  </div>

                  <div
                    style={{
                      borderTop: '1px solid var(--rule)',
                      paddingTop: '12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    {ensDirectory.agents.map((agent) => (
                      <div
                        key={agent.ensName}
                        style={{
                          padding: '9px 10px',
                          background: 'var(--bg-panel)',
                          border: '1px solid var(--rule)',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '9.5px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '4px',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                          }}
                        >
                          <span style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>
                            {agent.ensName} · #{agent.erc8004AgentId ?? '—'}
                          </span>
                          <span
                            className={
                              agent.ensip25BidirectionalVerified
                                ? 'sec-status-ok'
                                : 'sec-status-fail'
                            }
                          >
                            {agent.ensip25BidirectionalVerified
                              ? 'ENSIP-25 BIDIRECTIONAL ✓'
                              : 'UNVERIFIED'}
                          </span>
                        </div>
                        <div style={{ color: 'var(--ink-faint)', fontSize: '8.8px' }}>
                          UAID: {truncateHash(agent.hcs14Uaid, 28, 12)}
                        </div>
                        {agent.ensip26EndpointHttps ? (
                          <div style={{ color: 'var(--ink-secondary)', fontSize: '8.8px' }}>
                            ENSIP-26: {agent.ensip26EndpointHttps}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '10px',
                    color: 'var(--ink-faint)',
                  }}
                >
                  Awaiting live Sepolia ENSv2 resolution…
                </div>
              )}
            </div>

            {/* Right Security Card: EAC Permission Matrix & Live Rogue Override Revert Proof */}
            <div className="sec-card">
              <div className="sec-head">
                <div className="sec-head-left">
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke={eacProof?.revertedOnChain ? '#ee5228' : '#3fb27f'}
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <polyline points="8.5 12.2 11 14.7 15.8 9.5" />
                  </svg>
                  <div>
                    <div className="sec-title">ENSv2 ENHANCED ACCESS CONTROL (EAC) LOCK</div>
                    <div className="sec-sub">
                      Cryptographic per-text-key role separation on Ethereum Sepolia
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className="scenario-chip eac-btn"
                  disabled={globalActionBusy || isRunningEac}
                  onClick={onRunEacRevert}
                >
                  <span>{isRunningEac ? 'Submitting Revert Tx…' : 'Test Rogue Cap Override'}</span>
                </button>
              </div>

              <div className="sec-rows">
                <div className="sec-row">
                  <span className="sec-row-left">Restricted Agent Key → agent.status</span>
                  <span
                    className={
                      (eacProof?.agentCanUpdateStatus ??
                        ensDirectory?.eacRoles.agentCanUpdateStatus)
                        ? 'sec-status-ok'
                        : 'sec-status-fail'
                    }
                  >
                    {(eacProof?.agentCanUpdateStatus ??
                      ensDirectory?.eacRoles.agentCanUpdateStatus)
                      ? 'ALLOWED (DELEGATED)'
                      : 'DENIED'}
                  </span>
                </div>

                <div className="sec-row">
                  <span className="sec-row-left">Restricted Agent Key → risk.max_notional</span>
                  <span
                    className={
                      !(eacProof?.agentCanMutateRiskCap ??
                        ensDirectory?.eacRoles.agentCanMutateRiskCap)
                        ? 'sec-status-fail'
                        : 'sec-status-ok'
                    }
                  >
                    {!(eacProof?.agentCanMutateRiskCap ??
                      ensDirectory?.eacRoles.agentCanMutateRiskCap)
                      ? 'BLOCKED BY EAC'
                      : 'MUTABLE'}
                  </span>
                </div>

                <div className="sec-row">
                  <span className="sec-row-left">Risk Admin Owner</span>
                  <span>{truncateHash(ensDirectory?.eacRoles.adminAddress, 8, 6)}</span>
                </div>

                <div className="sec-row">
                  <span className="sec-row-left">Restricted Agent Address</span>
                  <span>{truncateHash(ensDirectory?.eacRoles.agentAddress, 8, 6)}</span>
                </div>
              </div>

              {eacProof ? (
                <div
                  style={{
                    borderTop: '1px solid var(--rule)',
                    paddingTop: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '9.8px',
                  }}
                >
                  <div style={{ color: 'var(--vermilion)', fontWeight: 500 }}>
                    LIVE SEPOLIA REVERT CONFIRMED: {eacProof.decodedErrorName}
                  </div>
                  <div style={{ color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                    {eacProof.decodedErrorSummary}
                  </div>
                  <div className="sec-row">
                    <span className="sec-row-left">Cap Before → After (Attempted ${eacProof.attemptedValue})</span>
                    <span className="sec-status-ok">
                      ${eacProof.currentMaxNotionalBefore} → ${eacProof.currentMaxNotionalAfter}{' '}
                      {eacProof.capUnchanged ? '(UNCHANGED ✓)' : '(CHANGED!)'}
                    </span>
                  </div>
                  <div className="sec-row">
                    <span className="sec-row-left">
                      Block #{eacProof.blockNumber} · Gas {eacProof.gasUsed}
                    </span>
                    <a
                      href={eacProof.etherscanTxUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tx-chip"
                    >
                      Sepolia Etherscan {truncateHash(eacProof.txHash, 10, 6)} ↗
                    </a>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    borderTop: '1px solid var(--rule)',
                    paddingTop: '12px',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '9.5px',
                    color: 'var(--ink-faint)',
                    lineHeight: 1.55,
                  }}
                >
                  Click &ldquo;Test Rogue Cap Override&rdquo; to submit a real Sepolia transaction from
                  the restricted agent wallet attempting to raise <code>risk.max_notional</code> to
                  $50,000 and verify on-chain <code>EACUnauthorizedAccountRoles</code> revert proof.
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
});
