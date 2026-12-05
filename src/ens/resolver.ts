import { getRecords, getResolver } from '@ensdomains/ensjs/public';
import {
  computeResolverResource,
  getNameRegistries,
  getOwner,
  hasRoles,
} from '@ensdomains/ensjs/public/v2';
import { zeroAddress, type Address } from 'viem';
import {
  buildEnsip25RegistrationKey,
  parseEnsGovernanceRecords,
} from '@/core/ens-policy';
import {
  EnsAgentDirectoryEntrySchema,
  EnsSwarmDirectorySchema,
  type AgentRole,
  type EnsAgentDirectoryEntry,
  type EnsPolicySnapshot,
  type EnsSwarmDirectory,
} from '@/core/schemas';
import {
  deriveAgentHcs14Uaid,
  getConfiguredErc8004AgentIds,
  getConfiguredHcs14Uaids,
  getErc8004IdentityRegistryAddress,
  HEDERA_TESTNET_CHAIN_ID,
  readErc8004AgentMetadata,
} from '@/hedera/erc8004';
import {
  buildSepoliaEnsAppUrl,
  buildSepoliaEtherscanAddressUrl,
  getEnsParentDomain,
  getSepoliaPublicClient,
  tryGetSepoliaAccount,
} from './client';

const ALL_ROLES: readonly AgentRole[] = ['macro', 'event', 'orderbook', 'redteam'];
const GOVERNANCE_TEXT_KEYS = [
  'risk.max_notional',
  'risk.min_rr',
  'hedera.hcs_topic',
  'agent.status',
] as const;

const POLICY_CACHE_TTL_MS = 10_000;
let cachedPolicy: { key: string; expiresAt: number; value: EnsPolicySnapshot } | null = null;

export function clearEnsPolicyCache(): void {
  cachedPolicy = null;
}

function textsToMap(texts: readonly { key: string; value: string }[] | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  for (const entry of texts ?? []) {
    if (entry.value !== undefined && entry.value !== null && entry.value !== '') {
      map[entry.key] = entry.value;
    }
  }
  return map;
}

/**
 * Dynamically resolves Verdict Swarm governance risk policy (`risk.max_notional`,
 * `risk.min_rr`, `hedera.hcs_topic`) live from Ethereum Sepolia ENSv2.
 * Zero hardcoded risk values: throws if on-chain records are missing or invalid.
 */
export async function resolveEnsGovernancePolicy(options?: {
  parentDomain?: string;
  bypassCache?: boolean;
}): Promise<EnsPolicySnapshot> {
  const parentDomain = (options?.parentDomain?.trim() || getEnsParentDomain()).toLowerCase();
  const nowMs = Date.now();

  if (
    !options?.bypassCache &&
    cachedPolicy &&
    cachedPolicy.key === parentDomain &&
    cachedPolicy.expiresAt > nowMs
  ) {
    return cachedPolicy.value;
  }

  const publicClient = getSepoliaPublicClient();
  const records = await getRecords(publicClient, {
    name: parentDomain,
    texts: [...GOVERNANCE_TEXT_KEYS],
    contentHash: false,
    abi: false,
  });

  const textMap = textsToMap(records.texts);
  const policy = parseEnsGovernanceRecords(parentDomain, textMap, Math.floor(nowMs / 1000));

  cachedPolicy = {
    key: parentDomain,
    expiresAt: nowMs + POLICY_CACHE_TTL_MS,
    value: policy,
  };

  return policy;
}

/**
 * Resolves the complete live ENSv2 Swarm Directory from Ethereum Sepolia:
 * - Parent domain owner, `PermissionedResolver`, and `UserRegistry` subregistry
 * - Live governance policy (`risk.max_notional`, `risk.min_rr`, `hedera.hcs_topic`)
 * - Live ENSv2 Enhanced Access Control (EAC) role verification for Admin vs Agent
 * - All 4 agent subnames (`macro`, `event`, `orderbook`, `redteam`) with:
 *   - ENSIP-25 `agent-registration[<erc7930>][<agentId>]` + Hedera ERC-8004 bidirectional check
 *   - ENSIP-26 `agent-context` & `agent-endpoint[https]`
 *   - Portable HCS-14 `uaid:aid:...`
 */
export async function resolveFullEnsSwarmDirectory(options?: {
  parentDomain?: string;
  bypassCache?: boolean;
}): Promise<EnsSwarmDirectory> {
  const parentDomain = (options?.parentDomain?.trim() || getEnsParentDomain()).toLowerCase();
  const publicClient = getSepoliaPublicClient();
  const identityRegistry = getErc8004IdentityRegistryAddress();
  const configuredIds = getConfiguredErc8004AgentIds();
  const configuredUaids = getConfiguredHcs14Uaids();

  const [governancePolicy, ownerAddress, resolverAddress, registries] = await Promise.all([
    resolveEnsGovernancePolicy({ parentDomain, bypassCache: options?.bypassCache ?? true }),
    getOwner(publicClient, { name: parentDomain }).catch(() => null),
    getResolver(publicClient, { name: parentDomain }).catch(() => null),
    getNameRegistries(publicClient, { name: parentDomain }).catch(() => []),
  ]);

  const rawSubregistry = registries[0] ?? null;
  const subregistryAddress =
    rawSubregistry && rawSubregistry.toLowerCase() !== zeroAddress ? rawSubregistry : null;

  const adminAccount = tryGetSepoliaAccount('SEPOLIA_ADMIN_PRIVATE_KEY');
  const agentAccount = tryGetSepoliaAccount('SEPOLIA_AGENT_PRIVATE_KEY');
  const activeResolver =
    resolverAddress && resolverAddress.toLowerCase() !== zeroAddress
      ? (resolverAddress as Address)
      : null;

  let agentCanUpdateStatus = false;
  let agentCanMutateRiskCap = false;

  if (activeResolver && agentAccount) {
    const [canStatus, canRiskCap] = await Promise.all([
      hasRoles(publicClient, {
        resolverAddress: activeResolver,
        resource: computeResolverResource({ kind: 'text', key: 'agent.status' }),
        roles: ['ROLE_SET_TEXT'],
        account: agentAccount.address,
      }).catch(() => false),
      hasRoles(publicClient, {
        resolverAddress: activeResolver,
        resource: computeResolverResource({ kind: 'text', key: 'risk.max_notional' }),
        roles: ['ROLE_SET_TEXT'],
        account: agentAccount.address,
      }).catch(() => false),
    ]);
    agentCanUpdateStatus = canStatus;
    agentCanMutateRiskCap = canRiskCap;
  }

  const agents: EnsAgentDirectoryEntry[] = await Promise.all(
    ALL_ROLES.map(async (role) => {
      const ensName = `${role}.${parentDomain}`;
      const agentId = configuredIds[role];
      const ensip25Key = agentId
        ? buildEnsip25RegistrationKey(HEDERA_TESTNET_CHAIN_ID, identityRegistry, agentId)
        : null;

      const textKeys = ['agent-context', 'agent-endpoint[https]', 'agent.status'];
      if (ensip25Key) {
        textKeys.push(ensip25Key);
      }

      const [recordBundle, erc8004Meta] = await Promise.all([
        getRecords(publicClient, {
          name: ensName,
          texts: textKeys,
          contentHash: false,
          abi: false,
        }).catch(() => null),
        agentId
          ? readErc8004AgentMetadata(agentId)
          : Promise.resolve({ exists: false, owner: null, ens: null, uaid: null }),
      ]);

      const textMap = textsToMap(recordBundle?.texts);
      const ensip25Value = ensip25Key ? (textMap[ensip25Key] ?? null) : null;
      const ensip25Verified = Boolean(ensip25Value && ensip25Value.trim().length > 0);
      const erc8004MetadataEns = erc8004Meta.ens;
      const ensip25BidirectionalVerified = Boolean(
        ensip25Verified &&
          erc8004Meta.exists &&
          erc8004MetadataEns?.toLowerCase() === ensName.toLowerCase()
      );

      const uaid =
        configuredUaids[role] ??
        erc8004Meta.uaid ??
        (agentId ? await deriveAgentHcs14Uaid(role, agentId, parentDomain) : null);

      return EnsAgentDirectoryEntrySchema.parse({
        role,
        ensName,
        resolverAddress: recordBundle?.resolverAddress ?? activeResolver,
        erc8004AgentId: agentId,
        hcs14Uaid: uaid,
        ensip25Key,
        ensip25Value,
        ensip25Verified,
        erc8004MetadataEns,
        ensip25BidirectionalVerified,
        ensip26Context: textMap['agent-context'] ?? null,
        ensip26EndpointHttps: textMap['agent-endpoint[https]'] ?? null,
        agentStatus: textMap['agent.status'] ?? null,
      });
    })
  );

  return EnsSwarmDirectorySchema.parse({
    parentDomain,
    chainId: 11155111,
    network: 'ethereum:sepolia',
    ownerAddress:
      ownerAddress && ownerAddress.toLowerCase() !== zeroAddress ? ownerAddress : null,
    resolverAddress: activeResolver,
    subregistryAddress,
    governancePolicy,
    eacRoles: {
      adminAddress: adminAccount?.address ?? null,
      agentAddress: agentAccount?.address ?? null,
      agentCanUpdateStatus,
      agentCanMutateRiskCap,
    },
    agents,
    explorerLinks: {
      ensAppUrl: buildSepoliaEnsAppUrl(parentDomain),
      resolverEtherscanUrl: activeResolver ? buildSepoliaEtherscanAddressUrl(activeResolver) : null,
      subregistryEtherscanUrl: subregistryAddress
        ? buildSepoliaEtherscanAddressUrl(subregistryAddress)
        : null,
    },
    resolvedAt: Math.floor(Date.now() / 1000),
  });
}
