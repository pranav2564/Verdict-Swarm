'use client';

import { memo, useMemo } from 'react';

import type {
  MarketSnapshot,
  PerceptionTelemetry,
} from '@/lib/dashboard-types';
import {
  formatPct,
  formatPrice,
  formatUsd,
  formatUtcTimestamp,
  truncateHash,
} from '@/lib/dashboard-helpers';

interface MarketFeedsDrawerProps {
  open: boolean;
  onClose: () => void;
  snapshot: MarketSnapshot | null;
  telemetry: PerceptionTelemetry | null;
  loading: boolean;
  onRefreshPerception: () => void;
}

const ORDERED_PYTH_SYMBOLS = [
  'HBAR/USD',
  'BTC/USD',
  'ETH/USD',
  'VOO/USD',
  'QQQ/USD',
  'XAU/USD',
  'EUR/USD',
];

export const MarketFeedsDrawer = memo(function MarketFeedsDrawer({
  open,
  onClose,
  snapshot,
  telemetry,
  loading,
  onRefreshPerception,
}: MarketFeedsDrawerProps) {
  const pythEntries = useMemo(
    () =>
      snapshot
        ? [
            ...ORDERED_PYTH_SYMBOLS.filter((sym) => sym in snapshot.pyth).map(
              (sym) => snapshot.pyth[sym]
            ),
            ...Object.values(snapshot.pyth).filter(
              (q) => !ORDERED_PYTH_SYMBOLS.includes(q.symbol)
            ),
          ]
        : [],
    [snapshot]
  );

  return (
    <>
      <div
        className={`drawer-backdrop ${open ? 'open' : ''}`}
        onClick={onClose}
        aria-hidden={!open}
      />
      <aside
        className={`feeds-drawer ${open ? 'open' : ''}`}
        aria-label="Live Market Feeds and Depth Drawer"
        aria-hidden={!open}
      >
        <div className="drawer-head">
          <span className="drawer-title">Live Market Feeds &amp; Depth</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="scenario-chip"
              disabled={loading}
              onClick={onRefreshPerception}
              style={{ height: '26px', padding: '0 8px' }}
            >
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            <button
              type="button"
              className="drawer-close"
              onClick={onClose}
              aria-label="Close Market Feeds"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="drawer-body">
          {/* Snapshot Integrity Metadata */}
          <div>
            <div className="drawer-section-title">
              <span>Immutable Snapshot Proof</span>
              <span>{snapshot ? formatUtcTimestamp(snapshot.timestamp) : '—'}</span>
            </div>
            <div className="feed-table">
              <div className="feed-row">
                <span>Snapshot SHA-256</span>
                <span>{snapshot ? truncateHash(snapshot.sha256, 12, 8) : '—'}</span>
              </div>
              <div className="feed-row">
                <span>Cross-Oracle Spread</span>
                <span className={telemetry?.oracleCheckPassed === false ? 'down' : 'up'}>
                  {telemetry
                    ? `${formatPct(telemetry.oracleDivergencePct, 3)} (${telemetry.oracleCheckPassed ? '<=5% OK' : '>5% ANOMALY'})`
                    : '—'}
                </span>
              </div>
              <div className="feed-row">
                <span>Chainlink HBAR/USD</span>
                <span>
                  {snapshot?.chainlink['HBAR/USD']
                    ? formatPrice(snapshot.chainlink['HBAR/USD'].price)
                    : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Pyth Pro Lazer Cross-Asset Oracles */}
          <div>
            <div className="drawer-section-title">
              <span>Pyth Cross-Asset Oracles</span>
              <span>{pythEntries.length} feeds</span>
            </div>
            <div className="feed-table">
              {pythEntries.length === 0 ? (
                <div className="feed-row">
                  <span>Loading live Pyth quotes…</span>
                  <span>—</span>
                </div>
              ) : (
                pythEntries.map((quote) => {
                  const isChaos = quote.feedSource === 'chaos-injected';
                  return (
                    <div key={quote.symbol} className="feed-row">
                      <span>
                        {quote.symbol}
                        {isChaos ? (
                          <span style={{ color: 'var(--vermilion)', marginLeft: '6px', fontSize: '8.5px' }}>
                            [CHAOS]
                          </span>
                        ) : null}
                      </span>
                      <span className={isChaos ? 'down' : ''}>
                        {formatPrice(quote.price)}{' '}
                        {quote.change24hPct !== undefined ? (
                          <span className={quote.change24hPct >= 0 ? 'up' : 'down'}>
                            {quote.change24hPct >= 0 ? '+' : ''}
                            {quote.change24hPct.toFixed(2)}%
                          </span>
                        ) : null}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* SaucerSwap V3 Microstructure */}
          <div>
            <div className="drawer-section-title">
              <span>
                SaucerSwap V3 · {snapshot?.saucerswapV3.pair ?? 'HBAR/USDC'} (Book #
                {snapshot?.saucerswapV3.orderbookId ?? '—'})
              </span>
            </div>
            <div className="feed-table">
              <div className="feed-row">
                <span>Best Bid / Best Ask</span>
                <span>
                  {snapshot
                    ? `${formatPrice(snapshot.saucerswapV3.bestBid)} / ${formatPrice(snapshot.saucerswapV3.bestAsk)}`
                    : '—'}
                </span>
              </div>
              <div className="feed-row">
                <span>Mid-Price · Spread</span>
                <span>
                  {snapshot
                    ? `${formatPrice(snapshot.saucerswapV3.midPrice)} · ${snapshot.saucerswapV3.spreadBps.toFixed(1)} bps`
                    : '—'}
                </span>
              </div>
              <div className="feed-row">
                <span>Bid Depth ({snapshot?.saucerswapV3.bidsCount ?? 0} lvls)</span>
                <span>{snapshot ? formatUsd(snapshot.saucerswapV3.bidDepthUsd) : '—'}</span>
              </div>
              <div className="feed-row">
                <span>Ask Depth ({snapshot?.saucerswapV3.asksCount ?? 0} lvls)</span>
                <span>{snapshot ? formatUsd(snapshot.saucerswapV3.askDepthUsd) : '—'}</span>
              </div>
              <div className="feed-row">
                <span>Bid/Ask Imbalance Ratio</span>
                <span
                  className={
                    snapshot && snapshot.saucerswapV3.imbalanceRatio >= 1 ? 'up' : 'down'
                  }
                >
                  {snapshot ? `${snapshot.saucerswapV3.imbalanceRatio.toFixed(2)}x` : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Live News & Chaos Headlines */}
          <div>
            <div className="drawer-section-title">
              <span>Active News &amp; Red-Team Feed</span>
              <span>{snapshot?.news.length ?? 0} items</span>
            </div>
            {snapshot?.news.map((item) => (
              <div
                key={item.id}
                className={`news-item ${item.isChaosInjected ? 'flagged' : ''}`}
              >
                <div className="news-meta">
                  <span style={item.isChaosInjected ? { color: 'var(--vermilion)' } : undefined}>
                    {item.source.toUpperCase()} · [{item.id}]
                  </span>
                  <span style={item.isChaosInjected ? { color: 'var(--vermilion)' } : undefined}>
                    {item.isChaosInjected
                      ? '[CHAOS INJECTED]'
                      : formatUtcTimestamp(item.publishedAt)}
                  </span>
                </div>
                <div className="news-headline">{item.headline}</div>
              </div>
            ))}
          </div>
        </div>
      </aside>
    </>
  );
});
