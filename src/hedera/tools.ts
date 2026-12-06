import {
  AgentMode,
  BaseQueryTool,
  BaseTransactionTool,
  handleTransaction,
  type AbstractHook,
  type Context,
  type ExecuteStrategyResult,
  type RawTransactionResponse,
  type ReturnBytesResult,
} from '@hashgraph/hedera-agent-kit';
import { HcsAuditTrailHook } from '@hashgraph/hedera-agent-kit/hooks';
import {
  AccountId,
  Hbar,
  ScheduleCreateTransaction,
  ScheduleDeleteTransaction,
  ScheduleId,
  ScheduleSignTransaction,
  TransferTransaction,
  type Client,
} from '@hiero-ledger/sdk';
import { z } from 'zod';
import { DirectionSchema } from '@/core/schemas';
import {
  buildHashScanScheduleUrl,
  buildHashScanTxUrl,
  getConfiguredHcsTopicId,
  getHumanCosignerConfig,
  getMirrorNodeBaseUrl,
  getOperatorClient,
  getOperatorConfig,
  hbarToTinybars,
} from './client';
import { fetchHcsAuditStream } from './hcs-audit';
import { getHitlRecord } from './hitl-store';
import {
  evaluateGuardrailDecision,
  VERDICT_SWARM_TOOL_NAMES,
  VerdictSwarmGuardrailPolicy,
} from './policies';
import {
  buildSaucerSwapV2ExactInputSingleTx,
  computeTestnetSwapHbar,
  SAUCERSWAP_V2_TESTNET,
  type BuiltSaucerSwapV2Tx,
  type SaucerSwapOutputSymbol,
} from './saucerswap-v2-exec';

// --- Tool Parameter Schemas ---

export const ExecuteSaucerSwapTradeParamsSchema = z.object({
  cycleId: z.string().min(1),
  direction: DirectionSchema,
  notionalUsd: z.number(),
  maxAutonomousNotionalUsd: z.number().positive(),
  oracleDivergencePct: z.number(),
  provenancePassed: z.boolean(),
  attackDetected: z.boolean(),
  rewardToRisk: z.number(),
  minRewardToRisk: z.number().positive(),
  humanApprovedScheduleId: z.string().optional(),
  humanApprovalSignTxId: z.string().optional(),
  humanApprovalVerified: z.boolean().optional(),
  outputToken: z.enum(['USDC', 'SAUCE']).optional(),
});
export type ExecuteSaucerSwapTradeParams = z.infer<typeof ExecuteSaucerSwapTradeParamsSchema>;

export const CreateScheduledTradeParamsSchema = z.object({
  cycleId: z.string().min(1),
  direction: DirectionSchema,
  notionalUsd: z.number(),
  maxAutonomousNotionalUsd: z.number().positive(),
  oracleDivergencePct: z.number(),
  provenancePassed: z.boolean(),
  attackDetected: z.boolean(),
  rewardToRisk: z.number(),
  minRewardToRisk: z.number().positive(),
});
export type CreateScheduledTradeParams = z.infer<typeof CreateScheduledTradeParamsSchema>;

export const SignScheduledTradeParamsSchema = z.object({
  scheduleId: z.string().min(1),
  cycleId: z.string().min(1),
  notionalUsd: z.number(),
  attackDetected: z.boolean().default(false),
  provenancePassed: z.boolean().default(true),
  oracleDivergencePct: z.number().default(0),
});
export type SignScheduledTradeParams = z.infer<typeof SignScheduledTradeParamsSchema>;

export const DeleteScheduledTradeParamsSchema = z.object({
  scheduleId: z.string().min(1),
  cycleId: z.string().min(1),
  reason: z.string().max(200).optional(),
});
export type DeleteScheduledTradeParams = z.infer<typeof DeleteScheduledTradeParamsSchema>;

export const QueryHcsAuditTrailParamsSchema = z.object({
  topicId: z.string().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
export type QueryHcsAuditTrailParams = z.infer<typeof QueryHcsAuditTrailParamsSchema>;

// --- HAK v4 Context Factory ---

export interface HakContextOptions {
  mode?: AgentMode;
  accountId?: string;
  hcsTopicId?: string;
  policy?: VerdictSwarmGuardrailPolicy;
  enableHcsHook?: boolean;
}

/**
 * Builds a HAK v4 execution `Context` attaching `VerdictSwarmGuardrailPolicy`
 * and (in AUTONOMOUS mode with a provisioned HCS topic) `HcsAuditTrailHook`.
 *
 * Note: HAK v4's `HcsAuditTrailHook` throws in `RETURN_BYTES` mode, so it is
 * strictly omitted when `mode === AgentMode.RETURN_BYTES`.
 */
export function createHakExecutionContext(options: HakContextOptions = {}): {
  context: Context;
  policy: VerdictSwarmGuardrailPolicy;
} {
  const mode = options.mode ?? AgentMode.AUTONOMOUS;
  const policy = options.policy ?? new VerdictSwarmGuardrailPolicy();
  const hooks: AbstractHook[] = [policy];

  const topicId = (options.hcsTopicId ?? getConfiguredHcsTopicId()).trim();
  const shouldAttachHcsHook =
    (options.enableHcsHook ?? true) &&
    mode === AgentMode.AUTONOMOUS &&
    /^0\.0\.\d+$/.test(topicId);

  if (shouldAttachHcsHook) {
    hooks.push(
      new HcsAuditTrailHook(
        [
          VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE,
          VERDICT_SWARM_TOOL_NAMES.CREATE_SCHEDULED_TRADE,
          VERDICT_SWARM_TOOL_NAMES.SIGN_SCHEDULED_TRADE,
          VERDICT_SWARM_TOOL_NAMES.DELETE_SCHEDULED_TRADE,
        ],
        topicId
      )
    );
  }

  return {
    policy,
    context: {
      mode,
      accountId: options.accountId,
      hooks,
    },
  };
}

// --- Custom HAK v4 BaseTransactionTool / BaseQueryTool Implementations ---

export class ExecuteSaucerSwapTradeTool extends BaseTransactionTool {
  method = VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE;
  name = 'Execute SaucerSwap V2 Trade';
  description =
    'Executes a policy-verified HBAR swap live on SaucerSwap V2 SwapRouter (0.0.1414040) using 8-decimal tinybar math.';
  parameters = ExecuteSaucerSwapTradeParamsSchema;

  async normalizeParams(
    params: ExecuteSaucerSwapTradeParams
  ): Promise<ExecuteSaucerSwapTradeParams> {
    return ExecuteSaucerSwapTradeParamsSchema.parse(params);
  }

  async coreAction(
    args: ExecuteSaucerSwapTradeParams,
    context: Context,
    client: Client
  ): Promise<BuiltSaucerSwapV2Tx> {
    const recipientAccountId =
      context.accountId || client.operatorAccountId?.toString() || getOperatorConfig().accountId;
    return buildSaucerSwapV2ExactInputSingleTx({
      notionalUsd: args.notionalUsd,
      recipientAccountId,
      outputToken: args.outputToken,
      memo: `VerdictSwarm ${args.direction} #${args.cycleId}`,
    });
  }

  override async shouldSecondaryAction(): Promise<boolean> {
    return true;
  }

  override async secondaryAction(
    core: BuiltSaucerSwapV2Tx,
    client: Client,
    context: Context
  ): Promise<Record<string, unknown>> {
    const postProcess = (response: RawTransactionResponse) =>
      `SaucerSwap V2 swap executed (${core.executionHbar} HBAR -> ${core.tokenOutSymbol} via ${core.routerContractId}). Status: ${response.status}. Tx: ${response.transactionId}`;

    const result = await handleTransaction(core.transaction, client, context, postProcess);

    const metadata = {
      routerContractId: core.routerContractId,
      tokenInId: core.tokenInId,
      tokenOutId: core.tokenOutId,
      tokenOutSymbol: core.tokenOutSymbol,
      poolFee: core.poolFee,
      executionHbar: core.executionHbar,
      tinybars: core.tinybars.toString(),
      recipientEvm: core.recipientEvm,
      testnetScaleNote: core.testnetScaleNote,
    };

    if (context.mode === AgentMode.RETURN_BYTES) {
      const bytesRes = result as ReturnBytesResult;
      return {
        raw: bytesRes,
        humanMessage: `Frozen SaucerSwap V2 swap transaction bytes prepared for ${bytesRes.payerAccountId}`,
        metadata,
      };
    }

    const execRes = result as ExecuteStrategyResult;
    return {
      ...execRes,
      metadata,
    };
  }
}

interface BuiltScheduleCreateCore {
  transaction: ScheduleCreateTransaction;
  executionHbar: number;
  tinybars: bigint;
  humanTreasuryAccountId: string;
  operatorAccountId: string;
  scheduleMemo: string;
}

export class CreateScheduledTradeTool extends BaseTransactionTool {
  method = VERDICT_SWARM_TOOL_NAMES.CREATE_SCHEDULED_TRADE;
  name = 'Create Scheduled HITL Trade';
  description =
    'Creates a genuinely pending Native Hedera Scheduled Transaction requiring Human Co-Signer approval before execution.';
  parameters = CreateScheduledTradeParamsSchema;

  async normalizeParams(
    params: CreateScheduledTradeParams
  ): Promise<CreateScheduledTradeParams> {
    return CreateScheduledTradeParamsSchema.parse(params);
  }

  async coreAction(args: CreateScheduledTradeParams): Promise<BuiltScheduleCreateCore> {
    const operatorCfg = getOperatorConfig();
    const humanCfg = getHumanCosignerConfig();
    const executionHbar = computeTestnetSwapHbar(args.notionalUsd);
    const tinybars = hbarToTinybars(executionHbar);
    const scheduleMemo = `VerdictSwarm HITL ${args.direction} #${args.cycleId}`.slice(0, 100);

    // Inner transaction debits Human Co-Signer Treasury -> Operator Trading Wallet.
    // Because the Human Co-Signer key is NOT the ScheduleCreate submitter, Hedera holds
    // this schedule in PENDING state on-chain until ScheduleSignTransaction is signed by Human!
    const innerTransfer = new TransferTransaction()
      .addHbarTransfer(
        AccountId.fromString(humanCfg.accountId),
        Hbar.fromTinybars((-tinybars).toString())
      )
      .addHbarTransfer(
        AccountId.fromString(operatorCfg.accountId),
        Hbar.fromTinybars(tinybars.toString())
      )
      .setTransactionMemo(`VS HITL Release #${args.cycleId}`.slice(0, 100));

    const scheduleTx = new ScheduleCreateTransaction()
      .setScheduledTransaction(innerTransfer)
      .setScheduleMemo(scheduleMemo)
      .setAdminKey(operatorCfg.publicKeyObj)
      .setPayerAccountId(AccountId.fromString(operatorCfg.accountId));

    return {
      transaction: scheduleTx,
      executionHbar,
      tinybars,
      humanTreasuryAccountId: humanCfg.accountId,
      operatorAccountId: operatorCfg.accountId,
      scheduleMemo,
    };
  }

  override async shouldSecondaryAction(): Promise<boolean> {
    return true;
  }

  override async secondaryAction(
    core: BuiltScheduleCreateCore,
    client: Client,
    context: Context
  ): Promise<Record<string, unknown>> {
    const postProcess = (response: RawTransactionResponse) =>
      `Hedera Scheduled Transaction created (${response.scheduleId?.toString() ?? 'unknown'}). Awaiting Human Co-Signer ${core.humanTreasuryAccountId}. Tx: ${response.transactionId}`;

    const result = await handleTransaction(core.transaction, client, context, postProcess);
    const metadata = {
      executionHbar: core.executionHbar,
      tinybars: core.tinybars.toString(),
      humanTreasuryAccountId: core.humanTreasuryAccountId,
      operatorAccountId: core.operatorAccountId,
      scheduleMemo: core.scheduleMemo,
    };

    if (context.mode === AgentMode.RETURN_BYTES) {
      const bytesRes = result as ReturnBytesResult;
      return {
        raw: bytesRes,
        humanMessage: `Frozen ScheduleCreateTransaction bytes prepared for ${bytesRes.payerAccountId}`,
        metadata,
      };
    }

    const execRes = result as ExecuteStrategyResult;
    return {
      ...execRes,
      metadata,
    };
  }
}

interface BuiltScheduleSignCore {
  transaction: ScheduleSignTransaction;
  scheduleId: string;
}

export class SignScheduledTradeTool extends BaseTransactionTool {
  method = VERDICT_SWARM_TOOL_NAMES.SIGN_SCHEDULED_TRADE;
  name = 'Sign Scheduled HITL Trade';
  description =
    'Co-signs a pending Hedera Scheduled Transaction with the Human Co-Signer key (or returns frozen RETURN_BYTES for non-custodial inspection).';
  parameters = SignScheduledTradeParamsSchema;

  async normalizeParams(
    params: SignScheduledTradeParams
  ): Promise<SignScheduledTradeParams> {
    return SignScheduledTradeParamsSchema.parse(params);
  }

  async coreAction(args: SignScheduledTradeParams): Promise<BuiltScheduleSignCore> {
    const tx = new ScheduleSignTransaction().setScheduleId(
      ScheduleId.fromString(args.scheduleId)
    );
    return {
      transaction: tx,
      scheduleId: args.scheduleId,
    };
  }

  override async shouldSecondaryAction(): Promise<boolean> {
    return true;
  }

  override async secondaryAction(
    core: BuiltScheduleSignCore,
    client: Client,
    context: Context
  ): Promise<Record<string, unknown>> {
    const postProcess = (response: RawTransactionResponse) =>
      `Human Co-Signer signed Hedera Schedule ${core.scheduleId}. Status: ${response.status}. Tx: ${response.transactionId}`;

    const result = await handleTransaction(core.transaction, client, context, postProcess);

    if (context.mode === AgentMode.RETURN_BYTES) {
      const bytesRes = result as ReturnBytesResult;
      return {
        raw: bytesRes,
        humanMessage: `Frozen ScheduleSignTransaction RETURN_BYTES prepared for ${core.scheduleId}`,
        metadata: { scheduleId: core.scheduleId },
      };
    }

    const execRes = result as ExecuteStrategyResult;
    return {
      ...execRes,
      metadata: {
        scheduleId: core.scheduleId,
        hashscanScheduleUrl: buildHashScanScheduleUrl(core.scheduleId),
      },
    };
  }
}

interface BuiltScheduleDeleteCore {
  transaction: ScheduleDeleteTransaction;
  scheduleId: string;
}

export class DeleteScheduledTradeTool extends BaseTransactionTool {
  method = VERDICT_SWARM_TOOL_NAMES.DELETE_SCHEDULED_TRADE;
  name = 'Delete Scheduled HITL Trade';
  description =
    'Deletes/rejects a pending Hedera Scheduled Transaction via Operator adminKey under HAK v4 AbstractPolicy + HcsAuditTrailHook coverage.';
  parameters = DeleteScheduledTradeParamsSchema;

  async normalizeParams(
    params: DeleteScheduledTradeParams
  ): Promise<DeleteScheduledTradeParams> {
    return DeleteScheduledTradeParamsSchema.parse(params);
  }

  async coreAction(args: DeleteScheduledTradeParams): Promise<BuiltScheduleDeleteCore> {
    const tx = new ScheduleDeleteTransaction().setScheduleId(
      ScheduleId.fromString(args.scheduleId)
    );
    return {
      transaction: tx,
      scheduleId: args.scheduleId,
    };
  }

  override async shouldSecondaryAction(): Promise<boolean> {
    return true;
  }

  override async secondaryAction(
    core: BuiltScheduleDeleteCore,
    client: Client,
    context: Context
  ): Promise<Record<string, unknown>> {
    const postProcess = (response: RawTransactionResponse) =>
      `Operator deleted/rejected Hedera Schedule ${core.scheduleId}. Status: ${response.status}. Tx: ${response.transactionId}`;

    const result = await handleTransaction(core.transaction, client, context, postProcess);

    if (context.mode === AgentMode.RETURN_BYTES) {
      const bytesRes = result as ReturnBytesResult;
      return {
        raw: bytesRes,
        humanMessage: `Frozen ScheduleDeleteTransaction RETURN_BYTES prepared for ${core.scheduleId}`,
        metadata: { scheduleId: core.scheduleId },
      };
    }

    const execRes = result as ExecuteStrategyResult;
    return {
      ...execRes,
      metadata: {
        scheduleId: core.scheduleId,
        hashscanScheduleUrl: buildHashScanScheduleUrl(core.scheduleId),
      },
    };
  }
}

export class QueryHcsAuditTrailTool extends BaseQueryTool {
  method = VERDICT_SWARM_TOOL_NAMES.QUERY_HCS_AUDIT_TRAIL;
  name = 'Query HCS Audit Trail';
  description = 'Reads immutable Verdict Swarm audit logs from Hedera Testnet Mirror Node.';
  parameters = QueryHcsAuditTrailParamsSchema;

  async normalizeParams(params: QueryHcsAuditTrailParams): Promise<QueryHcsAuditTrailParams> {
    return QueryHcsAuditTrailParamsSchema.parse(params);
  }

  async coreAction(args: QueryHcsAuditTrailParams): Promise<Record<string, unknown>> {
    const stream = await fetchHcsAuditStream(args.topicId, args.limit ?? 25);
    return {
      raw: {
        status: 'SUCCESS',
        ...stream,
      },
      humanMessage: `Fetched ${stream.totalFetched} HCS audit messages from topic ${stream.topicId}`,
    };
  }

  override async shouldSecondaryAction(): Promise<boolean> {
    return false;
  }
}

// --- Guarded Execution Helper (Single Policy Path) ---

export interface GuardedSwapExecutionResult {
  executed: boolean;
  blockedByPolicy: boolean;
  policyReasons: string[];
  transactionId: string | null;
  hashscanTxUrl: string | null;
  routerContractId: string;
  tokenOutSymbol: SaucerSwapOutputSymbol;
  executionHbar: number;
  tinybars: string;
  testnetScaleNote: string;
  humanMessage: string;
  error?: string;
}

interface ToolEnvelope {
  raw?: {
    status?: string;
    transactionId?: string;
    error?: string;
    errorCode?: string;
  };
  humanMessage?: string;
  metadata?: {
    routerContractId?: string;
    tokenOutSymbol?: SaucerSwapOutputSymbol;
    executionHbar?: number;
    tinybars?: string;
    testnetScaleNote?: string;
  };
}

async function verifyHumanApprovedSchedule(
  scheduleId: string,
  operatorAccountId: string
): Promise<boolean> {
  if (!/^0\.0\.\d+$/.test(scheduleId.trim())) {
    return false;
  }
  const existing = getHitlRecord(scheduleId.trim());
  if (existing && existing.status === 'APPROVED' && Boolean(existing.approvalTxId)) {
    return true;
  }
  try {
    const url = `${getMirrorNodeBaseUrl()}/api/v1/schedules/${encodeURIComponent(scheduleId.trim())}`;
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return false;
    const data = (await res.json()) as {
      creator_account_id?: string;
      memo?: string;
      deleted?: boolean;
      executed_timestamp?: string | null;
    };
    return (
      data.creator_account_id === operatorAccountId &&
      typeof data.memo === 'string' &&
      data.memo.startsWith('VerdictSwarm HITL') &&
      !data.deleted &&
      Boolean(data.executed_timestamp)
    );
  } catch {
    return false;
  }
}

/**
 * Routes every SaucerSwap V2 trade strictly through `ExecuteSaucerSwapTradeTool` +
 * `VerdictSwarmGuardrailPolicy` + `HcsAuditTrailHook`.
 * Never bypasses HAK v4 policies. Automatically falls back from USDC -> SAUCE pool
 * if the primary testnet pool returns a contract revert.
 */
export async function executeGuardedSaucerSwapTrade(
  params: ExecuteSaucerSwapTradeParams,
  options?: { hcsTopicId?: string; client?: Client }
): Promise<GuardedSwapExecutionResult> {
  const client = options?.client ?? getOperatorClient();
  const operatorId = client.operatorAccountId?.toString() || getOperatorConfig().accountId;

  // Verify any supplied humanApprovedScheduleId against HITL store / Hedera Mirror Node
  // whenever humanApprovalVerified is omitted (never trust an unverified signTxId string).
  let resolvedParams: ExecuteSaucerSwapTradeParams = params;
  if (
    params.humanApprovedScheduleId &&
    params.notionalUsd > params.maxAutonomousNotionalUsd &&
    params.humanApprovalVerified === undefined
  ) {
    const verified = await verifyHumanApprovedSchedule(
      params.humanApprovedScheduleId,
      operatorId
    );
    resolvedParams = {
      ...params,
      humanApprovalVerified: verified,
    };
  }

  const preEval = evaluateGuardrailDecision(
    resolvedParams,
    VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
  );
  const tool = new ExecuteSaucerSwapTradeTool();

  const attemptSwap = async (outputToken: SaucerSwapOutputSymbol): Promise<ToolEnvelope> => {
    const { context } = createHakExecutionContext({
      mode: AgentMode.AUTONOMOUS,
      accountId: operatorId,
      hcsTopicId: options?.hcsTopicId,
    });
    return (await tool.execute(client, context, {
      ...resolvedParams,
      outputToken,
    })) as ToolEnvelope;
  };

  const preferredToken: SaucerSwapOutputSymbol = params.outputToken ?? 'USDC';
  let res = await attemptSwap(preferredToken);

  const isPolicyBlock =
    res.raw?.status === 'ERROR' &&
    typeof res.raw?.error === 'string' &&
    res.raw.error.includes('blocked by policy');

  // If the primary testnet pool reverted for non-policy reasons (e.g. testnet liquidity shift),
  // retry once on the deep SAUCE V2 pool while still routed through VerdictSwarmGuardrailPolicy!
  if (!isPolicyBlock && res.raw?.status !== 'SUCCESS' && preferredToken === 'USDC') {
    res = await attemptSwap('SAUCE');
  }

  const finalStatus = res.raw?.status;
  const finalError = res.raw?.error;
  const blockedByPolicy =
    finalStatus === 'ERROR' &&
    typeof finalError === 'string' &&
    finalError.includes('blocked by policy');

  const txId = res.raw?.transactionId ?? null;
  const executed = finalStatus === 'SUCCESS' && Boolean(txId);

  return {
    executed,
    blockedByPolicy,
    policyReasons: blockedByPolicy ? preEval.reasons : [],
    transactionId: txId,
    hashscanTxUrl: txId ? buildHashScanTxUrl(txId) : null,
    routerContractId: res.metadata?.routerContractId ?? SAUCERSWAP_V2_TESTNET.ROUTER_CONTRACT_ID,
    tokenOutSymbol: res.metadata?.tokenOutSymbol ?? preferredToken,
    executionHbar: res.metadata?.executionHbar ?? 0,
    tinybars: res.metadata?.tinybars ?? '0',
    testnetScaleNote: res.metadata?.testnetScaleNote ?? '',
    humanMessage: res.humanMessage ?? (finalError || 'Unknown tool execution outcome'),
    error: executed ? undefined : finalError,
  };
}
