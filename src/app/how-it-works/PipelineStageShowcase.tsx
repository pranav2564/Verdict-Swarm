'use client';

import { useState } from 'react';

type StageNum = 1 | 2 | 3 | 4;

const PIPELINE_TABS = [
  [1, '01', 'Live Perception'],
  [2, '02', '3 Blind Desks'],
  [3, '03', 'Red-Team & EVOI Gate'],
  [4, '04', 'Math & Hedera Settlement'],
] as const;

export function PipelineStageShowcase() {
  const [activeStage, setActiveStage] = useState<StageNum>(1);

  return (
    <>
      <div className="hiw-pipeline-flow-bar" role="tablist" aria-label="Pipeline Stages">
        {PIPELINE_TABS.map(([num, code, label]) => (
          <button
            key={code}
            type="button"
            className={`hiw-flow-tab ${activeStage === num ? 'active' : ''}`}
            role="tab"
            aria-selected={activeStage === num}
            onClick={() => setActiveStage(num)}
          >
            <span className="hiw-flow-num">{code}</span>
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="hiw-pipeline-grid">
        {/* Stage 01 */}
        <article
          className={`hiw-stage-card ${activeStage === 1 ? 'highlighted' : ''}`}
          onClick={() => setActiveStage(1)}
        >
          <div className="hiw-stage-head">
            <div className="hiw-stage-id">
              <span className="hiw-stage-num">01</span>
              <h3 className="hiw-stage-title">Live Perception</h3>
            </div>
            <span className="hiw-stage-tag">SHA-256 MarketSnapshot</span>
          </div>
          <p className="hiw-stage-desc">
            Builds an immutable SHA-256 <code>MarketSnapshot</code> from live multi-source feeds
            before any agent runs, locking every price and headline to a verifiable hash.
          </p>
          <div className="hiw-stage-chips">
            <span className="hiw-mono-chip">Pyth Pro Lazer</span>
            <span className="hiw-mono-chip">Chainlink Hedera Testnet</span>
            <span className="hiw-mono-chip">SaucerSwap V3 Depth</span>
            <span className="hiw-mono-chip">CoinDesk RSS</span>
          </div>
        </article>

        {/* Stage 02 */}
        <article
          className={`hiw-stage-card ${activeStage === 2 ? 'highlighted' : ''}`}
          onClick={() => setActiveStage(2)}
        >
          <div className="hiw-stage-head">
            <div className="hiw-stage-id">
              <span className="hiw-stage-num">02</span>
              <h3 className="hiw-stage-title">3 Blind Desks</h3>
            </div>
            <span className="hiw-stage-tag">Isolated Reasoning</span>
          </div>
          <p className="hiw-stage-desc">
            Macro, News Event, and Orderbook desks run in strict isolation and emit{' '}
            <code>[src:...]</code> provenance-tagged JSON so fake news cannot contaminate Macro or
            Orderbook.
          </p>
          <div className="hiw-stage-chips">
            <span className="hiw-mono-chip">macro.verdictswarm.eth</span>
            <span className="hiw-mono-chip">event.verdictswarm.eth</span>
            <span className="hiw-mono-chip">orderbook.verdictswarm.eth</span>
          </div>
        </article>

        {/* Stage 03 */}
        <article
          className={`hiw-stage-card ${activeStage === 3 ? 'highlighted' : ''}`}
          onClick={() => setActiveStage(3)}
        >
          <div className="hiw-stage-head">
            <div className="hiw-stage-id">
              <span className="hiw-stage-num">03</span>
              <h3 className="hiw-stage-title">Red-Team &amp; EVOI Gate</h3>
            </div>
            <span className="hiw-stage-tag">Falsification + x402</span>
          </div>
          <p className="hiw-stage-desc">
            Free <strong>$0</strong> checks verify every <code>[src:...]</code> number and enforce
            a <strong>&le; 5.0%</strong> cross-oracle ceiling. Pays <strong>0.25 HBAR</strong> via
            Blocky402 (x402) for CoinTelegraph + Decrypt wire corroboration only when{' '}
            <strong>EVOI &gt; fee</strong>.
          </p>
          <div className="hiw-stage-chips">
            <span className="hiw-mono-chip">&le; 5.0% Oracle Ceiling</span>
            <span className="hiw-mono-chip">Blocky402 &middot; 0.25 HBAR</span>
            <span className="hiw-mono-chip">CoinTelegraph + Decrypt</span>
          </div>
        </article>

        {/* Stage 04 */}
        <article
          className={`hiw-stage-card ${activeStage === 4 ? 'highlighted' : ''}`}
          onClick={() => setActiveStage(4)}
        >
          <div className="hiw-stage-head">
            <div className="hiw-stage-id">
              <span className="hiw-stage-num">04</span>
              <h3 className="hiw-stage-title">Deterministic Math &amp; 3-Tier Hedera Settlement</h3>
            </div>
            <span className="hiw-stage-tag">HAK v4 &middot; ENSv2</span>
          </div>
          <p className="hiw-stage-desc">
            Pure TypeScript computes USD size <strong>S*</strong> and routes through Hedera Agent
            Kit v4 <code>AbstractPolicy</code> against live Sepolia ENSv2 caps (
            <code>risk.max_notional</code>):
          </p>
          <div className="hiw-tier-list">
            <div className="hiw-tier-row">
              <span className="hiw-tier-cond jade">&le; Autonomy Cap</span>
              <span className="hiw-tier-out">&rarr; Live SaucerSwap V2 AMM Swap</span>
            </div>
            <div className="hiw-tier-row">
              <span className="hiw-tier-cond brass">&gt; Autonomy Cap</span>
              <span className="hiw-tier-out">
                &rarr; Hedera Native Scheduled Tx (Human Co-Sign + RETURN_BYTES)
              </span>
            </div>
            <div className="hiw-tier-row">
              <span className="hiw-tier-cond vermilion">Trap / Spoof</span>
              <span className="hiw-tier-out">
                &rarr; Hard Block ($0 lost) + HCS Audit Trace + ERC-8004 Reputation Slash
              </span>
            </div>
          </div>
        </article>
      </div>
    </>
  );
}
