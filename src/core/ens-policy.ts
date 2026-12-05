import {
  EnsPolicySnapshotSchema,
  type ChaosMode,
  type EnsPolicySnapshot,
} from './schemas';

const EVM_ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/;
const HEDERA_ENTITY_REGEX = /^0\.0\.\d+$/;

/**
 * Encodes an EVM chain ID + 20-byte address into an ERC-7930 Interoperable Address
 * binary envelope (hex string) as required by ENSIP-25 `agent-registration[<registry>][<agentId>]`.
 *
 * Binary format (big-endian):
 * - Version:              2 bytes (`0x0001`)
 * - ChainType (EIP-155):  2 bytes (`0x0000`)
 * - ChainReferenceLength: 1 byte  (minimal big-endian byte length of chainId)
 * - ChainReference:       N bytes (big-endian unsigned chainId)
 * - AddressLength:        1 byte  (`0x14` = 20 bytes)
 * - Address:              20 bytes (lowercase hex)
 *
 * Reference vector (Ethereum Mainnet chainId=1, 0x8004A169...):
 *   0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432
 * Hedera Testnet vector (chainId=296 = 0x0128, 0x8004A818...):
 *   0x00010000020128148004a818bfb912233c491871b3d84c89a494bd9e
 */
export function encodeErc7930EvmAddress(
  chainId: number | bigint,
  evmAddress: string
): `0x${string}` {
  const chainBig = typeof chainId === 'bigint' ? chainId : BigInt(chainId);
  if (chainBig <= 0n) {
    throw new Error(`Invalid EIP-155 chainId for ERC-7930 encoding: ${chainId}`);
  }
  const trimmedAddr = evmAddress.trim();
  if (!EVM_ADDRESS_REGEX.test(trimmedAddr)) {
    throw new Error(`Invalid 20-byte EVM address for ERC-7930 encoding: "${evmAddress}"`);
  }

  let chainHex = chainBig.toString(16);
  if (chainHex.length % 2 !== 0) {
    chainHex = `0${chainHex}`;
  }
  const chainByteLen = chainHex.length / 2;
  if (chainByteLen > 255) {
    throw new Error(`ChainId ${chainBig.toString()} exceeds ERC-7930 1-byte length prefix`);
  }

  const chainLenHex = chainByteLen.toString(16).padStart(2, '0');
  const addrHex = trimmedAddr.slice(2).toLowerCase();

  return `0x00010000${chainLenHex}${chainHex}14${addrHex}`;
}

/**
 * Builds the canonical ENSIP-25 text-record key binding an ENS name to an on-chain
 * ERC-8004 agent registration: `agent-registration[<erc7930Registry>][<agentId>]`.
 */
export function buildEnsip25RegistrationKey(
  chainId: number | bigint,
  registryAddress: string,
  agentId: string | number | bigint
): string {
  const idStr = String(agentId).trim();
  if (!/^\d+$/.test(idStr)) {
    throw new Error(`Invalid ERC-8004 agentId for ENSIP-25 key: "${agentId}"`);
  }
  const erc7930 = encodeErc7930EvmAddress(chainId, registryAddress);
  return `agent-registration[${erc7930}][${idStr}]`;
}

export interface RawEnsGovernanceRecords {
  'risk.max_notional'?: string | null;
  'risk.min_rr'?: string | null;
  'hedera.hcs_topic'?: string | null;
  [key: string]: string | null | undefined;
}

/**
 * Strictly parses and validates live ENSv2 governance text records resolved from Sepolia.
 * Enforces AGENTS.md Hard Invariant #3: zero silent hardcoded fallbacks when on-chain
 * risk records are missing or malformed.
 */
export function parseEnsGovernanceRecords(
  parentDomain: string,
  records: RawEnsGovernanceRecords,
  resolvedAt: number = Math.floor(Date.now() / 1000)
): EnsPolicySnapshot {
  const cleanDomain = parentDomain.trim().toLowerCase();
  if (!cleanDomain || !cleanDomain.includes('.')) {
    throw new Error(`Invalid ENS parent domain: "${parentDomain}"`);
  }

  const rawMaxNotional = records['risk.max_notional']?.trim();
  if (!rawMaxNotional) {
    throw new Error(
      `Missing on-chain ENSv2 text record "risk.max_notional" on ${cleanDomain}`
    );
  }
  const maxNotionalUsd = Number(rawMaxNotional);
  if (!Number.isFinite(maxNotionalUsd) || maxNotionalUsd <= 0 || maxNotionalUsd > 100_000) {
    throw new Error(
      `Invalid ENSv2 "risk.max_notional" value "${rawMaxNotional}" on ${cleanDomain} (expected positive number <= 100000)`
    );
  }

  const rawMinRr = records['risk.min_rr']?.trim();
  if (!rawMinRr) {
    throw new Error(
      `Missing on-chain ENSv2 text record "risk.min_rr" on ${cleanDomain}`
    );
  }
  const minRewardToRisk = Number(rawMinRr);
  if (!Number.isFinite(minRewardToRisk) || minRewardToRisk < 1.0 || minRewardToRisk > 20.0) {
    throw new Error(
      `Invalid ENSv2 "risk.min_rr" value "${rawMinRr}" on ${cleanDomain} (expected number in [1.0, 20.0])`
    );
  }

  const rawHcsTopic = records['hedera.hcs_topic']?.trim();
  if (!rawHcsTopic || !HEDERA_ENTITY_REGEX.test(rawHcsTopic)) {
    throw new Error(
      `Missing or malformed ENSv2 text record "hedera.hcs_topic" ("${rawHcsTopic ?? ''}") on ${cleanDomain}`
    );
  }

  return EnsPolicySnapshotSchema.parse({
    parentDomain: cleanDomain,
    maxNotionalUsd: Number(maxNotionalUsd.toFixed(4)),
    minRewardToRisk: Number(minRewardToRisk.toFixed(4)),
    hcsTopicId: rawHcsTopic,
    resolvedFromChain: true,
    resolvedAt,
  });
}

export interface DynamicBudgetInput {
  maxNotionalUsd: number;
  chaosMode: ChaosMode;
}

/**
 * Computes the volatility-independent treasury drawdown budget (`B_drawdown`) scaled
 * strictly from the live Sepolia ENSv2 autonomy cap (`risk.max_notional`) and scenario mode:
 * - Standard cycles allocate `3 × risk.max_notional` (e.g., `$750` for a `$250` cap).
 * - `HIGH_VALUE_ESCALATION` allocates `40 × risk.max_notional` (e.g., `$10,000` for a `$250`
 *   cap, capped at `$30,000`), so directional proposals reliably cross the live ENSv2 cap into
 *   `ESCALATE_HITL` even at ~12% volatility and moderate cross-desk JSD, while honoring `S_max = $1,000`.
 *
 * CRITICAL: `B_drawdown` NEVER multiplies by live `sigma_realized`, preserving genuine
 * inverse-volatility sizing in `evaluateDeterministicVerdict()` (when volatility doubles,
 * `S*` strictly cuts in half) and avoiding low-cap false escalations.
 */
export function computeDynamicDrawdownBudgetUsd(input: DynamicBudgetInput): number {
  const safeCap = Math.max(25, input.maxNotionalUsd);

  if (input.chaosMode === 'HIGH_VALUE_ESCALATION') {
    return Math.min(30_000, Math.round(safeCap * 40));
  }

  return Math.min(12_000, Math.round(safeCap * 3));
}
