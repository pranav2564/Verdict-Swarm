import {
  AbstractPolicy,
  type PostCoreActionParams,
  type PreToolExecutionParams,
} from '@hashgraph/hedera-agent-kit';
import { RISK_DEFAULTS } from '@/core/constants';

export const VERDICT_SWARM_TOOL_NAMES = {
  EXECUTE_SAUCERSWAP_TRADE: 'execute_saucerswap_trade',
  CREATE_SCHEDULED_TRADE: 'create_scheduled_trade',
  SIGN_SCHEDULED_TRADE: 'sign_scheduled_trade',
  DELETE_SCHEDULED_TRADE: 'delete_scheduled_trade',
  QUERY_HCS_AUDIT_TRAIL: 'query_hcs_audit_trail',
} as const;

export const MAX_TESTNET_EXECUTION_TINYBARS = 500_000_000n; // Hard 5.0 HBAR testnet cap (8 decimals)
const HEDERA_ENTITY_ID_REGEX = /^0\.0\.\d+$/;

export interface GuardrailPolicyParams {
  cycleId?: string;
  notionalUsd?: number;
  maxAutonomousNotionalUsd?: number;
  oracleDivergencePct?: number;
  provenancePassed?: boolean;
  attackDetected?: boolean;
  rewardToRisk?: number;
  minRewardToRisk?: number;
  humanApprovedScheduleId?: string;
  /**
   * Runtime verification flag set by `executeGuardedSaucerSwapTrade` / `approveHitlEscalation`
   * after proving the schedule belongs to this Operator and was co-signed by the Human Co-Signer.
   * When explicitly `false`, blocks execution even if `humanApprovedScheduleId` is syntactically valid.
   */
  humanApprovalVerified?: boolean;
  scheduleId?: string;
}

export interface GuardrailEvaluationResult {
  blocked: boolean;
  reasons: string[];
}

/**
 * Pure deterministic policy evaluator shared by HAK v4 `VerdictSwarmGuardrailPolicy`
 * and callers/UI so exact block reasons are always transparent and auditable.
 */
export function evaluateGuardrailDecision(
  rawParams: GuardrailPolicyParams | undefined,
  method: string
): GuardrailEvaluationResult {
  const args = rawParams ?? {};
  const reasons: string[] = [];

  if (args.attackDetected === true) {
    reasons.push('ADVERSARIAL_ATTACK_DETECTED');
  }

  if (args.provenancePassed === false) {
    reasons.push('PROVENANCE_CHECK_FAILED');
  }

  if (
    typeof args.oracleDivergencePct === 'number' &&
    (!Number.isFinite(args.oracleDivergencePct) ||
      args.oracleDivergencePct > RISK_DEFAULTS.MAX_ORACLE_DIVERGENCE_PCT)
  ) {
    reasons.push(
      `ORACLE_DIVERGENCE_EXCEEDS_5PCT (${args.oracleDivergencePct.toFixed(2)}% > ${RISK_DEFAULTS.MAX_ORACLE_DIVERGENCE_PCT}%)`
    );
  }

  if (method === VERDICT_SWARM_TOOL_NAMES.DELETE_SCHEDULED_TRADE) {
    if (!args.scheduleId || !HEDERA_ENTITY_ID_REGEX.test(args.scheduleId)) {
      reasons.push('INVALID_SCHEDULE_ID');
    }
    if (!args.cycleId || args.cycleId.trim().length === 0) {
      reasons.push('MISSING_CYCLE_ID');
    }
    return { blocked: reasons.length > 0, reasons };
  }

  if (method === VERDICT_SWARM_TOOL_NAMES.SIGN_SCHEDULED_TRADE) {
    if (!args.scheduleId || !HEDERA_ENTITY_ID_REGEX.test(args.scheduleId)) {
      reasons.push('INVALID_SCHEDULE_ID');
    }
    if (
      typeof args.notionalUsd === 'number' &&
      (!Number.isFinite(args.notionalUsd) ||
        args.notionalUsd <= 0 ||
        args.notionalUsd > RISK_DEFAULTS.HARD_POSITION_CAP_USD)
    ) {
      reasons.push(
        `NOTIONAL_EXCEEDS_HARD_CAP ($${args.notionalUsd} > $${RISK_DEFAULTS.HARD_POSITION_CAP_USD})`
      );
    }
    return { blocked: reasons.length > 0, reasons };
  }

  // Trade execution and HITL scheduling require complete risk parameters
  if (typeof args.oracleDivergencePct !== 'number') {
    reasons.push('MISSING_ORACLE_DIVERGENCE_METRIC');
  }
  if (typeof args.provenancePassed !== 'boolean') {
    reasons.push('MISSING_PROVENANCE_STATUS');
  }
  if (typeof args.notionalUsd !== 'number' || !Number.isFinite(args.notionalUsd) || args.notionalUsd <= 0) {
    reasons.push('NON_POSITIVE_NOTIONAL_USD');
  } else if (args.notionalUsd > RISK_DEFAULTS.HARD_POSITION_CAP_USD) {
    reasons.push(
      `NOTIONAL_EXCEEDS_HARD_CAP ($${args.notionalUsd.toFixed(2)} > $${RISK_DEFAULTS.HARD_POSITION_CAP_USD})`
    );
  }

  const minRr =
    typeof args.minRewardToRisk === 'number' && Number.isFinite(args.minRewardToRisk)
      ? args.minRewardToRisk
      : RISK_DEFAULTS.DEFAULT_MIN_REWARD_TO_RISK;

  if (typeof args.rewardToRisk !== 'number' || !Number.isFinite(args.rewardToRisk) || args.rewardToRisk < minRr) {
    reasons.push(
      `REWARD_TO_RISK_BELOW_FLOOR (${typeof args.rewardToRisk === 'number' ? args.rewardToRisk.toFixed(2) : 'N/A'}:1 < ${minRr.toFixed(2)}:1)`
    );
  }

  const maxAuto =
    typeof args.maxAutonomousNotionalUsd === 'number' && Number.isFinite(args.maxAutonomousNotionalUsd)
      ? args.maxAutonomousNotionalUsd
      : RISK_DEFAULTS.DEFAULT_MAX_AUTONOMOUS_NOTIONAL_USD;

  if (method === VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE) {
    const hasValidScheduleFormat = Boolean(
      args.humanApprovedScheduleId && HEDERA_ENTITY_ID_REGEX.test(args.humanApprovedScheduleId)
    );
    if (hasValidScheduleFormat && args.humanApprovalVerified === false) {
      reasons.push('UNVERIFIED_HUMAN_APPROVAL_SCHEDULE');
    }
    const hasHumanApproval = hasValidScheduleFormat && args.humanApprovalVerified !== false;
    if (
      typeof args.notionalUsd === 'number' &&
      args.notionalUsd > maxAuto &&
      !hasHumanApproval
    ) {
      reasons.push(
        `EXCEEDS_ENS_AUTONOMOUS_CAP ($${args.notionalUsd.toFixed(2)} > $${maxAuto.toFixed(2)} without HITL co-sign)`
      );
    }
  }

  if (method === VERDICT_SWARM_TOOL_NAMES.CREATE_SCHEDULED_TRADE) {
    if (typeof args.notionalUsd === 'number' && args.notionalUsd <= maxAuto) {
      reasons.push(
        `BELOW_ESCALATION_THRESHOLD ($${args.notionalUsd.toFixed(2)} <= $${maxAuto.toFixed(2)}; use autonomous path)`
      );
    }
  }

  return {
    blocked: reasons.length > 0,
    reasons,
  };
}

/**
 * Custom Hedera Agent Kit v4 `AbstractPolicy` enforcing Verdict Swarm's runtime
 * institutional guardrails across ALL autonomous and UI-triggered executions.
 *
 * CRITICAL (AGENTS.md Guardrail #2): HAK v4 policy overrides take TWO arguments
 * `(params, method)` — never three.
 */
export class VerdictSwarmGuardrailPolicy extends AbstractPolicy {
  name = 'VerdictSwarmGuardrailPolicy';
  description =
    'Blocks trades violating ENSv2 spend cap, 5% dual-oracle divergence ceiling, provenance floor, 2:1 R:R floor, Red-Team falsification, or 8-decimal tinybar safety cap.';
  relevantTools: string[] = [
    VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE,
    VERDICT_SWARM_TOOL_NAMES.CREATE_SCHEDULED_TRADE,
    VERDICT_SWARM_TOOL_NAMES.SIGN_SCHEDULED_TRADE,
    VERDICT_SWARM_TOOL_NAMES.DELETE_SCHEDULED_TRADE,
  ];

  /** Stores the last evaluation reasons for structured diagnostics */
  lastBlockReasons: string[] = [];

  protected override shouldBlockPreToolExecution(
    params: PreToolExecutionParams,
    method: string
  ): boolean {
    const evaluation = evaluateGuardrailDecision(
      params.rawParams as GuardrailPolicyParams | undefined,
      method
    );
    this.lastBlockReasons = evaluation.reasons;
    return evaluation.blocked;
  }

  protected override shouldBlockPostCoreAction(
    params: PostCoreActionParams,
    method: string
  ): boolean {
    if (method !== VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE) {
      return false;
    }

    const core = params.coreActionResult as { tinybars?: bigint } | undefined;
    if (!core || typeof core.tinybars !== 'bigint') {
      this.lastBlockReasons = ['MISSING_TINYBAR_PAYLOAD'];
      return true;
    }

    // Defense-in-depth: catches accidental 18-decimal wei mistakes before signing!
    if (core.tinybars <= 0n || core.tinybars > MAX_TESTNET_EXECUTION_TINYBARS) {
      this.lastBlockReasons = [
        `TINYBAR_SAFETY_CAP_EXCEEDED (${core.tinybars.toString()} tinybars > ${MAX_TESTNET_EXECUTION_TINYBARS.toString()})`,
      ];
      return true;
    }

    return false;
  }
}
