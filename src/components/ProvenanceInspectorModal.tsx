'use client';

import { memo } from 'react';

import type {
  ProvenanceInspectionResult,
  StrategistRole,
} from '@/lib/dashboard-types';
import { formatUtcTimestamp } from '@/lib/dashboard-helpers';

interface ProvenanceInspectorModalProps {
  inspection: {
    role: StrategistRole;
    result: ProvenanceInspectionResult;
  } | null;
  onClose: () => void;
}

export const ProvenanceInspectorModal = memo(function ProvenanceInspectorModal({
  inspection,
  onClose,
}: ProvenanceInspectorModalProps) {
  const open = inspection !== null;
  const res = inspection?.result ?? null;

  return (
    <>
      <div
        className={`drawer-backdrop ${open ? 'open' : ''}`}
        onClick={onClose}
        aria-hidden={!open}
      />
      <aside
        className={`feeds-drawer ${open ? 'open' : ''}`}
        aria-label="CLAIR-Fin Claim Provenance Proof Inspector"
        aria-hidden={!open}
      >
        <div className="drawer-head">
          <span className="drawer-title">
            Provenance Proof · {inspection?.role.toUpperCase() ?? ''} Desk
          </span>
          <button
            type="button"
            className="drawer-close"
            onClick={onClose}
            aria-label="Close Provenance Inspector"
          >
            ✕
          </button>
        </div>

        {res ? (
          <div className="drawer-body">
            <div>
              <span
                className={`verdict-stamp ${res.verified ? 'approve' : 'blocked'}`}
                style={{ fontSize: '11px', padding: '5px 10px' }}
              >
                {res.verified ? 'VERIFIED AGAINST SNAPSHOT' : 'HALLUCINATED PRECISION / FAILED'}
              </span>
            </div>

            <div>
              <div className="drawer-section-title">Strategist Claim</div>
              <div className="news-item">
                <div className="news-meta">
                  <span>{res.claimedMetric}</span>
                  <span>{res.sourceTag}</span>
                </div>
                <div className="news-headline">{res.statement}</div>
              </div>
            </div>

            <div>
              <div className="drawer-section-title">Deterministic Audit Comparison</div>
              <div className="feed-table">
                <div className="feed-row">
                  <span>Provider / Key</span>
                  <span>
                    {res.provider && res.key ? `${res.provider}:${res.key}` : 'Malformed tag'}
                  </span>
                </div>
                <div className="feed-row">
                  <span>Claimed Value</span>
                  <span>{res.claimedValue !== null ? res.claimedValue : 'Qualitative / N/A'}</span>
                </div>
                <div className="feed-row">
                  <span>Raw MarketSnapshot Value</span>
                  <span>{res.snapshotValue !== null ? res.snapshotValue : 'N/A'}</span>
                </div>
                <div className="feed-row">
                  <span>Relative Error</span>
                  <span className={res.verified ? 'up' : 'down'}>
                    {res.relativeErrorPct !== null ? `${res.relativeErrorPct.toFixed(4)}%` : '—'}
                  </span>
                </div>
                <div className="feed-row">
                  <span>Tag Timestamp</span>
                  <span>{formatUtcTimestamp(res.tagTimestamp)}</span>
                </div>
                <div className="feed-row">
                  <span>Snapshot Timestamp</span>
                  <span>{formatUtcTimestamp(res.snapshotTimestamp)}</span>
                </div>
                <div className="feed-row">
                  <span>Timestamp Drift</span>
                  <span>{res.timestampDriftSec !== null ? `${res.timestampDriftSec}s` : '—'}</span>
                </div>
              </div>
            </div>

            <div>
              <div className="drawer-section-title">Raw Snapshot Context</div>
              <div className="inspector-body" style={{ display: 'block' }}>
                <div>{res.rawContext}</div>
                <div style={{ marginTop: '8px', color: res.verified ? 'var(--jade)' : 'var(--vermilion)' }}>
                  VERDICT: {res.reason}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </aside>
    </>
  );
});
