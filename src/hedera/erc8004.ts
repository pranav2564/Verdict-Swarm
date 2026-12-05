import { createUaid } from '@hashgraphonline/standards-sdk';
import { PrivateKey } from '@hiero-ledger/sdk';
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  defineChain,
  fromHex,
  http,
  keccak256,
  toHex,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { resolveAppBaseUrl } from '@/core/app-url';
import {
  computeCycleReputationFeedback,
  DEFAULT_STRATEGIST_SCORES,
  normalizeReputationWeights,
  REPUTATION_FEEDBACK_VALUES,
  scaleErc8004SummaryToScore,
  type StrategistScores,
  type StrategistWeights,
} from '@/core/reputation';
import {
  Erc8004FeedbackReceiptSchema,
  type AgentRole,
  type DeterministicVerdict,
  type Erc8004FeedbackReceipt,
  type RedTeamVerdict,
  type StrategistProposal,
  type StrategistRole,
} from '@/core/schemas';
import {
  buildHashScanTxUrl,
  getConfiguredHcsTopicId,
  getHederaRpcUrl,
} from './client';

export const HEDERA_TESTNET_CHAIN_ID = 296 as const;
export const DEFAULT_ERC8004_IDENTITY_REGISTRY =
  '0x8004A818BFB912233c491871b3d84c89A494BD9e' as Address;
export const DEFAULT_ERC8004_REPUTATION_REGISTRY =
  '0x8004B663056A597Dffe9eCcC1965A193B7388713' as Address;

export const ERC8004_FEEDBACK_TAG1 = 'verdict-swarm' as const;

export const ERC8004_IDENTITY_ABI = [
  {
    type: 'function',
    name: 'register',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'agentURI', type: 'string' },
      {
        name: 'metadata',
        type: 'tuple[]',
        components: [
          { name: 'metadataKey', type: 'string' },
          { name: 'metadataValue', type: 'bytes' },
        ],
      },
    ],
    outputs: [{ name: 'agentId', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'setMetadata',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'metadataKey', type: 'string' },
      { name: 'metadataValue', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'getMetadata',
    stateMutability: 'view',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'metadataKey', type: 'string' },
    ],
    outputs: [{ name: '', type: 'bytes' }],
  },
  {
    type: 'function',
    name: 'ownerOf',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function',
    name: 'tokenURI',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [{ name: '', type: 'string' }],
  },
  {
    type: 'event',
    name: 'Registered',
    anonymous: false,
    inputs: [
      { indexed: true, name: 'agentId', type: 'uint256' },
      { indexed: false, name: 'agentURI', type: 'string' },
      { indexed: true, name: 'owner', type: 'address' },
    ],
  },
] as const;

export const ERC8004_REPUTATION_ABI = [
  {
    type: 'function',
    name: 'giveFeedback',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'value', type: 'int128' },
      { name: 'valueDecimals', type: 'uint8' },
      { name: 'tag1', type: 'string' },
      { name: 'tag2', type: 'string' },
      { name: 'endpoint', type: 'string' },
      { name: 'feedbackURI', type: 'string' },
      { name: 'feedbackHash', type: 'bytes32' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'revokeFeedback',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'feedbackIndex', type: 'uint64' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'getSummary',
    stateMutability: 'view',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'clientAddresses', type: 'address[]' },
      { name: 'tag1', type: 'string' },
      { name: 'tag2', type: 'string' },
    ],
    outputs: [
      { name: 'count', type: 'uint64' },
      { name: 'summaryValue', type: 'int128' },
      { name: 'summaryValueDecimals', type: 'uint8' },
    ],
  },
  {
    type: 'function',
    name: 'getClients',
    stateMutability: 'view',
    inputs: [{ name: 'agentId', type: 'uint256' }],
    outputs: [{ name: '', type: 'address[]' }],
  },
  {
    type: 'function',
    name: 'readAllFeedback',
    stateMutability: 'view',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'clientAddresses', type: 'address[]' },
      { name: 'tag1', type: 'string' },
      { name: 'tag2', type: 'string' },
      { name: 'includeRevoked', type: 'bool' },
    ],
    outputs: [
      { name: 'clients', type: 'address[]' },
      { name: 'feedbackIndexes', type: 'uint64[]' },
      { name: 'values', type: 'int128[]' },
      { name: 'valueDecimals', type: 'uint8[]' },
      { name: 'tag1s', type: 'string[]' },
      { name: 'tag2s', type: 'string[]' },
      { name: 'revokedStatuses', type: 'bool[]' },
    ],
  },
] as const;

const ROLE_DISPLAY_NAMES: Record<AgentRole, string> = {
  macro: 'Verdict Swarm Macro Strategist',
  event: 'Verdict Swarm Event Strategist',
  orderbook: 'Verdict Swarm Orderbook Strategist',
  redteam: 'Verdict Swarm Red-Team Critic',
};

const ROLE_SKILLS: Record<AgentRole, number[]> = {
  macro: [0, 1],
  event: [0, 2],
  orderbook: [0, 3],
  redteam: [0, 4],
};

function getHederaTestnetViemChain() {
  return defineChain({
    id: HEDERA_TESTNET_CHAIN_ID,
    name: 'Hedera Testnet',
    nativeCurrency: { name: 'HBAR', symbol: 'HBAR', decimals: 18 },
    rpcUrls: {
      default: { http: [getHederaRpcUrl()] },
    },
    blockExplorers: {
      default: { name: 'HashScan', url: 'https://hashscan.io/testnet' },
    },
    testnet: true,
  });
}

function normalizeEvmPrivateKey(rawKey: string | undefined, envName: string): Hex {
  const trimmed = rawKey?.trim() ?? '';
  if (!trimmed || trimmed === '0x') {
    throw new Error(`Missing or empty ${envName} in environment`);
  }
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(trimmed)) {
    return (trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`) as Hex;
  }
  // Support DER-encoded ECDSA Hedera keys cleanly
  const pk = PrivateKey.fromStringECDSA(trimmed);
  return `0x${pk.toStringRaw()}` as Hex;
}

export function getErc8004IdentityRegistryAddress(): Address {
  const raw = process.env.ERC8004_IDENTITY_REGISTRY?.trim();
  return (raw && /^0x[0-9a-fA-F]{40}$/.test(raw)
    ? raw
    : DEFAULT_ERC8004_IDENTITY_REGISTRY) as Address;
}

export function getErc8004ReputationRegistryAddress(): Address {
  const raw = process.env.ERC8004_REPUTATION_REGISTRY?.trim();
  return (raw && /^0x[0-9a-fA-F]{40}$/.test(raw)
    ? raw
    : DEFAULT_ERC8004_REPUTATION_REGISTRY) as Address;
}

export function getHederaEvmPublicClient() {
  return createPublicClient({
    chain: getHederaTestnetViemChain(),
    transport: http(getHederaRpcUrl()),
  });
}

export function getHederaOperatorEvmAccount(): PrivateKeyAccount {
  return privateKeyToAccount(
    normalizeEvmPrivateKey(process.env.HEDERA_PRIVATE_KEY, 'HEDERA_PRIVATE_KEY')
  );
}

/**
 * Independent Risk Evaluator account (`HEDERA_HUMAN_PRIVATE_KEY` -> 0.0.11726942).
 * Required by ERC-8004 ReputationRegistry's anti-self-feedback security invariant
 * (`!isAuthorizedOrOwner(msg.sender, agentId)`).
 */
export function getHederaEvaluatorEvmAccount(): PrivateKeyAccount {
  return privateKeyToAccount(
    normalizeEvmPrivateKey(process.env.HEDERA_HUMAN_PRIVATE_KEY, 'HEDERA_HUMAN_PRIVATE_KEY')
  );
}

export function getHederaOperatorWalletClient() {
  return createWalletClient({
    account: getHederaOperatorEvmAccount(),
    chain: getHederaTestnetViemChain(),
    transport: http(getHederaRpcUrl()),
  });
}

export function getHederaEvaluatorWalletClient() {
  return createWalletClient({
    account: getHederaEvaluatorEvmAccount(),
    chain: getHederaTestnetViemChain(),
    transport: http(getHederaRpcUrl()),
  });
}

export type ConfiguredAgentIds = Record<AgentRole, string | null>;

export function getConfiguredErc8004AgentIds(): ConfiguredAgentIds {
  const parseId = (raw: string | undefined): string | null => {
    const trimmed = raw?.trim() ?? '';
    return /^\d+$/.test(trimmed) ? trimmed : null;
  };
  return {
    macro: parseId(process.env.ERC8004_MACRO_AGENT_ID),
    event: parseId(process.env.ERC8004_EVENT_AGENT_ID),
    orderbook: parseId(process.env.ERC8004_ORDERBOOK_AGENT_ID),
    redteam: parseId(process.env.ERC8004_REDTEAM_AGENT_ID),
  };
}

export function getConfiguredHcs14Uaids(): Record<AgentRole, string | null> {
  const read = (raw: string | undefined): string | null => {
    const trimmed = raw?.trim() ?? '';
    return trimmed.startsWith('uaid:') ? trimmed : null;
  };
  return {
    macro: read(process.env.HCS14_MACRO_UAID),
    event: read(process.env.HCS14_EVENT_UAID),
    orderbook: read(process.env.HCS14_ORDERBOOK_UAID),
    redteam: read(process.env.HCS14_REDTEAM_UAID),
  };
}

/**
 * Deterministically derives a portable HCS-14 `uaid:aid:...` Universal Agent Identifier
 * via `@hashgraphonline/standards-sdk` binding the agent's Hedera Testnet ERC-8004 ID
 * and Ethereum Sepolia ENSv2 subname.
 */
export async function deriveAgentHcs14Uaid(
  role: AgentRole,
  agentId: string,
  parentDomain: string = process.env.ENS_PARENT_DOMAIN?.trim() || 'verdictswarm.eth'
): Promise<string> {
  const operatorId = process.env.HEDERA_ACCOUNT_ID?.trim();
  if (!operatorId || !/^0\.0\.\d+$/.test(operatorId)) {
    throw new Error('Missing or invalid HEDERA_ACCOUNT_ID required to derive HCS-14 UAID');
  }
  const nativeId = `hedera:testnet:${operatorId}`;
  const ensSubname = `${role}.${parentDomain.trim().toLowerCase()}`;

  return createUaid(
    {
      registry: 'erc-8004',
      name: ROLE_DISPLAY_NAMES[role],
      version: '1.0.0',
      protocol: 'a2a',
      nativeId,
      skills: ROLE_SKILLS[role],
    },
    {
      registry: 'erc-8004',
      proto: 'a2a',
      nativeId,
      uid: agentId,
      domain: ensSubname,
    },
    { includeParams: true }
  );
}

/**
 * Registers a single ERC-8004 agent NFT on Hedera Testnet IdentityRegistry (Operator wallet),
 * stores on-chain `ens`, `role`, `hcs_topic`, and `uaid` metadata for ENSIP-25 bidirectional
 * verification, and returns the minted `agentId` + HCS-14 `uaid:aid:...`.
 */
export async function mintErc8004AgentIdentity(params: {
  role: AgentRole;
  parentDomain: string;
  hcsTopicId: string;
  appBaseUrl: string;
}): Promise<{
  agentId: string;
  uaid: string;
  registerTxHash: Hex;
  metadataTxHash: Hex;
  ownerAddress: Address;
}> {
  const publicClient = getHederaEvmPublicClient();
  const walletClient = getHederaOperatorWalletClient();
  const identityRegistry = getErc8004IdentityRegistryAddress();
  const ensName = `${params.role}.${params.parentDomain.trim().toLowerCase()}`;
  const endpointUrl =
    params.role === 'redteam'
      ? `${params.appBaseUrl.replace(/\/$/, '')}/api/audit`
      : `${params.appBaseUrl.replace(/\/$/, '')}/api/cycle/run`;

  const registrationCard = {
    type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
    name: ROLE_DISPLAY_NAMES[params.role],
    description: `Verdict Swarm ${params.role.toUpperCase()} autonomous trading-committee agent on Hedera Testnet.`,
    ens: ensName,
    role: params.role,
    network: 'hedera:testnet',
    chainId: HEDERA_TESTNET_CHAIN_ID,
    hcsAuditTopic: params.hcsTopicId,
    services: [{ name: 'https', endpoint: endpointUrl }],
  };

  const agentUri = `data:application/json;base64,${Buffer.from(
    JSON.stringify(registrationCard),
    'utf8'
  ).toString('base64')}`;

  const registerTxHash = await walletClient.writeContract({
    address: identityRegistry,
    abi: ERC8004_IDENTITY_ABI,
    functionName: 'register',
    args: [
      agentUri,
      [
        { metadataKey: 'ens', metadataValue: toHex(ensName) },
        { metadataKey: 'role', metadataValue: toHex(params.role) },
        { metadataKey: 'hcs_topic', metadataValue: toHex(params.hcsTopicId) },
      ],
    ],
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: registerTxHash });
  if (receipt.status !== 'success') {
    throw new Error(`ERC-8004 register() failed for ${params.role}: tx ${registerTxHash}`);
  }

  let mintedId: bigint | null = null;
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== identityRegistry.toLowerCase()) continue;
    try {
      const decoded = decodeEventLog({
        abi: ERC8004_IDENTITY_ABI,
        data: log.data,
        topics: log.topics,
      });
      if (decoded.eventName === 'Registered') {
        mintedId = decoded.args.agentId;
        break;
      }
    } catch {
      // Ignore Transfer or non-matching ERC-721 logs
    }
  }

  if (mintedId === null) {
    throw new Error(`Could not find Registered event log in tx ${registerTxHash}`);
  }

  const agentId = mintedId.toString();
  const uaid = await deriveAgentHcs14Uaid(params.role, agentId, params.parentDomain);

  const metadataTxHash = await walletClient.writeContract({
    address: identityRegistry,
    abi: ERC8004_IDENTITY_ABI,
    functionName: 'setMetadata',
    args: [mintedId, 'uaid', toHex(uaid)],
  });
  const metaReceipt = await publicClient.waitForTransactionReceipt({ hash: metadataTxHash });
  if (metaReceipt.status !== 'success') {
    throw new Error(`ERC-8004 setMetadata(uaid) failed for agent ${agentId}`);
  }

  return {
    agentId,
    uaid,
    registerTxHash,
    metadataTxHash,
    ownerAddress: walletClient.account.address,
  };
}

/**
 * Checks whether an ERC-8004 `agentId` exists on Hedera Testnet and returns its owner + `ens` metadata.
 */
export async function readErc8004AgentMetadata(agentId: string): Promise<{
  exists: boolean;
  owner: Address | null;
  ens: string | null;
  uaid: string | null;
}> {
  if (!/^\d+$/.test(agentId.trim())) {
    return { exists: false, owner: null, ens: null, uaid: null };
  }
  const publicClient = getHederaEvmPublicClient();
  const identityRegistry = getErc8004IdentityRegistryAddress();
  const idBig = BigInt(agentId.trim());

  try {
    const owner = await publicClient.readContract({
      address: identityRegistry,
      abi: ERC8004_IDENTITY_ABI,
      functionName: 'ownerOf',
      args: [idBig],
    });
    const [rawEns, rawUaid] = await Promise.all([
      publicClient.readContract({
        address: identityRegistry,
        abi: ERC8004_IDENTITY_ABI,
        functionName: 'getMetadata',
        args: [idBig, 'ens'],
      }),
      publicClient.readContract({
        address: identityRegistry,
        abi: ERC8004_IDENTITY_ABI,
        functionName: 'getMetadata',
        args: [idBig, 'uaid'],
      }),
    ]);

    const decodeUtf8 = (hex: Hex): string | null => {
      if (!hex || hex === '0x') return null;
      const text = fromHex(hex, 'string').replace(/\0+$/, '').trim();
      return text || null;
    };

    return {
      exists: true,
      owner,
      ens: decodeUtf8(rawEns),
      uaid: decodeUtf8(rawUaid),
    };
  } catch {
    return { exists: false, owner: null, ens: null, uaid: null };
  }
}

export interface LiveReputationSnapshot {
  scores: StrategistScores;
  weights: StrategistWeights;
  feedbackCounts: Record<StrategistRole, number>;
  agentIds: Record<StrategistRole, string | null>;
  uaids: Record<StrategistRole, string | null>;
  evaluatorAddress: Address | null;
  reputationRegistry: Address;
  identityRegistry: Address;
  source: 'erc8004-live' | 'default-unprovisioned';
}

/**
 * Reads live on-chain strategist reputation summaries from Hedera Testnet ERC-8004
 * `ReputationRegistry.getSummary()` and normalizes them into bounded weights `w_i in [0.10, 0.60]`.
 */
export async function readLiveStrategistReputation(
  parentDomain: string = process.env.ENS_PARENT_DOMAIN?.trim() || 'verdictswarm.eth'
): Promise<LiveReputationSnapshot> {
  const configuredIds = getConfiguredErc8004AgentIds();
  const configuredUaids = getConfiguredHcs14Uaids();
  const reputationRegistry = getErc8004ReputationRegistryAddress();
  const identityRegistry = getErc8004IdentityRegistryAddress();

  const roles: readonly StrategistRole[] = ['macro', 'event', 'orderbook'];
  const allProvisioned = roles.every((r) => configuredIds[r] !== null);

  let evaluatorAddress: Address | null = null;
  try {
    evaluatorAddress = getHederaEvaluatorEvmAccount().address;
  } catch {
    evaluatorAddress = null;
  }

  if (!allProvisioned || !evaluatorAddress) {
    const scores = { ...DEFAULT_STRATEGIST_SCORES };
    return {
      scores,
      weights: normalizeReputationWeights(scores),
      feedbackCounts: { macro: 0, event: 0, orderbook: 0 },
      agentIds: {
        macro: configuredIds.macro,
        event: configuredIds.event,
        orderbook: configuredIds.orderbook,
      },
      uaids: {
        macro: configuredUaids.macro,
        event: configuredUaids.event,
        orderbook: configuredUaids.orderbook,
      },
      evaluatorAddress,
      reputationRegistry,
      identityRegistry,
      source: 'default-unprovisioned',
    };
  }

  const publicClient = getHederaEvmPublicClient();

  const summaries = await Promise.all(
    roles.map(async (role) => {
      const agentId = configuredIds[role]!;
      const idBig = BigInt(agentId);
      const [count, summaryValue, summaryDecimals] = await publicClient.readContract({
        address: reputationRegistry,
        abi: ERC8004_REPUTATION_ABI,
        functionName: 'getSummary',
        args: [idBig, [evaluatorAddress!], ERC8004_FEEDBACK_TAG1, ''],
      });
      const uaid =
        configuredUaids[role] ?? (await deriveAgentHcs14Uaid(role, agentId, parentDomain));
      return {
        role,
        agentId,
        uaid,
        count: Number(count),
        score: scaleErc8004SummaryToScore(count, summaryValue, summaryDecimals),
      };
    })
  );

  const scores: StrategistScores = {
    macro: summaries.find((s) => s.role === 'macro')?.score ?? 100,
    event: summaries.find((s) => s.role === 'event')?.score ?? 100,
    orderbook: summaries.find((s) => s.role === 'orderbook')?.score ?? 100,
  };

  return {
    scores,
    weights: normalizeReputationWeights(scores),
    feedbackCounts: {
      macro: summaries.find((s) => s.role === 'macro')?.count ?? 0,
      event: summaries.find((s) => s.role === 'event')?.count ?? 0,
      orderbook: summaries.find((s) => s.role === 'orderbook')?.count ?? 0,
    },
    agentIds: {
      macro: configuredIds.macro,
      event: configuredIds.event,
      orderbook: configuredIds.orderbook,
    },
    uaids: {
      macro: summaries.find((s) => s.role === 'macro')?.uaid ?? null,
      event: summaries.find((s) => s.role === 'event')?.uaid ?? null,
      orderbook: summaries.find((s) => s.role === 'orderbook')?.uaid ?? null,
    },
    evaluatorAddress,
    reputationRegistry,
    identityRegistry,
    source: 'erc8004-live',
  };
}

/**
 * Seeds one baseline feedback attestation (`value = 100`, `tag2 = "baseline"`) from the
 * Evaluator account for a strategist agent if it has 0 existing attestations.
 */
export async function seedBaselineStrategistFeedback(params: {
  role: StrategistRole;
  agentId: string;
  hcsTopicId: string;
  appBaseUrl: string;
}): Promise<{ seeded: boolean; txHash: Hex | null; hashscanTxUrl: string | null }> {
  const publicClient = getHederaEvmPublicClient();
  const evaluatorWallet = getHederaEvaluatorWalletClient();
  const reputationRegistry = getErc8004ReputationRegistryAddress();
  const idBig = BigInt(params.agentId);

  const [count] = await publicClient.readContract({
    address: reputationRegistry,
    abi: ERC8004_REPUTATION_ABI,
    functionName: 'getSummary',
    args: [idBig, [evaluatorWallet.account.address], ERC8004_FEEDBACK_TAG1, ''],
  });

  if (count > 0n) {
    return { seeded: false, txHash: null, hashscanTxUrl: null };
  }

  const feedbackUri = `hcs://${params.hcsTopicId}/1`;
  const feedbackHash = keccak256(
    toHex(
      JSON.stringify({
        type: 'baseline-seed',
        role: params.role,
        agentId: params.agentId,
        hcsTopicId: params.hcsTopicId,
        value: REPUTATION_FEEDBACK_VALUES.BASELINE_SEED,
      })
    )
  );

  const txHash = await evaluatorWallet.writeContract({
    address: reputationRegistry,
    abi: ERC8004_REPUTATION_ABI,
    functionName: 'giveFeedback',
    args: [
      idBig,
      BigInt(REPUTATION_FEEDBACK_VALUES.BASELINE_SEED),
      0,
      ERC8004_FEEDBACK_TAG1,
      'baseline',
      `${params.appBaseUrl.replace(/\/$/, '')}/api/cycle/run`,
      feedbackUri,
      feedbackHash,
    ],
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status !== 'success') {
    throw new Error(`ERC-8004 baseline giveFeedback failed for ${params.role} (${txHash})`);
  }

  return {
    seeded: true,
    txHash,
    hashscanTxUrl: buildHashScanTxUrl(txHash),
  };
}

export interface CycleReputationUpdateResult {
  beforeScores: StrategistScores;
  beforeWeights: StrategistWeights;
  afterScores: StrategistScores;
  afterWeights: StrategistWeights;
  hcsAnchorUri: string;
  receipts: Erc8004FeedbackReceipt[];
}

/**
 * Submits live post-verdict ERC-8004 ReputationRegistry feedback for all 3 strategists
 * from the independent Evaluator wallet (`0.0.11726942`), anchored to the cycle's HCS
 * topic & sequence number, then reads back the updated on-chain scores and weights.
 */
export async function submitCycleReputationFeedback(input: {
  cycleId: string;
  hcsTopicId: string;
  hcsSequenceNumber: number;
  verdict: DeterministicVerdict;
  redTeam: RedTeamVerdict;
  proposals: readonly StrategistProposal[];
  parentDomain?: string;
}): Promise<CycleReputationUpdateResult | null> {
  const parentDomain =
    input.parentDomain?.trim() || process.env.ENS_PARENT_DOMAIN?.trim() || 'verdictswarm.eth';
  const before = await readLiveStrategistReputation(parentDomain);
  if (before.source !== 'erc8004-live') {
    return null;
  }

  const publicClient = getHederaEvmPublicClient();
  const evaluatorWallet = getHederaEvaluatorWalletClient();
  const reputationRegistry = getErc8004ReputationRegistryAddress();
  const topicId = input.hcsTopicId || getConfiguredHcsTopicId() || '0.0.0';
  const hcsAnchorUri = `hcs://${topicId}/${input.hcsSequenceNumber}`;
  const endpoint = `${resolveAppBaseUrl()}/api/cycle/run`;

  const assessments = computeCycleReputationFeedback({
    verdict: input.verdict,
    redTeam: input.redTeam,
    proposals: input.proposals,
  });

  const validAssessments = assessments
    .map((assessment) => {
      const agentId = before.agentIds[assessment.role];
      return agentId ? { assessment, agentId } : null;
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  // Assign explicit sequential nonces from the Evaluator account so all 3 transactions
  // can be submitted and confirmed in parallel without nonce collisions (~3x faster on Vercel).
  const baseNonce = await publicClient.getTransactionCount({
    address: evaluatorWallet.account.address,
    blockTag: 'pending',
  });

  const submitted: Array<{
    assessment: (typeof validAssessments)[number]['assessment'];
    agentId: string;
    feedbackHash: Hex;
    txHash: Hex;
  }> = [];

  for (let i = 0; i < validAssessments.length; i++) {
    const { assessment, agentId } = validAssessments[i];
    const feedbackHash = keccak256(
      toHex(
        JSON.stringify({
          cycleId: input.cycleId,
          hcsTopicId: topicId,
          hcsSequenceNumber: input.hcsSequenceNumber,
          role: assessment.role,
          agentId,
          value: assessment.value,
          tag1: assessment.tag1,
          tag2: assessment.tag2,
        })
      )
    );

    const txHash = await evaluatorWallet.writeContract({
      address: reputationRegistry,
      abi: ERC8004_REPUTATION_ABI,
      functionName: 'giveFeedback',
      nonce: baseNonce + i,
      args: [
        BigInt(agentId),
        BigInt(assessment.value),
        0,
        assessment.tag1,
        assessment.tag2,
        endpoint,
        hcsAnchorUri,
        feedbackHash,
      ],
    });

    submitted.push({ assessment, agentId, feedbackHash, txHash });
  }

  const confirmedReceipts = await Promise.all(
    submitted.map(async (item) => {
      const txReceipt = await publicClient.waitForTransactionReceipt({ hash: item.txHash });
      if (txReceipt.status !== 'success') {
        throw new Error(
          `ERC-8004 giveFeedback reverted for ${item.assessment.role} (agentId=${item.agentId}, tx=${item.txHash})`
        );
      }
      return Erc8004FeedbackReceiptSchema.parse({
        role: item.assessment.role,
        agentId: item.agentId,
        value: item.assessment.value,
        tag1: item.assessment.tag1,
        tag2: item.assessment.tag2,
        reason: item.assessment.reason,
        feedbackUri: hcsAnchorUri,
        feedbackHash: item.feedbackHash,
        txHash: item.txHash,
        hashscanTxUrl: buildHashScanTxUrl(item.txHash),
      });
    })
  );

  const receipts: Erc8004FeedbackReceipt[] = confirmedReceipts;

  const after = await readLiveStrategistReputation(parentDomain);

  return {
    beforeScores: before.scores,
    beforeWeights: before.weights,
    afterScores: after.scores,
    afterWeights: after.weights,
    hcsAnchorUri,
    receipts,
  };
}

/**
 * Revokes a previously submitted Evaluator feedback attestation on ERC-8004
 * `ReputationRegistry` (useful for auditing/hygiene if a test entry was erroneously recorded).
 */
export async function revokeEvaluatorFeedback(
  agentId: string | bigint,
  feedbackIndex: number | bigint
): Promise<{ txHash: Hex; hashscanTxUrl: string }> {
  const publicClient = getHederaEvmPublicClient();
  const evaluatorWallet = getHederaEvaluatorWalletClient();
  const reputationRegistry = getErc8004ReputationRegistryAddress();

  const txHash = await evaluatorWallet.writeContract({
    address: reputationRegistry,
    abi: ERC8004_REPUTATION_ABI,
    functionName: 'revokeFeedback',
    args: [BigInt(agentId), BigInt(feedbackIndex)],
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status !== 'success') {
    throw new Error(`ERC-8004 revokeFeedback failed for agent ${agentId} index ${feedbackIndex}`);
  }

  return {
    txHash,
    hashscanTxUrl: buildHashScanTxUrl(txHash),
  };
}
