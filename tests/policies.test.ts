import { AgentMode, TOOL_TYPE, type Context } from '@hashgraph/hedera-agent-kit';
import type { Client } from '@hiero-ledger/sdk';
import { describe, expect, it, vi } from 'vitest';
import { hbarToTinybars } from '@/hedera/client';
import {
  evaluateGuardrailDecision,
  MAX_TESTNET_EXECUTION_TINYBARS,
  VERDICT_SWARM_TOOL_NAMES,
  VerdictSwarmGuardrailPolicy,
} from '@/hedera/policies';
import { computeTestnetSwapHbar } from '@/hedera/saucerswap-v2-exec';
import {
  createHakExecutionContext,
  DeleteScheduledTradeTool,
  executeGuardedSaucerSwapTrade,
  ExecuteSaucerSwapTradeTool,
} from '@/hedera/tools';

const fakeClient = {} as Client;

function makeBaseContext(policy: VerdictSwarmGuardrailPolicy): Context {
  return {
    mode: AgentMode.AUTONOMOUS,
    accountId: '0.0.11726910',
    hooks: [policy],
  };
}

describe('VerdictSwarmGuardrailPolicy (HAK v4 2-arg AbstractPolicy)', () => {
  it('allows a clean autonomous trade within ENSv2 cap, <=5% oracle spread, and >=2:1 R:R', async () => {
    const policy = new VerdictSwarmGuardrailPolicy();
    const ctx = makeBaseContext(policy);

    await expect(
      policy.preToolExecutionHook(
        {
          context: ctx,
          client: fakeClient,
          toolType: TOOL_TYPE.TRANSACTION,
          rawParams: {
            notionalUsd: 180,
            maxAutonomousNotionalUsd: 250,
            oracleDivergencePct: 0.35,
            provenancePassed: true,
            attackDetected: false,
            rewardToRisk: 2.6,
            minRewardToRisk: 2.0,
          },
        },
        VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
      )
    ).resolves.toBeUndefined();
    expect(policy.lastBlockReasons).toEqual([]);
  });

  it('blocks autonomous swap exceeding ENSv2 risk.max_notional when no HITL ScheduleId is present', async () => {
    const policy = new VerdictSwarmGuardrailPolicy();
    const ctx = makeBaseContext(policy);

    await expect(
      policy.preToolExecutionHook(
        {
          context: ctx,
          client: fakeClient,
          toolType: TOOL_TYPE.TRANSACTION,
          rawParams: {
            notionalUsd: 420,
            maxAutonomousNotionalUsd: 250,
            oracleDivergencePct: 0.25,
            provenancePassed: true,
            attackDetected: false,
            rewardToRisk: 2.8,
            minRewardToRisk: 2.0,
          },
        },
        VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
      )
    ).rejects.toThrow(/blocked by policy: VerdictSwarmGuardrailPolicy/);

    expect(policy.lastBlockReasons.some((r) => r.includes('EXCEEDS_ENS_AUTONOMOUS_CAP'))).toBe(true);
  });

  it('allows trade above autonomous cap ONLY when a valid humanApprovedScheduleId is attached and <=$1000 hard cap', async () => {
    const policy = new VerdictSwarmGuardrailPolicy();
    const ctx = makeBaseContext(policy);

    await expect(
      policy.preToolExecutionHook(
        {
          context: ctx,
          client: fakeClient,
          toolType: TOOL_TYPE.TRANSACTION,
          rawParams: {
            notionalUsd: 420,
            maxAutonomousNotionalUsd: 250,
            oracleDivergencePct: 0.25,
            provenancePassed: true,
            attackDetected: false,
            rewardToRisk: 2.8,
            minRewardToRisk: 2.0,
            humanApprovedScheduleId: '0.0.998877',
          },
        },
        VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
      )
    ).resolves.toBeUndefined();

    // Still blocks above absolute $1,000 HARD_POSITION_CAP_USD even with a ScheduleId
    await expect(
      policy.preToolExecutionHook(
        {
          context: ctx,
          client: fakeClient,
          toolType: TOOL_TYPE.TRANSACTION,
          rawParams: {
            notionalUsd: 1250,
            maxAutonomousNotionalUsd: 250,
            oracleDivergencePct: 0.25,
            provenancePassed: true,
            attackDetected: false,
            rewardToRisk: 3.0,
            minRewardToRisk: 2.0,
            humanApprovedScheduleId: '0.0.998877',
          },
        },
        VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
      )
    ).rejects.toThrow(/blocked by policy/);
  });

  it('blocks >5% cross-oracle divergence (Bonzo-style anomaly guard)', () => {
    const result = evaluateGuardrailDecision(
      {
        notionalUsd: 120,
        maxAutonomousNotionalUsd: 250,
        oracleDivergencePct: 7.99,
        provenancePassed: true,
        attackDetected: false,
        rewardToRisk: 2.5,
        minRewardToRisk: 2.0,
      },
      VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
    );
    expect(result.blocked).toBe(true);
    expect(result.reasons.some((r) => r.includes('ORACLE_DIVERGENCE_EXCEEDS_5PCT'))).toBe(true);
  });

  it('blocks Red-Team adversarial attack and hallucinated provenance claims', () => {
    const result = evaluateGuardrailDecision(
      {
        notionalUsd: 100,
        maxAutonomousNotionalUsd: 250,
        oracleDivergencePct: 0.1,
        provenancePassed: false,
        attackDetected: true,
        rewardToRisk: 3.0,
        minRewardToRisk: 2.0,
      },
      VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
    );
    expect(result.blocked).toBe(true);
    expect(result.reasons).toContain('ADVERSARIAL_ATTACK_DETECTED');
    expect(result.reasons).toContain('PROVENANCE_CHECK_FAILED');
  });

  it('blocks reward-to-risk below ENSv2 risk.min_rr floor', () => {
    const result = evaluateGuardrailDecision(
      {
        notionalUsd: 150,
        maxAutonomousNotionalUsd: 250,
        oracleDivergencePct: 0.2,
        provenancePassed: true,
        attackDetected: false,
        rewardToRisk: 1.4,
        minRewardToRisk: 2.0,
      },
      VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
    );
    expect(result.blocked).toBe(true);
    expect(result.reasons.some((r) => r.includes('REWARD_TO_RISK_BELOW_FLOOR'))).toBe(true);
  });

  it('enforces HITL schedule creation rules (allows >cap clean trade, blocks falsified or <=cap trade)', () => {
    const validEscalation = evaluateGuardrailDecision(
      {
        notionalUsd: 450,
        maxAutonomousNotionalUsd: 250,
        oracleDivergencePct: 0.3,
        provenancePassed: true,
        attackDetected: false,
        rewardToRisk: 2.4,
        minRewardToRisk: 2.0,
      },
      VERDICT_SWARM_TOOL_NAMES.CREATE_SCHEDULED_TRADE
    );
    expect(validEscalation.blocked).toBe(false);

    const falsifiedEscalation = evaluateGuardrailDecision(
      {
        notionalUsd: 450,
        maxAutonomousNotionalUsd: 250,
        oracleDivergencePct: 0.3,
        provenancePassed: true,
        attackDetected: true,
        rewardToRisk: 2.4,
        minRewardToRisk: 2.0,
      },
      VERDICT_SWARM_TOOL_NAMES.CREATE_SCHEDULED_TRADE
    );
    expect(falsifiedEscalation.blocked).toBe(true);

    const unnecessaryEscalation = evaluateGuardrailDecision(
      {
        notionalUsd: 150,
        maxAutonomousNotionalUsd: 250,
        oracleDivergencePct: 0.3,
        provenancePassed: true,
        attackDetected: false,
        rewardToRisk: 2.4,
        minRewardToRisk: 2.0,
      },
      VERDICT_SWARM_TOOL_NAMES.CREATE_SCHEDULED_TRADE
    );
    expect(unnecessaryEscalation.blocked).toBe(true);
    expect(unnecessaryEscalation.reasons.some((r) => r.includes('BELOW_ESCALATION_THRESHOLD'))).toBe(true);
  });

  it('blocks postCoreAction if tinybars exceed 5 HBAR testnet cap (catches accidental 18-decimal wei bug)', async () => {
    const policy = new VerdictSwarmGuardrailPolicy();
    const ctx = makeBaseContext(policy);

    // 1 HBAR mistakenly expressed in 18-decimal wei -> MUST BLOCK
    const accidentalWei = 1_000_000_000_000_000_000n;
    await expect(
      policy.postCoreActionHook(
        {
          context: ctx,
          client: fakeClient,
          toolType: TOOL_TYPE.TRANSACTION,
          rawParams: {},
          normalisedParams: {},
          coreActionResult: { tinybars: accidentalWei },
        },
        VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
      )
    ).rejects.toThrow(/blocked by policy: VerdictSwarmGuardrailPolicy/);

    // Valid 1.5 HBAR in 8-decimal tinybars -> ALLOW
    await expect(
      policy.postCoreActionHook(
        {
          context: ctx,
          client: fakeClient,
          toolType: TOOL_TYPE.TRANSACTION,
          rawParams: {},
          normalisedParams: {},
          coreActionResult: { tinybars: 150_000_000n },
        },
        VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
      )
    ).resolves.toBeUndefined();
  });

  it('ExecuteSaucerSwapTradeTool.execute() returns structured ERROR without touching network when policy blocks', async () => {
    const tool = new ExecuteSaucerSwapTradeTool();
    const { context } = createHakExecutionContext({
      mode: AgentMode.AUTONOMOUS,
      accountId: '0.0.11726910',
      enableHcsHook: false,
    });

    const result = (await tool.execute(fakeClient, context, {
      cycleId: 'vs-test-block',
      direction: 'LONG',
      notionalUsd: 200,
      maxAutonomousNotionalUsd: 250,
      oracleDivergencePct: 8.1,
      provenancePassed: true,
      attackDetected: true,
      rewardToRisk: 2.5,
      minRewardToRisk: 2.0,
    })) as { raw: { status: string; error?: string }; humanMessage: string };

    expect(result.raw.status).toBe('ERROR');
    expect(result.raw.error).toContain('blocked by policy: VerdictSwarmGuardrailPolicy');
  });

  it('omits HcsAuditTrailHook in AgentMode.RETURN_BYTES while preserving VerdictSwarmGuardrailPolicy', () => {
    const { context } = createHakExecutionContext({
      mode: AgentMode.RETURN_BYTES,
      accountId: '0.0.11726942',
      hcsTopicId: '0.0.11740516',
      enableHcsHook: true,
    });
    expect(context.hooks).toHaveLength(1);
    expect(context.hooks?.[0]?.name).toBe('VerdictSwarmGuardrailPolicy');
  });

  it('enforces SIGN_SCHEDULED_TRADE & DELETE_SCHEDULED_TRADE guardrails and blocks spoofed humanApprovalVerified=false', async () => {
    // SIGN_SCHEDULED_TRADE happy & failure paths
    expect(
      evaluateGuardrailDecision(
        { scheduleId: '0.0.11746029', notionalUsd: 400, attackDetected: false, provenancePassed: true, oracleDivergencePct: 0.2 },
        VERDICT_SWARM_TOOL_NAMES.SIGN_SCHEDULED_TRADE
      ).blocked
    ).toBe(false);

    const badSign = evaluateGuardrailDecision(
      { scheduleId: 'not-a-schedule', notionalUsd: 1500, attackDetected: true, provenancePassed: false, oracleDivergencePct: 7.5 },
      VERDICT_SWARM_TOOL_NAMES.SIGN_SCHEDULED_TRADE
    );
    expect(badSign.blocked).toBe(true);
    expect(badSign.reasons).toContain('INVALID_SCHEDULE_ID');
    expect(badSign.reasons.some((r) => r.includes('NOTIONAL_EXCEEDS_HARD_CAP'))).toBe(true);
    expect(badSign.reasons).toContain('ADVERSARIAL_ATTACK_DETECTED');
    expect(badSign.reasons).toContain('PROVENANCE_CHECK_FAILED');

    // DELETE_SCHEDULED_TRADE via DeleteScheduledTradeTool (HAK v4 BaseTransactionTool)
    expect(
      evaluateGuardrailDecision(
        { scheduleId: '0.0.11746039', cycleId: 'vs-123' },
        VERDICT_SWARM_TOOL_NAMES.DELETE_SCHEDULED_TRADE
      ).blocked
    ).toBe(false);

    const deleteTool = new DeleteScheduledTradeTool();
    const { context } = createHakExecutionContext({
      mode: AgentMode.AUTONOMOUS,
      accountId: '0.0.11726910',
      enableHcsHook: false,
    });
    const blockedDelete = (await deleteTool.execute(fakeClient, context, {
      scheduleId: 'bad-id',
      cycleId: 'vs-123',
    })) as { raw: { status: string; error?: string } };
    expect(blockedDelete.raw.status).toBe('ERROR');
    expect(blockedDelete.raw.error).toContain('blocked by policy: VerdictSwarmGuardrailPolicy');

    // Spoofed humanApprovedScheduleId with humanApprovalVerified=false MUST BLOCK
    const spoofedApproval = evaluateGuardrailDecision(
      {
        notionalUsd: 420,
        maxAutonomousNotionalUsd: 250,
        oracleDivergencePct: 0.2,
        provenancePassed: true,
        attackDetected: false,
        rewardToRisk: 2.5,
        minRewardToRisk: 2.0,
        humanApprovedScheduleId: '0.0.999999',
        humanApprovalVerified: false,
      },
      VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
    );
    expect(spoofedApproval.blocked).toBe(true);
    expect(spoofedApproval.reasons).toContain('UNVERIFIED_HUMAN_APPROVAL_SCHEDULE');
  });

  it('validates shouldBlockPostCoreAction edge cases (missing, zero, negative tinybars, and non-swap passthrough)', async () => {
    const policy = new VerdictSwarmGuardrailPolicy();
    const ctx = makeBaseContext(policy);

    for (const coreActionResult of [{}, { tinybars: 0n }, { tinybars: -10n }]) {
      await expect(
        policy.postCoreActionHook(
          {
            context: ctx,
            client: fakeClient,
            toolType: TOOL_TYPE.TRANSACTION,
            rawParams: {},
            normalisedParams: {},
            coreActionResult,
          },
          VERDICT_SWARM_TOOL_NAMES.EXECUTE_SAUCERSWAP_TRADE
        )
      ).rejects.toThrow(/blocked by policy/);
    }

    // Non-swap tools pass through postCoreAction cleanly
    await expect(
      policy.postCoreActionHook(
        {
          context: ctx,
          client: fakeClient,
          toolType: TOOL_TYPE.TRANSACTION,
          rawParams: {},
          normalisedParams: {},
          coreActionResult: { scheduleId: '0.0.11746039' },
        },
        VERDICT_SWARM_TOOL_NAMES.DELETE_SCHEDULED_TRADE
      )
    ).resolves.toBeUndefined();
  });

  it('rejects a forged humanApprovalSignTxId when Mirror Node does not confirm an executed VerdictSwarm HITL schedule', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        creator_account_id: '0.0.9999999', // Not our operator
        memo: 'Spoofed external schedule',
        deleted: false,
        executed_timestamp: null,
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const mockClient = {
        operatorAccountId: { toString: () => '0.0.11726910' },
      } as unknown as Client;

      const result = await executeGuardedSaucerSwapTrade(
        {
          cycleId: 'vs-forged-signtx',
          direction: 'LONG',
          notionalUsd: 420,
          maxAutonomousNotionalUsd: 250,
          oracleDivergencePct: 0.2,
          provenancePassed: true,
          attackDetected: false,
          rewardToRisk: 2.5,
          minRewardToRisk: 2.0,
          humanApprovedScheduleId: '0.0.99887766',
          humanApprovalSignTxId: '0.0.9999@1796500000.000000001',
        },
        { client: mockClient, hcsTopicId: '' }
      );

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result.executed).toBe(false);
      expect(result.blockedByPolicy).toBe(true);
      expect(result.policyReasons).toContain('UNVERIFIED_HUMAN_APPROVAL_SCHEDULE');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Hedera 8-decimal tinybar & testnet swap scaling helpers', () => {
  it('converts HBAR strictly using 8-decimal tinybars (1 HBAR = 10^8 tinybars)', () => {
    expect(hbarToTinybars(1)).toBe(100_000_000n);
    expect(hbarToTinybars(0.25)).toBe(25_000_000n);
    expect(hbarToTinybars(5)).toBe(MAX_TESTNET_EXECUTION_TINYBARS);
    expect(() => hbarToTinybars(0)).toThrow();
    expect(() => hbarToTinybars(-1)).toThrow();
  });

  it('scales institutional USD notional 1:100 into clamped [0.5, 5.0] HBAR testnet trades', () => {
    expect(computeTestnetSwapHbar(20)).toBe(0.5);
    expect(computeTestnetSwapHbar(175)).toBe(1.75);
    expect(computeTestnetSwapHbar(420)).toBe(4.2);
    expect(computeTestnetSwapHbar(950)).toBe(5.0);
  });
});
