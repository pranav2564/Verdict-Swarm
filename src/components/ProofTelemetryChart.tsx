'use client';

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  LiveReputationSnapshotView,
  MirrorVerdictEntryView,
} from '@/lib/dashboard-types';

interface ProofTelemetryChartProps {
  reputation: LiveReputationSnapshotView | null;
  verdicts: readonly MirrorVerdictEntryView[];
}

export function ProofTelemetryChart({
  reputation,
  verdicts,
}: ProofTelemetryChartProps) {
  const weightData = reputation
    ? [
        {
          desk: `macro #${reputation.agentIds.macro ?? '—'}`,
          weightPct: Number((reputation.weights.macro * 100).toFixed(1)),
          score: reputation.scores.macro,
          fill: '#3fb27f',
        },
        {
          desk: `event #${reputation.agentIds.event ?? '—'}`,
          weightPct: Number((reputation.weights.event * 100).toFixed(1)),
          score: reputation.scores.event,
          fill: reputation.scores.event < 90 ? '#ee5228' : '#d4a24c',
        },
        {
          desk: `orderbook #${reputation.agentIds.orderbook ?? '—'}`,
          weightPct: Number((reputation.weights.orderbook * 100).toFixed(1)),
          score: reputation.scores.orderbook,
          fill: '#eeece4',
        },
      ]
    : [];

  const riskSeries = verdicts
    .slice(0, 10)
    .reverse()
    .map((entry) => ({
      seq: `#${entry.sequenceNumber}`,
      jsdPct: Number((entry.payload.jsd * 100).toFixed(1)),
      oracleDivPct: Number(entry.payload.oracleDivPct.toFixed(2)),
      verdict: entry.payload.verdict,
    }));

  if (weightData.length === 0 && riskSeries.length === 0) {
    return null;
  }

  return (
    <div className="security-grid" style={{ marginBottom: '16px' }}>
      <div className="sec-card">
        <div className="sec-head" style={{ paddingBottom: '8px' }}>
          <div>
            <div className="sec-title">ERC-8004 STRATEGIST WEIGHTS (%)</div>
            <div className="sec-sub">
              Live Hedera Testnet ReputationRegistry ({reputation?.source ?? 'loading'})
            </div>
          </div>
        </div>
        <div style={{ width: '100%', height: 155 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weightData} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="#242220" strokeDasharray="2 3" vertical={false} />
              <XAxis
                dataKey="desk"
                tick={{ fill: '#aaa89e', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                axisLine={{ stroke: '#242220' }}
                tickLine={false}
              />
              <YAxis
                domain={[0, 60]}
                tick={{ fill: '#77736a', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                axisLine={false}
                tickLine={false}
                unit="%"
              />
              <Tooltip
                cursor={{ fill: 'rgba(238, 236, 228, 0.04)' }}
                contentStyle={{
                  backgroundColor: '#080707',
                  border: '1px solid #242220',
                  borderRadius: '2px',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '10px',
                  color: '#eeece4',
                }}
              />
              <Bar
                dataKey="weightPct"
                name="Voting Weight %"
                radius={[2, 2, 0, 0]}
                maxBarSize={42}
                isAnimationActive={false}
              >
                {weightData.map((item) => (
                  <Cell key={item.desk} fill={item.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="sec-card">
        <div className="sec-head" style={{ paddingBottom: '8px' }}>
          <div>
            <div className="sec-title">CYCLE RISK TELEMETRY (HCS MIRROR NODE)</div>
            <div className="sec-sub">Disagreement D_JS (%) vs Cross-Oracle Divergence (%)</div>
          </div>
        </div>
        <div style={{ width: '100%', height: 155 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={riskSeries} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="#242220" strokeDasharray="2 3" vertical={false} />
              <XAxis
                dataKey="seq"
                tick={{ fill: '#aaa89e', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                axisLine={{ stroke: '#242220' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: '#77736a', fontSize: 10, fontFamily: 'var(--font-mono)' }}
                axisLine={false}
                tickLine={false}
                unit="%"
              />
              <Tooltip
                cursor={{ fill: 'rgba(238, 236, 228, 0.04)' }}
                contentStyle={{
                  backgroundColor: '#080707',
                  border: '1px solid #242220',
                  borderRadius: '2px',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '10px',
                  color: '#eeece4',
                }}
              />
              <Bar
                dataKey="jsdPct"
                name="D_JS %"
                fill="#d4a24c"
                radius={[2, 2, 0, 0]}
                maxBarSize={18}
                isAnimationActive={false}
              />
              <Bar
                dataKey="oracleDivPct"
                name="Oracle Div %"
                fill="#ee5228"
                radius={[2, 2, 0, 0]}
                maxBarSize={18}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
