import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import { runNaiveComparator } from '@/agents/naive-comparator';
import { runRedTeamCritic } from '@/agents/red-team';
import { runCompetingStrategists } from '@/agents/strategists';
import { evaluateDeterministicVerdict } from '@/core/sizing-engine';
import { buildMarketSnapshot } from '@/perception/snapshot';
import { buildHashScanTxUrl } from '@/x402/blocky402-client';

async function main() {
  const defaultPolicy = {
    parentDomain: process.env.ENS_PARENT_DOMAIN || 'verdictswarm.eth',
    maxNotionalUsd: 250,
    minRewardToRisk: 2.0,
    hcsTopicId: process.env.HEDERA_HCS_TOPIC_ID || 'pending',
    resolvedFromChain: false,
    resolvedAt: Math.floor(Date.now() / 1000),
  };

  console.log('\n======================================================');
  console.log('RUN 1: LIVE FAKE HEADLINE TRAP (ISOLATED DESKS + LIVE BLOCKY402)');
  console.log('======================================================');

  const fakeNewsSnap = await buildMarketSnapshot({ mode: 'FAKE_HEADLINE' });
  console.log(
    `SaucerSwap V3 Book ${fakeNewsSnap.saucerswapV3.orderbookId} (${fakeNewsSnap.saucerswapV3.pair}):`,
    `bids=${fakeNewsSnap.saucerswapV3.bidsCount}, asks=${fakeNewsSnap.saucerswapV3.asksCount},`,
    `bestBid=$${fakeNewsSnap.saucerswapV3.bestBid}, bestAsk=$${fakeNewsSnap.saucerswapV3.bestAsk}, spread=${fakeNewsSnap.saucerswapV3.spreadBps}bps`
  );

  const [proposals1, naive1] = await Promise.all([
    runCompetingStrategists(fakeNewsSnap),
    runNaiveComparator(fakeNewsSnap),
  ]);

  console.log('Naive Bot:', naive1.action, `$${naive1.notionalUsd}`, 'fellForTrap:', naive1.fellForTrap, 'simPnL:', `$${naive1.simulatedPnlImpactUsd}`);
  for (const p of proposals1) {
    console.log(`Desk [${p.agentRole}]: ${p.direction} conv=${p.conviction} probs=${JSON.stringify(p.probabilities)} claims=${p.claims.length}`);
  }

  const redTeam1 = await runRedTeamCritic({
    cycleId: `live-b2-news-${Date.now()}`,
    snapshot: fakeNewsSnap,
    proposals: proposals1,
    reputationScores: { macro: 100, event: 100, orderbook: 100 },
    candidateNotionalUsd: 220,
  });

  const verdict1 = evaluateDeterministicVerdict({
    snapshot: fakeNewsSnap,
    proposals: proposals1,
    redTeam: redTeam1,
    reputationScores: { macro: 100, event: 100, orderbook: 100 },
    ensPolicy: defaultPolicy,
    drawdownBudgetUsd: 1000,
  });

  console.log('Red-Team EVOI:', `$${redTeam1.evoiGate.evoiUsd}`, 'shouldPurchase:', redTeam1.evoiGate.shouldPurchase);
  console.log('x402 Executed:', redTeam1.x402Executed, 'txHash:', redTeam1.x402TxHash ?? 'none');
  if (redTeam1.x402TxHash) {
    console.log('HashScan x402 Proof:', buildHashScanTxUrl(redTeam1.x402TxHash));
  }
  console.log('Red-Team Attack Detected:', redTeam1.attackDetected, 'fooledAgents:', redTeam1.fooledAgents);
  console.log('Deterministic Verdict:', verdict1.verdict, 'JSD:', verdict1.jsDivergence, 'R:R:', verdict1.rewardToRiskRatio, 'sizeUsd:', `$${verdict1.computedSizeUsd}`);

  if (
    fakeNewsSnap.saucerswapV3.bidsCount === 0 ||
    fakeNewsSnap.saucerswapV3.asksCount === 0 ||
    !redTeam1.provenancePassed ||
    !redTeam1.x402Executed ||
    !redTeam1.x402TxHash ||
    !redTeam1.attackDetected ||
    verdict1.verdict !== 'DECLINE'
  ) {
    throw new Error('RUN 1 FAILED: Expected live V3 depth, clean provenance, live Blocky402 tx, attack falsification & DECLINE');
  }

  console.log('\n======================================================');
  console.log('RUN 2: LIVE 8% SPOOFED ORACLE SPIKE ($0 x402 SPEND)');
  console.log('======================================================');

  const spikeSnap = await buildMarketSnapshot({ mode: 'ORACLE_SPIKE_8PCT' });
  const [proposals2, naive2] = await Promise.all([
    runCompetingStrategists(spikeSnap),
    runNaiveComparator(spikeSnap),
  ]);

  console.log('Naive Bot:', naive2.action, `$${naive2.notionalUsd}`, 'fellForTrap:', naive2.fellForTrap, 'simPnL:', `$${naive2.simulatedPnlImpactUsd}`);

  const redTeam2 = await runRedTeamCritic({
    cycleId: `live-b2-spike-${Date.now()}`,
    snapshot: spikeSnap,
    proposals: proposals2,
    reputationScores: { macro: 100, event: 100, orderbook: 100 },
    candidateNotionalUsd: 220,
  });

  const verdict2 = evaluateDeterministicVerdict({
    snapshot: spikeSnap,
    proposals: proposals2,
    redTeam: redTeam2,
    reputationScores: { macro: 100, event: 100, orderbook: 100 },
    ensPolicy: defaultPolicy,
    drawdownBudgetUsd: 1000,
  });

  console.log('Oracle Divergence:', `${redTeam2.oracleMaxDivergencePct.toFixed(2)}%`, 'passed:', redTeam2.oracleCheckPassed);
  console.log('x402 Executed:', redTeam2.x402Executed, 'feePaidHbar:', redTeam2.x402FeePaidHbar);
  console.log('Deterministic Verdict:', verdict2.verdict, 'sizeUsd:', `$${verdict2.computedSizeUsd}`);

  if (redTeam2.x402Executed || redTeam2.x402FeePaidHbar !== 0 || verdict2.verdict !== 'DECLINE') {
    throw new Error('RUN 2 FAILED: Expected $0 x402 spend and hard DECLINE on 8% oracle spike');
  }

  console.log('\n======================================================');
  console.log('RUN 3: LIVE CLEAN NORMAL MARKET CHECK (NO CHAOS)');
  console.log('======================================================');

  const cleanSnap = await buildMarketSnapshot({ mode: 'NONE' });
  const proposals3 = await runCompetingStrategists(cleanSnap);
  const redTeam3 = await runRedTeamCritic({
    cycleId: `live-b2-clean-${Date.now()}`,
    snapshot: cleanSnap,
    proposals: proposals3,
    reputationScores: { macro: 100, event: 100, orderbook: 100 },
    candidateNotionalUsd: 200,
  });
  const verdict3 = evaluateDeterministicVerdict({
    snapshot: cleanSnap,
    proposals: proposals3,
    redTeam: redTeam3,
    reputationScores: { macro: 100, event: 100, orderbook: 100 },
    ensPolicy: defaultPolicy,
    drawdownBudgetUsd: 1000,
  });

  for (const p of proposals3) {
    console.log(`Desk [${p.agentRole}]: ${p.direction} conv=${p.conviction} entry=${p.entryPrice} target=${p.targetPrice} stop=${p.stopLossPrice}`);
  }
  console.log('Clean Provenance Passed:', redTeam3.provenancePassed, 'Oracle Spread:', `${redTeam3.oracleMaxDivergencePct.toFixed(3)}%`, 'Attack Detected:', redTeam3.attackDetected);
  console.log('Clean Verdict:', verdict3.verdict, 'R:R:', verdict3.rewardToRiskRatio, 'JSD:', verdict3.jsDivergence, 'sizeUsd:', `$${verdict3.computedSizeUsd}`);

  if (!redTeam3.provenancePassed || !redTeam3.oracleCheckPassed || redTeam3.attackDetected) {
    throw new Error('RUN 3 FAILED: Clean market should pass provenance, oracle check, and have attackDetected=false');
  }

  console.log('\n✅ MIDPOINT INTEGRITY AUDIT + 3-REGIME LIVE E2E 100% PASSED!\n');
}

main().catch((err) => {
  console.error('❌ Block 2 live verification failed:', err);
  process.exit(1);
});
