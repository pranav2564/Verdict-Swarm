import { z } from 'zod';

export const AgentRoleSchema = z.enum(['macro', 'event', 'orderbook', 'redteam']);
export type AgentRole = z.infer<typeof AgentRoleSchema>;

export const StrategistRoleSchema = z.enum(['macro', 'event', 'orderbook']);
export type StrategistRole = z.infer<typeof StrategistRoleSchema>;

export const DirectionSchema = z.enum(['LONG', 'SHORT', 'HOLD']);
export type Direction = z.infer<typeof DirectionSchema>;

export const ChaosModeSchema = z.enum([
  'NONE',
  'FAKE_HEADLINE',
  'ORACLE_SPIKE_8PCT',
  'COMBINED_ATTACK',
  'HIGH_VALUE_ESCALATION',
]);
export type ChaosMode = z.infer<typeof ChaosModeSchema>;

export const ChaosConfigSchema = z.object({
  enabled: z.boolean().default(false),
  mode: ChaosModeSchema.default('NONE'),
  injectedHeadline: z.string().optional(),
  oracleSpikePercent: z.number().optional(),
});
export type ChaosConfig = z.infer<typeof ChaosConfigSchema>;

export const PythQuoteSchema = z.object({
  symbol: z.string(),
  feedId: z.string(),
  price: z.number().positive(),
  conf: z.number().nonnegative(),
  publishTime: z.number().int().positive(),
  change24hPct: z.number().optional(),
  feedSource: z.enum(['pyth-lazer', 'public-spot-fallback', 'chaos-injected']),
});
export type PythQuote = z.infer<typeof PythQuoteSchema>;

export const ChainlinkQuoteSchema = z.object({
  symbol: z.string(),
  contractAddress: z.string(),
  price: z.number().positive(),
  decimals: z.number().int().nonnegative(),
  roundId: z.string(),
  updatedAt: z.number().int().nonnegative(),
});
export type ChainlinkQuote = z.infer<typeof ChainlinkQuoteSchema>;

export const SaucerSwapOrderbookSchema = z.object({
  orderbookId: z.string(),
  pair: z.string(),
  sourceUrl: z.string(),
  bestBid: z.number().nonnegative(),
  bestAsk: z.number().nonnegative(),
  midPrice: z.number().positive(),
  spreadBps: z.number().nonnegative(),
  bidDepthUsd: z.number().nonnegative(),
  askDepthUsd: z.number().nonnegative(),
  imbalanceRatio: z.number().nonnegative(),
  bidsCount: z.number().int().nonnegative(),
  asksCount: z.number().int().nonnegative(),
});
export type SaucerSwapOrderbook = z.infer<typeof SaucerSwapOrderbookSchema>;

export const NewsItemSchema = z.object({
  id: z.string(),
  headline: z.string(),
  source: z.string(),
  publishedAt: z.number().int().positive(),
  isChaosInjected: z.boolean(),
});
export type NewsItem = z.infer<typeof NewsItemSchema>;

export const MarketSnapshotSchema = z.object({
  snapshotId: z.string(),
  timestamp: z.number().int().positive(),
  sha256: z.string().min(64),
  chaosActive: ChaosConfigSchema,
  pyth: z.record(z.string(), PythQuoteSchema),
  chainlink: z.record(z.string(), ChainlinkQuoteSchema),
  saucerswapV3: SaucerSwapOrderbookSchema,
  hbarPriceHistory: z.array(z.number().positive()).min(10),
  news: z.array(NewsItemSchema).min(1),
});
export type MarketSnapshot = z.infer<typeof MarketSnapshotSchema>;

export const ProvenanceClaimSchema = z.object({
  statement: z.string().min(1),
  claimedMetric: z.string().min(1),
  claimedValue: z.number().optional(),
  sourceTag: z.string().min(1),
});
export type ProvenanceClaim = z.infer<typeof ProvenanceClaimSchema>;

export const ProbabilityVectorSchema = z
  .object({
    long: z.number().min(0).max(1),
    short: z.number().min(0).max(1),
    hold: z.number().min(0).max(1),
  })
  .refine(
    (p) => Math.abs(p.long + p.short + p.hold - 1.0) <= 0.02,
    'Probabilities (long + short + hold) must sum to 1.0 (+/- 0.02)'
  );
export type ProbabilityVector = z.infer<typeof ProbabilityVectorSchema>;

export const StrategistProposalSchema = z.object({
  agentRole: StrategistRoleSchema,
  ensName: z.string().min(1),
  erc8004AgentId: z.string().min(1),
  direction: DirectionSchema,
  probabilities: ProbabilityVectorSchema,
  conviction: z.number().min(0).max(1),
  entryPrice: z.number().positive(),
  targetPrice: z.number().positive(),
  stopLossPrice: z.number().positive(),
  rationale: z.string().max(600),
  claims: z.array(ProvenanceClaimSchema).min(1),
  executionSource: z.enum(['gemini-live', 'fallback']).optional(),
});
export type StrategistProposal = z.infer<typeof StrategistProposalSchema>;

export const EvoIGateResultSchema = z.object({
  pFlip: z.number().min(0).max(1),
  expectedImpactPct: z.number().min(0),
  candidateNotionalUsd: z.number().min(0),
  evoiUsd: z.number().min(0),
  x402FeeUsd: z.number().min(0),
  shouldPurchase: z.boolean(),
  reason: z.string(),
});
export type EvoIGateResult = z.infer<typeof EvoIGateResultSchema>;

export const RedTeamVerdictSchema = z.object({
  provenancePassed: z.boolean(),
  hallucinatedClaims: z.array(z.string()),
  hallucinatedAgents: z.array(StrategistRoleSchema).optional(),
  oracleMaxDivergencePct: z.number().nonnegative(),
  oracleCheckPassed: z.boolean(),
  evoiGate: EvoIGateResultSchema,
  x402Executed: z.boolean(),
  x402TxHash: z.string().optional(),
  x402FeePaidHbar: z.number().nonnegative().default(0),
  corroborationResult: z
    .object({
      corroborated: z.boolean(),
      confidence: z.number().min(0).max(1),
      summary: z.string(),
    })
    .optional(),
  riskPenalty: z.number().min(0).max(1),
  attackDetected: z.boolean(),
  fooledAgents: z.array(StrategistRoleSchema),
  summary: z.string(),
});
export type RedTeamVerdict = z.infer<typeof RedTeamVerdictSchema>;

export const EnsPolicySnapshotSchema = z.object({
  parentDomain: z.string(),
  maxNotionalUsd: z.number().positive(),
  minRewardToRisk: z.number().positive(),
  hcsTopicId: z.string(),
  resolvedFromChain: z.boolean(),
  resolvedAt: z.number().int().positive(),
});
export type EnsPolicySnapshot = z.infer<typeof EnsPolicySnapshotSchema>;

export const VerdictActionSchema = z.enum([
  'APPROVE_AUTONOMOUS',
  'ESCALATE_HITL',
  'DECLINE',
]);
export type VerdictAction = z.infer<typeof VerdictActionSchema>;

export const DeterministicVerdictSchema = z.object({
  verdict: VerdictActionSchema,
  direction: DirectionSchema,
  weights: z.record(StrategistRoleSchema, z.number().min(0).max(1)),
  weightedConviction: z.number().min(0).max(1),
  jsDivergence: z.number().min(0).max(1),
  redTeamPenalty: z.number().min(0).max(1),
  realizedVolatility: z.number().positive(),
  rewardToRiskRatio: z.number().nonnegative(),
  drawdownBudgetUsd: z.number().nonnegative(),
  computedSizeUsd: z.number().nonnegative(),
  maxAutonomousNotionalUsd: z.number().positive(),
  oracleDivergencePct: z.number().nonnegative(),
  declineReasons: z.array(z.string()),
});
export type DeterministicVerdict = z.infer<typeof DeterministicVerdictSchema>;

export const HcsAuditMessageSchema = z.object({
  v: z.literal('1.0'),
  cycleId: z.string(),
  ts: z.number().int().positive(),
  snapshotHash: z.string(),
  chaosMode: ChaosModeSchema,
  verdict: VerdictActionSchema,
  direction: DirectionSchema,
  sizeUsd: z.number().nonnegative(),
  jsd: z.number().min(0).max(1),
  oracleDivPct: z.number().nonnegative(),
  evoiUsd: z.number().nonnegative(),
  x402Paid: z.boolean(),
  x402Tx: z.string().nullable(),
  execTx: z.string().nullable(),
  scheduleId: z.string().nullable(),
  fooledAgents: z.array(StrategistRoleSchema),
  /** Optional backward-compatible risk fields persisted on HCS for cold-start HITL hydration */
  rr: z.number().nonnegative().optional(),
  minRr: z.number().positive().optional(),
  maxCapUsd: z.number().positive().optional(),
  provOk: z.boolean().optional(),
  atk: z.boolean().optional(),
  execHbar: z.number().nonnegative().optional(),
});
export type HcsAuditMessage = z.infer<typeof HcsAuditMessageSchema>;

export const Erc8004FeedbackReceiptSchema = z.object({
  role: StrategistRoleSchema,
  agentId: z.string(),
  value: z.number(),
  tag1: z.string(),
  tag2: z.string(),
  reason: z.string(),
  feedbackUri: z.string(),
  feedbackHash: z.string(),
  txHash: z.string(),
  hashscanTxUrl: z.string(),
});
export type Erc8004FeedbackReceipt = z.infer<typeof Erc8004FeedbackReceiptSchema>;

export const EnsAgentDirectoryEntrySchema = z.object({
  role: AgentRoleSchema,
  ensName: z.string(),
  resolverAddress: z.string().nullable(),
  erc8004AgentId: z.string().nullable(),
  hcs14Uaid: z.string().nullable(),
  ensip25Key: z.string().nullable(),
  ensip25Value: z.string().nullable(),
  ensip25Verified: z.boolean(),
  erc8004MetadataEns: z.string().nullable(),
  ensip25BidirectionalVerified: z.boolean(),
  ensip26Context: z.string().nullable(),
  ensip26EndpointHttps: z.string().nullable(),
  agentStatus: z.string().nullable(),
});
export type EnsAgentDirectoryEntry = z.infer<typeof EnsAgentDirectoryEntrySchema>;

export const EnsSwarmDirectorySchema = z.object({
  parentDomain: z.string(),
  chainId: z.literal(11155111),
  network: z.literal('ethereum:sepolia'),
  ownerAddress: z.string().nullable(),
  resolverAddress: z.string().nullable(),
  subregistryAddress: z.string().nullable(),
  governancePolicy: EnsPolicySnapshotSchema,
  eacRoles: z.object({
    adminAddress: z.string().nullable(),
    agentAddress: z.string().nullable(),
    agentCanUpdateStatus: z.boolean(),
    agentCanMutateRiskCap: z.boolean(),
  }),
  agents: z.array(EnsAgentDirectoryEntrySchema),
  explorerLinks: z.object({
    ensAppUrl: z.string(),
    resolverEtherscanUrl: z.string().nullable(),
    subregistryEtherscanUrl: z.string().nullable(),
  }),
  resolvedAt: z.number().int().positive(),
});
export type EnsSwarmDirectory = z.infer<typeof EnsSwarmDirectorySchema>;

export const EacRevertProofSchema = z.object({
  parentDomain: z.string(),
  resolverAddress: z.string(),
  agentAddress: z.string(),
  targetKey: z.literal('risk.max_notional'),
  attemptedValue: z.string(),
  currentMaxNotionalBefore: z.string(),
  currentMaxNotionalAfter: z.string(),
  capUnchanged: z.boolean(),
  agentCanUpdateStatus: z.boolean(),
  agentCanMutateRiskCap: z.boolean(),
  decodedErrorName: z.string(),
  decodedErrorSummary: z.string(),
  revertedOnChain: z.boolean(),
  txHash: z.string(),
  blockNumber: z.string(),
  gasUsed: z.string(),
  etherscanTxUrl: z.string(),
  testedAt: z.number().int().positive(),
});
export type EacRevertProof = z.infer<typeof EacRevertProofSchema>;
