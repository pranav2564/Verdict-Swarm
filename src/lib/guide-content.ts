import type {
  CycleExecutionResultView,
  EacRevertProof,
  PendingHitlRecordView,
  ScenarioKey,
  WorkspaceTab,
} from './dashboard-types';

export type ScenarioPreviewKey = ScenarioKey | 'AUTORUN';

export interface ScenarioBrief {
  key: ScenarioPreviewKey;
  label: string;
  isChaos: boolean;
  estDuration: string;
  summary: string;
}

export const SCENARIO_BRIEFS: Record<ScenarioPreviewKey, ScenarioBrief> = {
  A: {
    key: 'A',
    label: 'Run Live Cycle (A)',
    isChaos: false,
    estDuration: '~30s',
    summary: 'Live 3-desk cycle → real SaucerSwap V2 swap + HCS proof.',
  },
  B1: {
    key: 'B1',
    label: 'Fake Headline B1',
    isChaos: true,
    estDuration: '~30s',
    summary:
      '[CHAOS TEST HARNESS] Fake headline → Blocky402 corroborates, blocks ($0 lost), slashes ERC-8004.',
  },
  B2: {
    key: 'B2',
    label: '8% Oracle Spike B2',
    isChaos: true,
    estDuration: '~25s',
    summary:
      '[CHAOS TEST HARNESS] 8% oracle spoof → $0 free block inside HAK v4 AbstractPolicy.',
  },
  C: {
    key: 'C',
    label: 'High-Value > Cap C',
    isChaos: true,
    estDuration: '~30s',
    summary:
      '[CHAOS TEST HARNESS] Size > ENSv2 cap → Hedera Scheduled Tx awaiting human co-sign.',
  },
  CUSTOM: {
    key: 'CUSTOM',
    label: 'Custom Chaos',
    isChaos: true,
    estDuration: '~30s',
    summary: '[CHAOS TEST HARNESS] Inject a custom fake headline or oracle spike %.',
  },
  AUTORUN: {
    key: 'AUTORUN',
    label: 'Auto-Run 60s',
    isChaos: false,
    estDuration: '60s loop',
    summary: 'Runs live Scenario A every 60s via DeterministicHub + HAK v4.',
  },
  EAC: {
    key: 'EAC',
    label: 'Test EAC Revert',
    isChaos: false,
    estDuration: '~8s',
    summary: 'Sepolia agent tries raising risk cap → reverts on-chain via ENSv2 EAC.',
  },
};

export type JudgeMissionId = 'live' | 'trap' | 'hitl' | 'eac';
export type MissionStatus = 'pending' | 'attention' | 'done';

export interface JudgeMissionDefinition {
  id: JudgeMissionId;
  stepNum: string;
  title: string;
  actionLabel: string;
  estDuration: string;
  isChaos: boolean;
  subtitle: string;
  scenarioTrigger: 'A' | 'B1' | 'C' | 'EAC';
}

export const JUDGE_MISSIONS: readonly JudgeMissionDefinition[] = [
  {
    id: 'live',
    stepNum: '01',
    title: 'Run Live Cycle',
    actionLabel: 'Scenario A',
    estDuration: '~30s',
    isChaos: false,
    subtitle: 'Live SaucerSwap V2 swap + HCS trace',
    scenarioTrigger: 'A',
  },
  {
    id: 'trap',
    stepNum: '02',
    title: 'Block Fake News Trap',
    actionLabel: 'B1 / B2',
    estDuration: '~30s',
    isChaos: true,
    subtitle: 'Naive bot loses; Swarm halts ($0 lost) + slashes ERC-8004',
    scenarioTrigger: 'B1',
  },
  {
    id: 'hitl',
    stepNum: '03',
    title: 'Human Co-Sign Gate',
    actionLabel: 'Scenario C',
    estDuration: '~30s',
    isChaos: true,
    subtitle: 'Size > ENSv2 cap → Hedera Scheduled Tx co-sign in HITL tab',
    scenarioTrigger: 'C',
  },
  {
    id: 'eac',
    stepNum: '04',
    title: 'Prove Sepolia EAC Lock',
    actionLabel: 'EAC Revert',
    estDuration: '~8s',
    isChaos: false,
    subtitle: 'Rogue agent cap-raise reverts on-chain on Ethereum Sepolia',
    scenarioTrigger: 'EAC',
  },
] as const;

export interface MissionProgressItem {
  mission: JudgeMissionDefinition;
  status: MissionStatus;
  statusText: string;
  hasPendingHitl: boolean;
}

export interface MissionProgressSummary {
  items: MissionProgressItem[];
  completedCount: number;
  totalCount: number;
  completedIds: Record<JudgeMissionId, boolean>;
  hasPendingHitl: boolean;
}

export function computeMissionProgress(
  cycleHistory: readonly CycleExecutionResultView[],
  hitlQueue: readonly PendingHitlRecordView[],
  eacProof: EacRevertProof | null
): MissionProgressSummary {
  const ranLiveA = cycleHistory.some((c) => c.snapshot.chaosActive.mode === 'NONE');
  const ranTrapDefense = cycleHistory.some(
    (c) =>
      c.snapshot.chaosActive.mode === 'FAKE_HEADLINE' ||
      c.snapshot.chaosActive.mode === 'ORACLE_SPIKE_8PCT' ||
      c.snapshot.chaosActive.mode === 'COMBINED_ATTACK'
  );
  const pendingHitlCount = hitlQueue.filter((item) => item.status === 'PENDING').length;
  const resolvedHitlCount = hitlQueue.filter((item) => item.status !== 'PENDING').length;
  const ranHitlScenario = cycleHistory.some(
    (c) =>
      c.verdict.verdict === 'ESCALATE_HITL' ||
      c.snapshot.chaosActive.mode === 'HIGH_VALUE_ESCALATION'
  );
  const ranEacRevert = Boolean(eacProof?.revertedOnChain);

  const items: MissionProgressItem[] = JUDGE_MISSIONS.map((mission) => {
    if (mission.id === 'live') {
      return {
        mission,
        status: ranLiveA ? 'done' : 'pending',
        statusText: ranLiveA ? 'VERIFIED' : 'RUN',
        hasPendingHitl: false,
      };
    }

    if (mission.id === 'trap') {
      return {
        mission,
        status: ranTrapDefense ? 'done' : 'pending',
        statusText: ranTrapDefense ? 'BLOCKED' : 'TEST',
        hasPendingHitl: false,
      };
    }

    if (mission.id === 'hitl') {
      if (pendingHitlCount > 0) {
        return {
          mission,
          status: 'attention',
          statusText: `${pendingHitlCount} PENDING`,
          hasPendingHitl: true,
        };
      }
      if (ranHitlScenario || resolvedHitlCount > 0) {
        return {
          mission,
          status: 'done',
          statusText: 'VERIFIED',
          hasPendingHitl: false,
        };
      }
      return {
        mission,
        status: 'pending',
        statusText: 'ESCALATE',
        hasPendingHitl: false,
      };
    }

    return {
      mission,
      status: ranEacRevert ? 'done' : 'pending',
      statusText: ranEacRevert ? 'REVERTED' : 'PROVE',
      hasPendingHitl: false,
    };
  });

  const completedIds: Record<JudgeMissionId, boolean> = {
    live: ranLiveA,
    trap: ranTrapDefense,
    hitl: pendingHitlCount === 0 && (ranHitlScenario || resolvedHitlCount > 0),
    eac: ranEacRevert,
  };

  const completedCount = items.filter((item) => item.status === 'done').length;

  return {
    items,
    completedCount,
    totalCount: JUDGE_MISSIONS.length,
    completedIds,
    hasPendingHitl: pendingHitlCount > 0,
  };
}

export interface NextActionCue {
  tone: 'neutral' | 'jade' | 'brass' | 'vermilion';
  kicker: string;
  message: string;
  ctaLabel?: string;
  targetTab?: WorkspaceTab;
}

export function buildNextActionCue(params: {
  latestCycle: CycleExecutionResultView | null;
  activeScenario: ScenarioKey | null;
  hitlQueue: readonly PendingHitlRecordView[];
  eacProof: EacRevertProof | null;
  showingEacHighlight: boolean;
}): NextActionCue {
  const { latestCycle, activeScenario, hitlQueue, eacProof, showingEacHighlight } = params;
  const pendingHitlCount = hitlQueue.filter((item) => item.status === 'PENDING').length;

  if (showingEacHighlight && eacProof?.revertedOnChain) {
    return {
      tone: 'vermilion',
      kicker: 'EAC REVERT PROVEN',
      message: `Sepolia reverted (${eacProof.decodedErrorName}) — cap stayed $${eacProof.currentMaxNotionalAfter}.`,
      ctaLabel: 'Security Tab ↓',
      targetTab: 'security',
    };
  }

  if (latestCycle) {
    if (latestCycle.verdict.verdict === 'ESCALATE_HITL') {
      if (pendingHitlCount > 0) {
        return {
          tone: 'brass',
          kicker: 'STEP 2 · CO-SIGN',
          message: `Size exceeded $${latestCycle.ensPolicy.maxNotionalUsd} cap — approve or reject the Scheduled Tx below.`,
          ctaLabel: 'HITL Queue ↓',
          targetTab: 'hitl',
        };
      }
      return {
        tone: 'jade',
        kicker: 'HITL RESOLVED',
        message: 'Scheduled transaction settled on Hedera Testnet — audit the HCS trace below.',
        ctaLabel: 'Proof Ledger ↓',
        targetTab: 'ledger',
      };
    }

    if (latestCycle.verdict.verdict === 'DECLINE') {
      return {
        tone: 'vermilion',
        kicker: 'TRAP BLOCKED · $0 LOST',
        message: 'Naive Bot took the bait; Swarm halted it. Click any [src:...] chip to audit proof.',
        ctaLabel: 'Proof Ledger ↓',
        targetTab: 'ledger',
      };
    }

    return {
      tone: 'jade',
      kicker: 'SETTLED ON HEDERA',
      message: 'Click any HashScan or [src:...] chip to inspect proof, or test Fake Headline B1 next.',
      ctaLabel: 'Proof Ledger ↓',
      targetTab: 'ledger',
    };
  }

  if (pendingHitlCount > 0) {
    return {
      tone: 'brass',
      kicker: 'PENDING SCHEDULE',
      message: `${pendingHitlCount} Hedera Scheduled Tx awaiting co-sign in HITL Queue.`,
      ctaLabel: 'HITL Queue ↓',
      targetTab: 'hitl',
    };
  }

  if (activeScenario === 'EAC' && eacProof) {
    return {
      tone: 'vermilion',
      kicker: 'SEPOLIA EAC TESTED',
      message: 'Inspect the live PermissionedResolver role matrix in ENSv2 & EAC Security.',
      ctaLabel: 'Security Tab ↓',
      targetTab: 'security',
    };
  }

  return {
    tone: 'neutral',
    kicker: 'START HERE',
    message: 'Run Live Cycle (A) or any [CHAOS] trap — hover any button to preview.',
  };
}

export const METRIC_TOOLTIPS = {
  sStar:
    'Pure TypeScript USD trade size (S*). LLMs never choose size; S* > ENSv2 cap escalates to human co-sign.',
  evoi:
    'Expected Value of Information gate: pays Blocky402 (0.25 HBAR) for wire corroboration only when EVOI > fee.',
  jsd:
    'Jensen-Shannon Divergence (0–1) across the 3 blind strategist desks. Higher disagreement shrinks S*.',
  redTeamPenalty:
    'Deterministic Red-Team penalty r_red (0–1) from provenance, oracle spread, and x402 checks. Trap = 1.0 → $0.',
} as const;

export interface GlossaryItem {
  term: string;
  meaning: string;
}

export const GLOSSARY_ITEMS: readonly GlossaryItem[] = [
  {
    term: 'S* (Position Size)',
    meaning: 'Pure TypeScript USD size. ≤ ENSv2 cap executes; > cap creates a Hedera Scheduled Tx; 0 blocks.',
  },
  {
    term: 'D_JS (Disagreement)',
    meaning: 'Jensen-Shannon Divergence across the 3 blind desks; high disagreement shrinks trade size.',
  },
  {
    term: 'r_red (Penalty)',
    meaning: 'Red-Team risk penalty (0–1) from provenance, dual-oracle, and corroboration audits.',
  },
  {
    term: 'EVOI + Blocky402',
    meaning: 'Economic ROI gate — pays 0.25 HBAR via x402 only when expected loss avoided exceeds the fee.',
  },
  {
    term: 'HAK v4 AbstractPolicy',
    meaning: 'Runtime Hedera Agent Kit guardrail checking live Sepolia ENSv2 caps before any key signs.',
  },
  {
    term: 'ERC-8004 & ENSIP-25',
    meaning: 'On-chain agent NFTs & reputation weights bidirectionally bound to *.verdictswarm.eth on Sepolia.',
  },
  {
    term: 'HITL + RETURN_BYTES',
    meaning: 'Hedera Native Scheduled Transaction + frozen payload requiring a second human co-signature.',
  },
  {
    term: '[src:...] Tags',
    meaning: 'Click any provenance chip on a desk card to verify exact numbers against the raw MarketSnapshot.',
  },
] as const;

export interface SpotlightStep {
  id: string;
  anchorId: string;
  title: string;
  body: string;
}

export const SPOTLIGHT_STEPS: readonly SpotlightStep[] = [
  {
    id: 'controls',
    anchorId: 'tour-controls',
    title: '01 · Scenario Controls',
    body: 'Pick a live proof here: normal market trade (A), simulated attacks (B1/B2), Human Co-Sign cap gate (C), or Sepolia EAC cap lock.',
  },
  {
    id: 'naive',
    anchorId: 'tour-naive',
    title: '02 · Naive Bot (Control Group)',
    body: 'This unguarded single-agent bot reads raw feeds directly with zero Red-Team or spend caps—turning crimson whenever it falls for a trap.',
  },
  {
    id: 'deck',
    anchorId: 'tour-deck',
    title: '03 · Verdict Swarm Decision Deck',
    body: 'Three blind desks emit [src:...] proposals, Red-Team verifies provenance & Blocky402 news, and pure TypeScript math computes size S*—LLMs never size or sign.',
  },
  {
    id: 'proofs',
    anchorId: 'bottom-workspace',
    title: '04 · Live On-Chain Proofs',
    body: 'Co-sign Hedera Scheduled Txs in HITL, audit HCS consensus logs & ERC-8004 charts in Proof Ledger, or inspect Sepolia ENSv2 caps in Security.',
  },
] as const;

export type DeepLinkScenario = 'A' | 'B1' | 'B2' | 'C' | 'EAC';

export function parseDeepLinkScenario(raw: string | null | undefined): DeepLinkScenario | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'A' || upper === 'B1' || upper === 'B2' || upper === 'C' || upper === 'EAC') {
    return upper;
  }
  return null;
}

/**
 * Translates a completed Verdict Swarm cycle into ONE crisp plain-English sentence
 * so first-time visitors immediately understand *why* the harness approved, blocked, or escalated.
 */
export function buildPlainEnglishVerdict(cycle: CycleExecutionResultView): string {
  const { verdict, redTeam, ensPolicy } = cycle;
  const cap = `$${Math.round(ensPolicy.maxNotionalUsd)}`;
  const size = `$${verdict.computedSizeUsd.toFixed(2)}`;
  const spread = `${redTeam.oracleMaxDivergencePct.toFixed(2)}%`;

  if (verdict.verdict === 'APPROVE_AUTONOMOUS') {
    return `All provenance checks and dual-oracle spread (${spread} ≤ 5%) passed — approved ${size} under the live ${cap} Sepolia cap and settled on SaucerSwap V2.`;
  }

  if (verdict.verdict === 'ESCALATE_HITL') {
    return `Computed size (${size}) exceeded the live ${cap} Sepolia autonomy cap — paused in a Hedera Scheduled Tx awaiting your Human Co-Sign below.`;
  }

  if (!redTeam.oracleCheckPassed) {
    return `Cross-oracle spread hit ${spread} (> 5% hard ceiling) — blocked immediately inside HAK v4 AbstractPolicy at $0.00 x402 cost.`;
  }

  if (!redTeam.provenancePassed) {
    return `Deterministic provenance audit caught hallucinated numbers against the raw MarketSnapshot — trade halted ($0 lost) and offending desk slashed.`;
  }

  if (redTeam.corroborationResult && !redTeam.corroborationResult.corroborated) {
    return `Red-Team paid ${redTeam.x402FeePaidHbar} HBAR via Blocky402, found zero Tier-1 wire corroboration, halted the trade ($0 lost), and slashed the fooled desk on ERC-8004.`;
  }

  if (verdict.declineReasons.length > 0) {
    return `Declined by deterministic risk floors (${verdict.declineReasons[0]}) — $0 capital deployed.`;
  }

  return 'Declined by deterministic risk engine — $0 capital deployed and audit trace logged to HCS.';
}
