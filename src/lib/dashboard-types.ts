import type {
  AgentRole,
  ChaosMode,
  DeterministicVerdict,
  Direction,
  EacRevertProof,
  EnsAgentDirectoryEntry,
  EnsPolicySnapshot,
  EnsSwarmDirectory,
  Erc8004FeedbackReceipt,
  HcsAuditMessage,
  MarketSnapshot,
  ProvenanceClaim,
  RedTeamVerdict,
  StrategistProposal,
  StrategistRole,
} from '@/core/schemas';

export type {
  AgentRole,
  ChaosMode,
  DeterministicVerdict,
  Direction,
  EacRevertProof,
  EnsAgentDirectoryEntry,
  EnsPolicySnapshot,
  EnsSwarmDirectory,
  Erc8004FeedbackReceipt,
  HcsAuditMessage,
  MarketSnapshot,
  ProvenanceClaim,
  RedTeamVerdict,
  StrategistProposal,
  StrategistRole,
};

export type WorkspaceTab = 'hitl' | 'ledger' | 'security';
export type ScenarioKey = 'A' | 'B1' | 'B2' | 'C' | 'EAC' | 'CUSTOM';
export type PipelineStageState = 'idle' | 'done' | 'active' | 'alert' | 'escalate';

export interface CycleProgressEventView {
  stageIndex: 0 | 1 | 2 | 3 | 4 | 5;
  stageKey: 'ens' | 'snapshot' | 'desks' | 'redteam' | 'math' | 'settlement';
  status: 'started' | 'completed';
  detail?: string;
  elapsedMs: number;
}

export interface PerceptionTelemetry {
  oracleDivergencePct: number;
  oracleCheckPassed: boolean;
  comparedPrices: {
    pyth?: number;
    chainlink?: number;
    saucerswapV3?: number;
  };
  realizedVolatility: number;
}

export interface PerceptionApiResponse {
  ok: boolean;
  snapshot?: MarketSnapshot;
  telemetry?: PerceptionTelemetry;
  error?: string;
}

export interface NaiveComparatorView {
  action: Direction;
  notionalUsd: number;
  entryPrice: number;
  reasoning: string;
  fellForTrap: boolean;
  simulatedPnlImpactUsd: number;
  executionSource: 'gemini-live' | 'fallback';
}

export interface GuardedSwapExecutionView {
  executed: boolean;
  blockedByPolicy: boolean;
  policyReasons: string[];
  transactionId: string | null;
  hashscanTxUrl: string | null;
  routerContractId: string;
  tokenOutSymbol: 'USDC' | 'SAUCE';
  executionHbar: number;
  tinybars: string;
  testnetScaleNote: string;
  humanMessage: string;
  error?: string;
}

export interface HitlReturnBytesPayloadView {
  bytesBase64: string;
  transactionId: string;
  payerAccountId: string;
  type: string;
  expiresAt: string;
  memo: string;
}

export type HitlRecordStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface PendingHitlRecordView {
  cycleId: string;
  scheduleId: string;
  scheduleCreateTxId: string;
  hashscanScheduleUrl: string;
  hashscanCreateTxUrl: string;
  direction: Direction;
  notionalUsd: number;
  maxAutonomousNotionalUsd: number;
  executionHbar: number;
  oracleDivergencePct: number;
  provenancePassed: boolean;
  attackDetected: boolean;
  rewardToRisk: number;
  minRewardToRisk: number;
  humanCosignerAccountId: string;
  returnBytes: HitlReturnBytesPayloadView | null;
  status: HitlRecordStatus;
  createdAt: number;
  resolvedAt?: number;
  approvalTxId?: string;
  hashscanApprovalTxUrl?: string;
  swapTxId?: string | null;
  hashscanSwapTxUrl?: string | null;
  rejectTxId?: string;
  hashscanRejectTxUrl?: string;
  resolutionNote?: string;
  hydratedFromChain?: boolean;
  hasFullRiskMetadata?: boolean;
}

export interface HitlEscalationView {
  created: boolean;
  blockedByPolicy: boolean;
  policyReasons: string[];
  record: PendingHitlRecordView | null;
  humanMessage: string;
  error?: string;
}

export interface HcsSubmissionReceiptView {
  topicId: string;
  sequenceNumber: number;
  transactionId: string;
  hashscanTopicUrl: string;
  hashscanTxUrl: string;
}

export type StrategistNumberMap = Record<StrategistRole, number>;

export interface CycleReputationUpdateView {
  beforeScores: StrategistNumberMap;
  beforeWeights: StrategistNumberMap;
  afterScores: StrategistNumberMap;
  afterWeights: StrategistNumberMap;
  hcsAnchorUri: string;
  receipts: Erc8004FeedbackReceipt[];
}

export interface CycleExecutionResultView {
  cycleId: string;
  startedAt: number;
  completedAt: number;
  ensPolicy: EnsPolicySnapshot;
  snapshot: MarketSnapshot;
  naiveComparator: NaiveComparatorView;
  proposals: [StrategistProposal, StrategistProposal, StrategistProposal];
  redTeam: RedTeamVerdict;
  verdict: DeterministicVerdict;
  policyStatus: 'ALLOWED_AUTONOMOUS' | 'ESCALATED_HITL' | 'BLOCKED_BY_POLICY';
  llmTelemetry: {
    model: string;
    liveGeminiCount: number;
    fallbackCount: number;
    sources: {
      macro: 'gemini-live' | 'fallback';
      event: 'gemini-live' | 'fallback';
      orderbook: 'gemini-live' | 'fallback';
      naive: 'gemini-live' | 'fallback';
    };
  };
  swapExecution: GuardedSwapExecutionView | null;
  hitlEscalation: HitlEscalationView | null;
  hcsMessage: HcsAuditMessage;
  hcsReceipt: HcsSubmissionReceiptView | null;
  reputationSource: 'erc8004-live' | 'injected' | 'default-unprovisioned';
  reputationUpdate: CycleReputationUpdateView | null;
  proofLinks: {
    x402TxUrl: string | null;
    execTxUrl: string | null;
    scheduleUrl: string | null;
    hcsTopicUrl: string | null;
    hcsTxUrl: string | null;
    erc8004TxUrls: string[];
  };
}

export interface CycleRunApiResponse {
  ok: boolean;
  result?: CycleExecutionResultView;
  error?: string;
}

export interface MirrorScheduleStatusView {
  scheduleId: string;
  creatorAccountId: string | null;
  payerAccountId: string | null;
  memo: string;
  deleted: boolean;
  executedTimestamp: string | null;
  signaturesCount: number;
}

export interface HitlApproveApiResponse {
  ok: boolean;
  result?: {
    approved: boolean;
    scheduleId: string;
    signTxId: string | null;
    hashscanSignTxUrl: string | null;
    hashscanScheduleUrl: string;
    mirrorStatus: MirrorScheduleStatusView | null;
    swapResult: GuardedSwapExecutionView | null;
    hcsReceipt: HcsSubmissionReceiptView | null;
    record: PendingHitlRecordView | null;
    error?: string;
  };
  ensPolicy?: EnsPolicySnapshot;
  error?: string;
}

export interface HitlRejectApiResponse {
  ok: boolean;
  result?: {
    rejected: boolean;
    scheduleId: string;
    deleteTxId: string | null;
    hashscanDeleteTxUrl: string | null;
    hashscanScheduleUrl: string;
    hcsReceipt: HcsSubmissionReceiptView | null;
    record: PendingHitlRecordView | null;
    error?: string;
  };
  ensPolicy?: EnsPolicySnapshot;
  error?: string;
}

export interface EnsResolveApiResponse {
  ok: boolean;
  directory?: EnsSwarmDirectory;
  error?: string;
}

export interface EacRevertApiResponse {
  ok: boolean;
  proof?: EacRevertProof;
  error?: string;
}

export interface MirrorVerdictEntryView {
  sequenceNumber: number;
  consensusTimestamp: string;
  payload: HcsAuditMessage;
  hashscanTopicUrl: string;
}

export interface MirrorHitlEventEntryView {
  sequenceNumber: number;
  consensusTimestamp: string;
  payload: {
    v: '1.0';
    type: 'HITL_RESOLUTION';
    cycleId: string;
    scheduleId: string;
    action: 'APPROVED' | 'REJECTED';
    ts: number;
    txId: string;
    swapTxId: string | null;
    note: string;
  };
}

export interface MirrorHakHookEntryView {
  sequenceNumber: number;
  consensusTimestamp: string;
  rawMessage: string;
}

export interface HcsAuditStreamView {
  topicId: string;
  hashscanTopicUrl: string;
  totalFetched: number;
  verdicts: MirrorVerdictEntryView[];
  hitlEvents: MirrorHitlEventEntryView[];
  hakHookEvents: MirrorHakHookEntryView[];
}

export interface LiveReputationSnapshotView {
  scores: StrategistNumberMap;
  weights: StrategistNumberMap;
  feedbackCounts: StrategistNumberMap;
  agentIds: Record<StrategistRole, string | null>;
  uaids: Record<StrategistRole, string | null>;
  evaluatorAddress: string | null;
  reputationRegistry: string;
  identityRegistry: string;
  source: 'erc8004-live' | 'default-unprovisioned';
}

export interface AuditApiResponse {
  ok: boolean;
  topicId?: string | null;
  topicSource?: 'query' | 'ensv2-sepolia' | 'env';
  hashscanTopicUrl?: string | null;
  auditStream?: HcsAuditStreamView | null;
  hitlQueue?: PendingHitlRecordView[];
  reputation?: LiveReputationSnapshotView;
  error?: string;
}

export interface ProvenanceInspectionResult {
  verified: boolean;
  sourceTag: string;
  statement: string;
  claimedMetric: string;
  provider: 'pyth' | 'chainlink' | 'saucerswap' | 'news' | null;
  key: string | null;
  tagTimestamp: number | null;
  snapshotTimestamp: number;
  timestampDriftSec: number | null;
  claimedValue: number | null;
  snapshotValue: number | null;
  relativeErrorPct: number | null;
  reason: string;
  rawContext: string;
}

export interface SessionScoreboard {
  cyclesRun: number;
  naiveCumulativePnlUsd: number;
  verdictCapitalPreservedUsd: number;
  trapsIntercepted: number;
  freeOracleBlocks: number;
  x402FeesSavedUsd: number;
}

export interface DecodedReturnBytesSummary {
  valid: boolean;
  byteLength: number;
  hexPreview: string;
  base64Preview: string;
  transactionId: string;
  payerAccountId: string;
  type: string;
  expiresAt: string;
  memo: string;
}
