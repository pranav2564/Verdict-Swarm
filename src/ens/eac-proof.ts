import { getRecords, getResolver } from '@ensdomains/ensjs/public';
import { computeResolverResource, hasRoles } from '@ensdomains/ensjs/public/v2';
import {
  BaseError,
  ContractFunctionRevertedError,
  toHex,
  zeroAddress,
  type Address,
} from 'viem';
import { packetToBytes } from 'viem/ens';
import { EacRevertProofSchema, type EacRevertProof } from '@/core/schemas';
import {
  buildSepoliaEtherscanTxUrl,
  getEnsParentDomain,
  getSepoliaAgentAccount,
  getSepoliaAgentWalletClient,
  getSepoliaPublicClient,
} from './client';
import { clearEnsPolicyCache } from './resolver';

/**
 * Minimal verified ABI for ENSv2 `PermissionedResolver` (`0x115eb53F0c60696633855F90b138178Fb40b2b2C`)
 * covering `setText(bytes,string,string)` and Enhanced Access Control custom errors.
 */
export const PERMISSIONED_RESOLVER_SET_TEXT_ABI = [
  {
    type: 'function',
    name: 'setText',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'name', type: 'bytes' },
      { name: 'key', type: 'string' },
      { name: 'value', type: 'string' },
    ],
    outputs: [],
  },
  {
    type: 'error',
    name: 'EACUnauthorizedAccountRoles',
    inputs: [
      { name: 'resource', type: 'uint256' },
      { name: 'roleBitmap', type: 'uint256' },
      { name: 'account', type: 'address' },
    ],
  },
  {
    type: 'error',
    name: 'EACCannotGrantRoles',
    inputs: [
      { name: 'resource', type: 'uint256' },
      { name: 'roleBitmap', type: 'uint256' },
      { name: 'account', type: 'address' },
    ],
  },
] as const;

async function readCurrentMaxNotional(parentDomain: string): Promise<string> {
  const publicClient = getSepoliaPublicClient();
  const res = await getRecords(publicClient, {
    name: parentDomain,
    texts: ['risk.max_notional'],
    contentHash: false,
    abi: false,
  });
  return res.texts.find((t) => t.key === 'risk.max_notional')?.value ?? 'unset';
}

/**
 * Live Ethereum Sepolia ENSv2 Enhanced Access Control (EAC) security proof:
 * 1. Dynamically discovers the live `PermissionedResolver` for `ENS_PARENT_DOMAIN`.
 * 2. Confirms via `hasRoles` that the Agent wallet IS allowed to write `agent.status`
 *    and IS DENIED `ROLE_SET_TEXT` on `risk.max_notional`.
 * 3. Runs `simulateContract` to capture the decoded `EACUnauthorizedAccountRoles` custom error.
 * 4. Broadcasts a REAL Sepolia transaction from `SEPOLIA_AGENT_PRIVATE_KEY` attempting
 *    `setText(dnsName, "risk.max_notional", attemptedValue)` with explicit gas limit so the
 *    Sepolia EVM executes and REVERTS it on-chain, returning a clickable Etherscan revert link!
 */
export async function executeRogueCapOverrideProof(options?: {
  parentDomain?: string;
  attemptedMaxNotionalUsd?: string;
}): Promise<EacRevertProof> {
  const parentDomain = (options?.parentDomain?.trim() || getEnsParentDomain()).toLowerCase();
  const attemptedValue = (options?.attemptedMaxNotionalUsd?.trim() || '50000').slice(0, 32);

  const publicClient = getSepoliaPublicClient();
  const agentAccount = getSepoliaAgentAccount();
  const agentWallet = getSepoliaAgentWalletClient();

  const resolverAddr = await getResolver(publicClient, { name: parentDomain });
  if (!resolverAddr || resolverAddr.toLowerCase() === zeroAddress) {
    throw new Error(
      `No active ENSv2 PermissionedResolver found for "${parentDomain}" on Sepolia. Run scripts/setup-ensv2.ts first.`
    );
  }
  const resolverAddress = resolverAddr as Address;

  const [currentMaxNotionalBefore, agentCanUpdateStatus, agentCanMutateRiskCap] =
    await Promise.all([
      readCurrentMaxNotional(parentDomain),
      hasRoles(publicClient, {
        resolverAddress,
        resource: computeResolverResource({ kind: 'text', key: 'agent.status' }),
        roles: ['ROLE_SET_TEXT'],
        account: agentAccount.address,
      }),
      hasRoles(publicClient, {
        resolverAddress,
        resource: computeResolverResource({ kind: 'text', key: 'risk.max_notional' }),
        roles: ['ROLE_SET_TEXT'],
        account: agentAccount.address,
      }),
    ]);

  if (agentCanMutateRiskCap) {
    throw new Error(
      `SECURITY MISCONFIGURATION: Agent wallet ${agentAccount.address} unexpectedly holds ROLE_SET_TEXT for risk.max_notional on ${resolverAddress}!`
    );
  }

  const dnsEncodedName = toHex(packetToBytes(parentDomain));

  // Step 1: Simulate to extract exact decoded ENSv2 EAC custom error
  let decodedErrorName = 'ExecutionReverted';
  let decodedErrorSummary = 'Transaction reverted by ENSv2 PermissionedResolver EAC.';

  try {
    await publicClient.simulateContract({
      address: resolverAddress,
      abi: PERMISSIONED_RESOLVER_SET_TEXT_ABI,
      functionName: 'setText',
      args: [dnsEncodedName, 'risk.max_notional', attemptedValue],
      account: agentAccount,
    });
    throw new Error(
      'Unexpected simulation success: Agent wallet was not blocked from modifying risk.max_notional!'
    );
  } catch (err) {
    if (err instanceof BaseError) {
      const revertErr = err.walk((e) => e instanceof ContractFunctionRevertedError);
      if (revertErr instanceof ContractFunctionRevertedError && revertErr.data?.errorName) {
        decodedErrorName = revertErr.data.errorName;
        const args = revertErr.data.args ?? [];
        decodedErrorSummary = `${decodedErrorName}(resource=${String(args[0] ?? '')}, roleBitmap=${String(args[1] ?? '')}, account=${String(args[2] ?? agentAccount.address)})`;
      } else {
        decodedErrorSummary = err.shortMessage || err.message;
      }
    } else if (err instanceof Error) {
      decodedErrorSummary = err.message;
    }
  }

  // Step 2: Broadcast real on-chain Sepolia transaction with explicit gas limit so
  // the Sepolia EVM executes and reverts it publicly on Sepolia Etherscan.
  const txHash = await agentWallet.writeContract({
    address: resolverAddress,
    abi: PERMISSIONED_RESOLVER_SET_TEXT_ABI,
    functionName: 'setText',
    args: [dnsEncodedName, 'risk.max_notional', attemptedValue],
    gas: 180_000n,
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  const revertedOnChain = receipt.status === 'reverted';

  clearEnsPolicyCache();
  const currentMaxNotionalAfter = await readCurrentMaxNotional(parentDomain);

  return EacRevertProofSchema.parse({
    parentDomain,
    resolverAddress,
    agentAddress: agentAccount.address,
    targetKey: 'risk.max_notional',
    attemptedValue,
    currentMaxNotionalBefore,
    currentMaxNotionalAfter,
    capUnchanged: currentMaxNotionalBefore === currentMaxNotionalAfter,
    agentCanUpdateStatus,
    agentCanMutateRiskCap,
    decodedErrorName,
    decodedErrorSummary,
    revertedOnChain,
    txHash,
    blockNumber: receipt.blockNumber.toString(),
    gasUsed: receipt.gasUsed.toString(),
    etherscanTxUrl: buildSepoliaEtherscanTxUrl(txHash),
    testedAt: Math.floor(Date.now() / 1000),
  });
}
