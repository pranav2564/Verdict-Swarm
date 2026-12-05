import { describe, expect, it } from 'vitest';
import { RISK_DEFAULTS } from '@/core/constants';
import {
  buildEnsip25RegistrationKey,
  computeDynamicDrawdownBudgetUsd,
  encodeErc7930EvmAddress,
  parseEnsGovernanceRecords,
} from '@/core/ens-policy';

describe('ENSv2 Governance Policy Parser, ENSIP-25 ERC-7930 Encoder & Dynamic HITL Budget', () => {
  it('matches official ENSIP-25 ERC-7930 binary encoding vectors for Mainnet (1) and Hedera Testnet (296)', () => {
    // Official ENSIP-25 Mainnet reference vector
    expect(
      encodeErc7930EvmAddress(1, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432')
    ).toBe('0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432');

    // Hedera Testnet (chainId = 296 = 0x0128 -> 2-byte chain reference)
    expect(
      encodeErc7930EvmAddress(296, '0x8004A818BFB912233c491871b3d84c89A494BD9e')
    ).toBe('0x00010000020128148004a818bfb912233c491871b3d84c89a494bd9e');

    expect(
      buildEnsip25RegistrationKey(296, '0x8004A818BFB912233c491871b3d84c89A494BD9e', '42')
    ).toBe(
      'agent-registration[0x00010000020128148004a818bfb912233c491871b3d84c89a494bd9e][42]'
    );
  });

  it('rejects malformed addresses, non-positive chainIds, and non-numeric agentIds', () => {
    expect(() => encodeErc7930EvmAddress(0, '0x8004A818BFB912233c491871b3d84c89A494BD9e')).toThrow();
    expect(() => encodeErc7930EvmAddress(296, 'not-an-address')).toThrow();
    expect(() =>
      buildEnsip25RegistrationKey(296, '0x8004A818BFB912233c491871b3d84c89A494BD9e', 'abc')
    ).toThrow();
  });

  it('parses valid dynamic Sepolia ENSv2 governance records with resolvedFromChain=true', () => {
    const policy = parseEnsGovernanceRecords(
      'VerdictSwarm.eth',
      {
        'risk.max_notional': '375.5',
        'risk.min_rr': '2.25',
        'hedera.hcs_topic': '0.0.11740516',
      },
      1_765_400_000
    );

    expect(policy).toEqual({
      parentDomain: 'verdictswarm.eth',
      maxNotionalUsd: 375.5,
      minRewardToRisk: 2.25,
      hcsTopicId: '0.0.11740516',
      resolvedFromChain: true,
      resolvedAt: 1_765_400_000,
    });
  });

  it('strictly rejects missing, non-numeric, zero, or out-of-range ENSv2 records (zero silent hardcoding)', () => {
    expect(() =>
      parseEnsGovernanceRecords('verdictswarm.eth', {
        'risk.min_rr': '2.0',
        'hedera.hcs_topic': '0.0.11740516',
      })
    ).toThrow(/risk\.max_notional/);

    expect(() =>
      parseEnsGovernanceRecords('verdictswarm.eth', {
        'risk.max_notional': '-50',
        'risk.min_rr': '2.0',
        'hedera.hcs_topic': '0.0.11740516',
      })
    ).toThrow(/risk\.max_notional/);

    expect(() =>
      parseEnsGovernanceRecords('verdictswarm.eth', {
        'risk.max_notional': '250',
        'risk.min_rr': '0.5',
        'hedera.hcs_topic': '0.0.11740516',
      })
    ).toThrow(/risk\.min_rr/);

    expect(() =>
      parseEnsGovernanceRecords('verdictswarm.eth', {
        'risk.max_notional': '250',
        'risk.min_rr': '2.0',
        'hedera.hcs_topic': 'invalid-topic',
      })
    ).toThrow(/hedera\.hcs_topic/);
  });

  it('tunes standard vs HIGH_VALUE_ESCALATION ticket budgets across 2%–15% realized volatility regimes', () => {
    const cleanNetEdge = 0.65;

    for (const maxNotionalUsd of [150, 250, 400]) {
      for (const realizedVolatility of [0.02, 0.05, 0.1, 0.14]) {
        const standardBudget = computeDynamicDrawdownBudgetUsd({
          maxNotionalUsd,
          realizedVolatility,
          chaosMode: 'NONE',
        });
        const standardSize = Math.min(
          RISK_DEFAULTS.HARD_POSITION_CAP_USD,
          standardBudget * (cleanNetEdge / (realizedVolatility * RISK_DEFAULTS.VOLATILITY_SCALE_K))
        );
        // Standard clean cycle lands strictly below resolved ENSv2 cap (APPROVE_AUTONOMOUS)
        expect(standardSize).toBeGreaterThan(20);
        expect(standardSize).toBeLessThanOrEqual(maxNotionalUsd);

        const escalationBudget = computeDynamicDrawdownBudgetUsd({
          maxNotionalUsd,
          realizedVolatility,
          chaosMode: 'HIGH_VALUE_ESCALATION',
        });
        const escalationSize = Math.min(
          RISK_DEFAULTS.HARD_POSITION_CAP_USD,
          escalationBudget * (cleanNetEdge / (realizedVolatility * RISK_DEFAULTS.VOLATILITY_SCALE_K))
        );
        // HIGH_VALUE_ESCALATION reliably crosses resolved ENSv2 cap into ESCALATE_HITL even at ~10-14% vol
        expect(escalationSize).toBeGreaterThan(maxNotionalUsd);
        expect(escalationSize).toBeLessThanOrEqual(RISK_DEFAULTS.HARD_POSITION_CAP_USD);
      }
    }
  });
});
