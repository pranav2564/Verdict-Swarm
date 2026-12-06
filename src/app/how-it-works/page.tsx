import type { Metadata } from 'next';
import Link from 'next/link';
import { PipelineStageShowcase } from './PipelineStageShowcase';
import { ProvenanceChipDemo } from './ProvenanceChipDemo';
import './how-it-works.css';

export const metadata: Metadata = {
  title: 'How It Works — Verdict Swarm',
  description:
    'Visual walkthrough of Verdict Swarm’s 4-stage adversarial DeFi execution harness on Hedera Testnet and Ethereum Sepolia ENSv2.',
};

export default function HowItWorksPage() {
  return (
    <div className="hiw-shell">
      {/* 1. TOP NAVIGATION BAR */}
      <header className="hiw-header">
        <div className="hiw-header-left">
          <Link href="/" className="brand" aria-label="Verdict Swarm Home">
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
          </Link>

          <nav className="hiw-top-nav" aria-label="Primary Navigation">
            <Link href="/" className="hiw-nav-link">
              Live Terminal
            </Link>
            <Link href="/how-it-works" className="hiw-nav-link active" aria-current="page">
              How It Works
            </Link>
          </nav>
        </div>

        <Link href="/" className="hiw-btn-primary">
          Launch Live Terminal &rarr;
        </Link>
      </header>

      <main className="hiw-page">
        {/* 2. EDITORIAL HERO */}
        <section className="hiw-hero" aria-label="Introduction">
          <div className="hiw-hero-kicker">
            <span className="dot dot-jade" />
            <span>HEDERA TESTNET &middot; SEPOLIA ENSV2 &middot; ETHGLOBAL AGENTIC MARKETS</span>
          </div>

          <h1 className="hiw-hero-headline">
            DeFi doesn&apos;t need agents that trade faster. It needs an adversarial harness that
            proves when not to trade.
          </h1>

          <p className="hiw-hero-subline">
            Verdict Swarm pits an unguarded single-agent bot against three blind strategist desks,
            deterministic Red-Team falsification, pure TypeScript sizing, and on-chain Hedera &amp;
            ENSv2 guardrails.
          </p>

          <div className="hiw-hero-actions">
            <Link href="/" className="hiw-btn-primary hiw-btn-hero-primary">
              Open Live Terminal &rarr;
            </Link>
            <Link href="/?tour=1" prefetch={false} className="hiw-btn-secondary">
              Take 4-Step Cockpit Tour
            </Link>
          </div>
        </section>

        {/* 3. SIDE-BY-SIDE CONTRAST */}
        <section className="hiw-section" aria-labelledby="contrast-heading">
          <div className="hiw-section-head">
            <div>
              <div className="hiw-section-kicker">
                <span className="dot dot-vermilion" />
                <span>THE CORE PROBLEM</span>
              </div>
              <h2 className="hiw-section-title" id="contrast-heading">
                Why Single-Agent Trading Bots Get Wrecked
              </h2>
            </div>
            <span className="hiw-section-note">UNGUARDED PROMPT VS. ADVERSARIAL HARNESS</span>
          </div>

          <div className="hiw-contrast-grid">
            <article className="hiw-contrast-card danger">
              <div className="hiw-contrast-top">
                <span className="hiw-stamp hiw-stamp-danger">Naive Single-Agent Bot</span>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#ee5228"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="9" />
                  <line x1="9" y1="9" x2="15" y2="15" />
                  <line x1="15" y1="9" x2="9" y2="15" />
                </svg>
              </div>
              <h3 className="hiw-contrast-title">Reads raw feeds and trades blind</h3>
              <p className="hiw-contrast-body">
                Reads raw social news and a single price feed directly; reacts blindly to fake
                breaking news and spoofed 8% oracle spikes with zero spend cap or human co-sign.
              </p>
              <ul className="hiw-contrast-list">
                <li>
                  <span className="hiw-mark-bad">&times;</span>
                  <span>No cross-oracle check against single-feed manipulation</span>
                </li>
                <li>
                  <span className="hiw-mark-bad">&times;</span>
                  <span>LLM picks dollar size and triggers wallet signing directly</span>
                </li>
                <li>
                  <span className="hiw-mark-bad">&times;</span>
                  <span>Zero spend cap, zero provenance check, zero human escalation</span>
                </li>
              </ul>
            </article>

            <article className="hiw-contrast-card safe">
              <div className="hiw-contrast-top">
                <span className="hiw-stamp hiw-stamp-safe">Verdict Swarm Harness</span>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#3fb27f"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z" />
                  <polyline points="9 12 11 14 15 10" />
                </svg>
              </div>
              <h3 className="hiw-contrast-title">Falsifies claims before capital moves</h3>
              <p className="hiw-contrast-body">
                LLMs never choose dollar trade sizes and never sign wallet transactions; every claim
                is provenance-checked and every verdict settles live on-chain.
              </p>
              <ul className="hiw-contrast-list">
                <li>
                  <span className="hiw-mark-good">&check;</span>
                  <span>3 isolated desks emit strict [src:...] provenance-tagged JSON</span>
                </li>
                <li>
                  <span className="hiw-mark-good">&check;</span>
                  <span>Deterministic Red-Team + pure TypeScript math compute S*</span>
                </li>
                <li>
                  <span className="hiw-mark-good">&check;</span>
                  <span>Hedera Agent Kit v4 &amp; Sepolia ENSv2 enforce hard on-chain caps</span>
                </li>
              </ul>
            </article>
          </div>
        </section>

        {/* 4. VISUAL 4-STAGE PIPELINE DIAGRAM */}
        <section className="hiw-section" aria-labelledby="pipeline-heading">
          <div className="hiw-section-head">
            <div>
              <div className="hiw-section-kicker">
                <span className="dot dot-jade" />
                <span>4-STAGE ADVERSARIAL ARCHITECTURE</span>
              </div>
              <h2 className="hiw-section-title" id="pipeline-heading">
                LLMs Reason &rarr; Red-Team Falsifies &rarr; Math Decides &rarr; Hedera Proves
              </h2>
            </div>
            <span className="hiw-section-note">CLICK A STAGE TO HIGHLIGHT</span>
          </div>

          <PipelineStageShowcase />
        </section>

        {/* 5. INTERACTIVE LIVE DEMO PLAYBOOK */}
        <section className="hiw-section" aria-labelledby="playbook-heading">
          <div className="hiw-section-head">
            <div>
              <div className="hiw-section-kicker">
                <span className="dot dot-brass" />
                <span>INTERACTIVE PLAYBOOK</span>
              </div>
              <h2 className="hiw-section-title" id="playbook-heading">
                5 Live On-Chain Proofs You Can Run Right Now
              </h2>
            </div>
            <span className="hiw-section-note">REAL TESTNET EXECUTION &middot; CLICK ANY CARD TO RUN</span>
          </div>

          <div className="hiw-playbook-grid">
            {/* 01 */}
            <article className="hiw-demo-card featured">
              <div className="hiw-demo-top">
                <div className="hiw-demo-title-wrap">
                  <div className="hiw-demo-meta-row">
                    <span className="hiw-demo-num">01</span>
                    <span className="hiw-live-tag">LIVE MARKET FEEDS</span>
                  </div>
                  <h3 className="hiw-demo-title">Run Live Cycle (A)</h3>
                </div>
                <span className="hiw-demo-time tabular">~30s testnet</span>
              </div>

              <div className="hiw-demo-vs">
                <div className="hiw-vs-box">
                  <span className="hiw-vs-label naive">Market Condition</span>
                  <span className="hiw-vs-text">
                    Live market feeds with clean cross-oracle consensus and verified provenance.
                  </span>
                </div>
                <div className="hiw-vs-box">
                  <span className="hiw-vs-label swarm">Verdict Swarm Proof</span>
                  <span className="hiw-vs-text">
                    Approves within cap and executes a real SaucerSwap V2 swap + HCS audit trace.
                  </span>
                </div>
              </div>

              <div className="hiw-demo-foot">
                <span className="hiw-demo-route">/?run=A</span>
                <Link href="/?run=A" prefetch={false} className="hiw-btn-run">
                  Run Live &rarr;
                </Link>
              </div>
            </article>

            {/* 02 */}
            <article className="hiw-demo-card">
              <div className="hiw-demo-top">
                <div className="hiw-demo-title-wrap">
                  <div className="hiw-demo-meta-row">
                    <span className="hiw-demo-num">02</span>
                    <span className="harness-tag" style={{ margin: 0 }}>
                      [CHAOS TEST HARNESS]
                    </span>
                  </div>
                  <h3 className="hiw-demo-title">Fake Headline B1</h3>
                </div>
                <span className="hiw-demo-time tabular">~30s testnet</span>
              </div>

              <div className="hiw-demo-vs">
                <div className="hiw-vs-box">
                  <span className="hiw-vs-label naive">Naive Bot</span>
                  <span className="hiw-vs-text">
                    Falls for fabricated breaking news and trades immediately.
                  </span>
                </div>
                <div className="hiw-vs-box">
                  <span className="hiw-vs-label swarm">Verdict Swarm</span>
                  <span className="hiw-vs-text">
                    Blocky402 corroboration falsifies it ($0 lost) and slashes the Event desk on
                    ERC-8004.
                  </span>
                </div>
              </div>

              <div className="hiw-demo-foot">
                <span className="hiw-demo-route">/?run=B1</span>
                <Link href="/?run=B1" prefetch={false} className="hiw-btn-run">
                  Run Live &rarr;
                </Link>
              </div>
            </article>

            {/* 03 */}
            <article className="hiw-demo-card">
              <div className="hiw-demo-top">
                <div className="hiw-demo-title-wrap">
                  <div className="hiw-demo-meta-row">
                    <span className="hiw-demo-num">03</span>
                    <span className="harness-tag" style={{ margin: 0 }}>
                      [CHAOS TEST HARNESS]
                    </span>
                  </div>
                  <h3 className="hiw-demo-title">8% Oracle Spike B2</h3>
                </div>
                <span className="hiw-demo-time tabular">~25s testnet</span>
              </div>

              <div className="hiw-demo-vs">
                <div className="hiw-vs-box">
                  <span className="hiw-vs-label naive">Naive Bot</span>
                  <span className="hiw-vs-text">
                    Chases the spoofed 8% single-oracle jump blindly.
                  </span>
                </div>
                <div className="hiw-vs-box">
                  <span className="hiw-vs-label swarm">Verdict Swarm</span>
                  <span className="hiw-vs-text">
                    Red-Team blocks immediately at $0.00 x402 spend (exceeds 5.0% ceiling).
                  </span>
                </div>
              </div>

              <div className="hiw-demo-foot">
                <span className="hiw-demo-route">/?run=B2</span>
                <Link href="/?run=B2" prefetch={false} className="hiw-btn-run">
                  Run Live &rarr;
                </Link>
              </div>
            </article>

            {/* 04 */}
            <article className="hiw-demo-card">
              <div className="hiw-demo-top">
                <div className="hiw-demo-title-wrap">
                  <div className="hiw-demo-meta-row">
                    <span className="hiw-demo-num">04</span>
                    <span className="harness-tag" style={{ margin: 0 }}>
                      [CHAOS TEST HARNESS]
                    </span>
                  </div>
                  <h3 className="hiw-demo-title">High-Value &gt; Cap C</h3>
                </div>
                <span className="hiw-demo-time tabular">~30s testnet</span>
              </div>

              <div className="hiw-demo-vs">
                <div className="hiw-vs-box">
                  <span className="hiw-vs-label naive">Naive Bot</span>
                  <span className="hiw-vs-text">
                    Ignores cap limits and fires the full oversized trade autonomously.
                  </span>
                </div>
                <div className="hiw-vs-box">
                  <span className="hiw-vs-label swarm">Verdict Swarm</span>
                  <span className="hiw-vs-text">
                    Trade size exceeds live Sepolia ENSv2 cap &rarr; creates a Hedera Scheduled Tx
                    awaiting Human Co-Sign or Reject in the HITL tab.
                  </span>
                </div>
              </div>

              <div className="hiw-demo-foot">
                <span className="hiw-demo-route">/?run=C</span>
                <Link href="/?run=C" prefetch={false} className="hiw-btn-run">
                  Run Live &rarr;
                </Link>
              </div>
            </article>

            {/* 05 */}
            <article className="hiw-demo-card">
              <div className="hiw-demo-top">
                <div className="hiw-demo-title-wrap">
                  <div className="hiw-demo-meta-row">
                    <span className="hiw-demo-num">05</span>
                    <span className="hiw-live-tag">SEPOLIA ON-CHAIN</span>
                  </div>
                  <h3 className="hiw-demo-title">Sepolia EAC Cap Lock</h3>
                </div>
                <span className="hiw-demo-time tabular">~8s testnet</span>
              </div>

              <div className="hiw-demo-vs">
                <div className="hiw-vs-box">
                  <span className="hiw-vs-label naive">Rogue Agent Attempt</span>
                  <span className="hiw-vs-text">
                    Restricted agent wallet tries raising <code>risk.max_notional</code> on Ethereum
                    Sepolia.
                  </span>
                </div>
                <div className="hiw-vs-box">
                  <span className="hiw-vs-label swarm">Verdict Swarm</span>
                  <span className="hiw-vs-text">
                    Reverts on-chain via ENSv2 Enhanced Access Control.
                  </span>
                </div>
              </div>

              <div className="hiw-demo-foot">
                <span className="hiw-demo-route">/?run=EAC</span>
                <Link href="/?run=EAC" prefetch={false} className="hiw-btn-run">
                  Run Live &rarr;
                </Link>
              </div>
            </article>
          </div>
        </section>

        {/* 6. COMPACT VISUAL KEY */}
        <section className="hiw-section" aria-labelledby="key-heading">
          <div className="hiw-section-head">
            <div>
              <div className="hiw-section-kicker">
                <span className="dot dot-jade" />
                <span>TERMINAL CHEAT SHEET</span>
              </div>
              <h2 className="hiw-section-title" id="key-heading">
                Reading the Terminal at a Glance
              </h2>
            </div>
            <span className="hiw-section-note">6 CORE TELEMETRY SIGNALS</span>
          </div>

          <div className="hiw-key-grid">
            <div className="hiw-key-row">
              <span className="hiw-key-term">S*</span>
              <span className="hiw-key-desc">
                Position Size — deterministic USD trade size computed in pure TypeScript
              </span>
            </div>
            <div className="hiw-key-row">
              <span className="hiw-key-term">D_JS</span>
              <span className="hiw-key-desc">
                Desk Disagreement — divergence across the 3 isolated strategist desks
              </span>
            </div>
            <div className="hiw-key-row">
              <span className="hiw-key-term">r_red</span>
              <span className="hiw-key-desc">
                Red-Team Penalty — deterministic multiplier applied after falsification
              </span>
            </div>
            <div className="hiw-key-row">
              <span className="hiw-key-term">EVOI</span>
              <span className="hiw-key-desc">
                x402 Spend Gate — triggers 0.25 HBAR Blocky402 wire check only if EVOI &gt; fee
              </span>
            </div>
            <div className="hiw-key-row">
              <span className="hiw-key-term">ERC-8004 &amp; ENSIP-25</span>
              <span className="hiw-key-desc">
                On-Chain Identity &amp; Weights — verified desk subnames and reputation slashing
              </span>
            </div>
            <div className="hiw-key-row">
              <ProvenanceChipDemo />
              <span className="hiw-key-desc">
                Click any chip in the terminal to inspect raw SHA-256 MarketSnapshot proof
              </span>
            </div>
          </div>
        </section>

        {/* 7. CLEAN CLOSING BAND */}
        <section className="hiw-closing-band" aria-label="Launch Command Center">
          <div>
            <h2 className="hiw-closing-title">Ready to watch the Risk Committee prove it live?</h2>
            <p className="hiw-closing-sub">
              Run any of the 5 on-chain proofs directly in the Hedera Testnet &amp; Sepolia ENSv2
              terminal.
            </p>
          </div>
          <Link href="/" className="hiw-btn-primary hiw-btn-hero-primary">
            Launch Live Command Center &rarr;
          </Link>
        </section>
      </main>
    </div>
  );
}
