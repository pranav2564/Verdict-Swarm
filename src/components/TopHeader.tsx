'use client';

import type {
  EnsSwarmDirectory,
  MarketSnapshot,
  PerceptionTelemetry,
} from '@/lib/dashboard-types';
import { formatPct, formatPrice, formatUsd } from '@/lib/dashboard-helpers';

interface TopHeaderProps {
  snapshot: MarketSnapshot | null;
  telemetry: PerceptionTelemetry | null;
  ensDirectory: EnsSwarmDirectory | null;
  ensLoading: boolean;
  onJumpToGovernance: () => void;
  onOpenMarketFeeds: () => void;
  onOpenGuide: () => void;
}

export function TopHeader({
  snapshot,
  telemetry,
  ensDirectory,
  ensLoading,
  onJumpToGovernance,
  onOpenMarketFeeds,
  onOpenGuide,
}: TopHeaderProps) {
  const hbarPrice =
    snapshot?.pyth['HBAR/USD']?.price ?? snapshot?.chainlink['HBAR/USD']?.price ?? null;

  const spreadPct = telemetry?.oracleDivergencePct ?? null;
  const spreadOk = telemetry ? telemetry.oracleCheckPassed : true;

  const verifiedEnsip25Count = ensDirectory
    ? ensDirectory.agents.filter((a) => a.ensip25BidirectionalVerified).length
    : 0;
  const totalAgents = ensDirectory?.agents.length ?? 4;

  return (
    <header className="top-header">
      <div className="header-left">
        <a href="#top" className="brand" aria-label="Verdict Swarm Home">
          <svg width="29" height="29" viewBox="0 0 29 29" fill="none" aria-hidden="true">
            <circle cx="14.5" cy="14.5" r="14" fill="#eeece4" />
            <g stroke="#000000" strokeWidth="2" strokeLinecap="round">
              <line x1="14.5" y1="5.5" x2="14.5" y2="23.5" />
              <line x1="5.5" y1="14.5" x2="23.5" y2="14.5" />
              <line x1="8.1" y1="8.1" x2="20.9" y2="20.9" />
              <line x1="20.9" y1="8.1" x2="8.1" y2="20.9" />
            </g>
          </svg>
          <div className="brand-wordmark">
            <span className="brand-verdict">VERDICT</span>
            <span className="brand-swarm">SWARM</span>
          </div>
        </a>
        <div className="net-indicator">
          <span className="dot dot-jade" />
          <span>Hedera Testnet · Sepolia ENSv2</span>
        </div>
      </div>

      <div className="header-center">
        <div className="quote-pair">
          <span className="symbol">HBAR/USD</span>
          <span className="price">{hbarPrice !== null ? formatPrice(hbarPrice) : '—'}</span>
        </div>
        <div className="oracle-spread">
          <span className={`dot ${spreadOk ? 'dot-jade' : 'dot-vermilion'}`} />
          <span>
            Pyth vs Chainlink{' '}
            <strong className={spreadOk ? '' : 'anomaly'}>
              {spreadPct !== null
                ? `${formatPct(spreadPct, 2)} · ${spreadOk ? 'OK' : 'ANOMALY'}`
                : 'Resolving…'}
            </strong>
          </span>
        </div>
      </div>

      <div className="header-right">
        <button
          type="button"
          className="ens-trigger"
          onClick={onJumpToGovernance}
          title="Inspect live Sepolia ENSv2 governance & EAC security"
        >
          <span className="dot dot-brass" />
          {ensDirectory ? (
            <>
              <span>{ensDirectory.parentDomain}</span>
              <span className="ens-cap">
                Cap {formatUsd(ensDirectory.governancePolicy.maxNotionalUsd, { decimals: 0 })}
              </span>
              <span>
                {verifiedEnsip25Count}/{totalAgents} ENSIP-25
              </span>
            </>
          ) : (
            <span>{ensLoading ? 'Resolving Sepolia ENSv2…' : 'Sepolia ENSv2 unavailable'}</span>
          )}
        </button>

        <button
          type="button"
          className="btn-feeds btn-guide"
          onClick={onOpenGuide}
          title="Open How It Works guide & metrics glossary"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M9.5 9.5a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2.1-2.4 3.7" />
            <line x1="12" y1="17.2" x2="12.01" y2="17.2" />
          </svg>
          <span>Guide</span>
        </button>

        <button type="button" className="btn-feeds" onClick={onOpenMarketFeeds}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
          <span>Market Feeds</span>
        </button>
      </div>
    </header>
  );
}
