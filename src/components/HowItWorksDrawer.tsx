'use client';

import {
  GLOSSARY_ITEMS,
  JUDGE_MISSIONS,
  SCENARIO_BRIEFS,
  type ScenarioPreviewKey,
} from '@/lib/guide-content';

interface HowItWorksDrawerProps {
  open: boolean;
  onClose: () => void;
}

const ORDERED_SCENARIO_KEYS: readonly ScenarioPreviewKey[] = [
  'A',
  'B1',
  'B2',
  'C',
  'CUSTOM',
  'AUTORUN',
  'EAC',
];

export function HowItWorksDrawer({ open, onClose }: HowItWorksDrawerProps) {
  return (
    <>
      <div
        className={`drawer-backdrop ${open ? 'open' : ''}`}
        onClick={onClose}
        aria-hidden={!open}
      />
      <aside
        className={`feeds-drawer guide-drawer ${open ? 'open' : ''}`}
        aria-label="Verdict Swarm How It Works Guide"
        aria-hidden={!open}
      >
        <div className="drawer-head">
          <span className="drawer-title">How Verdict Swarm Works</span>
          <button
            type="button"
            className="drawer-close"
            onClick={onClose}
            aria-label="Close How It Works Guide"
          >
            ✕
          </button>
        </div>

        <div className="drawer-body">
          {/* 1. 4-Step Demo Walkthrough */}
          <div>
            <div className="drawer-section-title">
              <span>Quick Start · 4 Proofs</span>
              <span>LLMs Never Size or Sign</span>
            </div>
            <div className="guide-step-list">
              {JUDGE_MISSIONS.map((m) => (
                <div key={m.id} className="guide-step-row">
                  <span className="guide-step-num">{m.stepNum}</span>
                  <div>
                    <div className="guide-step-title">
                      {m.title}{' '}
                      <span className="guide-step-meta">
                        ({m.actionLabel} · {m.estDuration})
                      </span>
                    </div>
                    <div className="guide-step-desc">{m.subtitle}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 2. Controls Reference */}
          <div>
            <div className="drawer-section-title">
              <span>Scenario Controls</span>
              <span>Live Testnet Timing</span>
            </div>
            <div className="guide-list">
              {ORDERED_SCENARIO_KEYS.map((key) => {
                const brief = SCENARIO_BRIEFS[key];
                return (
                  <div key={key} className="news-item" style={{ marginBottom: 0 }}>
                    <div className="news-meta">
                      <span style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>
                        {brief.label}
                      </span>
                      <span>{brief.estDuration}</span>
                    </div>
                    <div className="guide-item-copy">{brief.summary}</div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. Compact Glossary */}
          <div>
            <div className="drawer-section-title">
              <span>Glossary</span>
              <span>{GLOSSARY_ITEMS.length} terms</span>
            </div>
            <div className="guide-glossary">
              {GLOSSARY_ITEMS.map((item) => (
                <div key={item.term} className="guide-glossary-row">
                  <div className="guide-glossary-term">{item.term}</div>
                  <div className="guide-glossary-def">{item.meaning}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
