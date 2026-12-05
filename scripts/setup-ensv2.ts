import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import {
  getAvailable,
  getRegisterPrice,
  getResolver,
} from '@ensdomains/ensjs/public';
import {
  computeResolverResource,
  getNameRegistries,
  getOwner,
  hasRoles,
} from '@ensdomains/ensjs/public/v2';
import {
  encodeRoleBitmap,
  RESOLVER_ALL_ROLES,
} from '@ensdomains/ensjs/utils/v2';
import { commitName, registerName } from '@ensdomains/ensjs/wallet';
import {
  createSubname,
  deploySubregistry,
  deployVerifiableProxy,
  grantResolverRoles,
  setRecords,
  setResolver,
  setSubregistry,
} from '@ensdomains/ensjs/wallet/v2';
import {
  decodeEventLog,
  encodeFunctionData,
  erc20Abi,
  formatEther,
  formatUnits,
  parseAbi,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import { packetToBytes } from 'viem/ens';
import { assertPublicHttpsUrl, resolveAppBaseUrl } from '../src/core/app-url';
import { buildEnsip25RegistrationKey } from '../src/core/ens-policy';
import type { AgentRole } from '../src/core/schemas';
import {
  buildSepoliaEnsAppUrl,
  buildSepoliaEtherscanAddressUrl,
  buildSepoliaEtherscanTxUrl,
  getEnsParentDomain,
  getEnsSepoliaChain,
  getSepoliaAdminAccount,
  getSepoliaAdminWalletClient,
  getSepoliaAgentAccount,
  getSepoliaAgentWalletClient,
  getSepoliaPublicClient,
} from '../src/ens/client';
import { PERMISSIONED_RESOLVER_SET_TEXT_ABI } from '../src/ens/eac-proof';
import {
  deriveAgentHcs14Uaid,
  getConfiguredErc8004AgentIds,
  getConfiguredHcs14Uaids,
  getErc8004IdentityRegistryAddress,
  HEDERA_TESTNET_CHAIN_ID,
} from '../src/hedera/erc8004';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

const ALL_ROLES: readonly AgentRole[] = ['macro', 'event', 'orderbook', 'redteam'];
const REGISTRATION_DURATION_SEC = 31_536_000n; // 1 year

const PROXY_DEPLOYED_ABI = parseAbi([
  'event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)',
]);

const PERMISSIONED_RESOLVER_INIT_ABI = [
  {
    type: 'function',
    name: 'initialize',
    stateMutability: 'nonpayable',
    inputs: [
      {
        name: 'grants',
        type: 'tuple[]',
        components: [
          { name: 'account', type: 'address' },
          { name: 'roleBitmap', type: 'uint256' },
        ],
      },
      { name: 'calls', type: 'bytes[]' },
    ],
    outputs: [],
  },
] as const;

const SEPOLIA_TEST_USDC_MINT_ABI = parseAbi([
  'function mint(address to, uint256 amount) external',
]);

function upsertEnvValue(envFilePath: string, key: string, value: string): void {
  process.env[key] = value;
  if (!fs.existsSync(envFilePath)) {
    fs.writeFileSync(envFilePath, `${key}=${value}\n`, 'utf8');
    return;
  }
  const original = fs.readFileSync(envFilePath, 'utf8');
  const lineRegex = new RegExp(`^${key}=.*$`, 'm');
  const updated = lineRegex.test(original)
    ? original.replace(lineRegex, `${key}=${value}`)
    : `${original.trimEnd()}\n${key}=${value}\n`;
  fs.writeFileSync(envFilePath, updated, 'utf8');
}

function extractProxyAddressFromLogs(logs: readonly { data: Hex; topics: readonly Hex[] }[]): Address {
  for (const log of logs) {
    if (log.topics.length === 0) continue;
    try {
      const decoded = decodeEventLog({
        abi: PROXY_DEPLOYED_ABI,
        data: log.data,
        topics: log.topics as [Hex, ...Hex[]],
      });
      if (decoded.eventName === 'ProxyDeployed') {
        return decoded.args.proxyAddress;
      }
    } catch {
      // ignore non-matching logs
    }
  }
  throw new Error('ProxyDeployed event not found in verifiable factory receipt logs');
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  const ensChain = getEnsSepoliaChain();
  const publicClient = getSepoliaPublicClient();
  const adminAccount = getSepoliaAdminAccount();
  const agentAccount = getSepoliaAgentAccount();
  const adminWallet = getSepoliaAdminWalletClient();
  const agentWallet = getSepoliaAgentWalletClient();

  const parentDomain = getEnsParentDomain();
  if (!parentDomain.endsWith('.eth')) {
    throw new Error(`ENS_PARENT_DOMAIN must be a .eth name (got "${parentDomain}")`);
  }
  const parentLabel = parentDomain.slice(0, -4);
  const hcsTopicId = process.env.HEDERA_HCS_TOPIC_ID?.trim();
  if (!hcsTopicId || !/^0\.0\.\d+$/.test(hcsTopicId)) {
    throw new Error('Missing valid HEDERA_HCS_TOPIC_ID. Run scripts/setup-hedera.ts first.');
  }

  const configuredIds = getConfiguredErc8004AgentIds();
  const configuredUaids = getConfiguredHcs14Uaids();
  for (const role of ALL_ROLES) {
    if (!configuredIds[role]) {
      throw new Error(
        `Missing ERC8004_${role.toUpperCase()}_AGENT_ID in .env.local. Run scripts/setup-hedera.ts first.`
      );
    }
  }

  const endpointsOnly =
    process.argv.includes('--endpoints-only') || process.argv.includes('--production');
  const appBaseUrl = endpointsOnly
    ? assertPublicHttpsUrl(resolveAppBaseUrl({ requirePublicHttps: true }), 'ENSIP-26 agent-endpoint[https]')
    : resolveAppBaseUrl();
  const identityRegistry = getErc8004IdentityRegistryAddress();

  console.log(
    endpointsOnly
      ? '=== Verdict Swarm — Sepolia ENSv2 ENSIP-26 Live Endpoint Update ==='
      : '=== Verdict Swarm — Ethereum Sepolia ENSv2 Provisioning ==='
  );
  console.log(`Parent Domain: ${parentDomain}`);
  console.log(`App Base URL:  ${appBaseUrl}`);
  console.log(`Admin Wallet:  ${adminAccount.address}`);
  console.log(`Agent Wallet:  ${agentAccount.address}`);

  const [adminBal, agentBal] = await Promise.all([
    publicClient.getBalance({ address: adminAccount.address }),
    publicClient.getBalance({ address: agentAccount.address }),
  ]);
  console.log(`Admin Balance: ${formatEther(adminBal)} Sepolia ETH`);
  console.log(`Agent Balance: ${formatEther(agentBal)} Sepolia ETH`);

  if (adminBal < 10_000_000_000_000_000n) {
    throw new Error(
      `Admin wallet ${adminAccount.address} needs at least 0.01 Sepolia ETH (recommended 0.05 ETH) for ENSv2 deployment & registration.`
    );
  }
  if (agentBal < 2_000_000_000_000_000n) {
    throw new Error(
      `Agent wallet ${agentAccount.address} needs at least 0.002 Sepolia ETH (recommended 0.01 ETH) for EAC verification & revert proof.`
    );
  }

  // Step 1: Check ownership / availability of parent domain on ENSv2
  const [available, currentOwner, existingResolver, existingRegistries] = await Promise.all([
    getAvailable(publicClient, { name: parentDomain }),
    getOwner(publicClient, { name: parentDomain }).catch(() => zeroAddress),
    getResolver(publicClient, { name: parentDomain }).catch(() => null),
    getNameRegistries(publicClient, { name: parentDomain }).catch(() => []),
  ]);

  const ethRegistryAddress = existingRegistries[1] ?? ensChain.contracts.ensRegistry.address;
  let resolverAddress: Address | null =
    existingResolver && existingResolver.toLowerCase() !== zeroAddress
      ? (existingResolver as Address)
      : null;
  let subregistryAddress: Address | null =
    existingRegistries[0] && existingRegistries[0].toLowerCase() !== zeroAddress
      ? (existingRegistries[0] as Address)
      : null;

  if (!available && currentOwner.toLowerCase() !== adminAccount.address.toLowerCase()) {
    throw new Error(
      `Domain "${parentDomain}" is already owned by ${currentOwner} (not Admin ${adminAccount.address}). Choose a different ENS_PARENT_DOMAIN in .env.local.`
    );
  }

  if (endpointsOnly) {
    if (!resolverAddress) {
      throw new Error(
        `No PermissionedResolver found for "${parentDomain}" on Sepolia. Run full setup-ensv2.ts first.`
      );
    }

    console.log('\nUpdating parent ENSIP-26 records on Sepolia...');
    const parentHash = await setRecords(adminWallet, {
      name: parentDomain,
      resolverAddress,
      texts: [
        {
          key: 'agent-context',
          value: JSON.stringify({
            swarm: 'Verdict Swarm',
            network: 'hedera:testnet',
            hcsTopicId,
            governance: 'ENSv2 PermissionedResolver + EAC',
            x402UnderwriteEndpoint: `${appBaseUrl}/api/x402/underwrite`,
          }),
        },
        { key: 'agent-endpoint[https]', value: `${appBaseUrl}/api/cycle/run` },
      ],
    });
    await publicClient.waitForTransactionReceipt({ hash: parentHash });
    console.log(`✅ Updated "${parentDomain}" ENSIP-26: ${buildSepoliaEtherscanTxUrl(parentHash)}`);

    for (const role of ALL_ROLES) {
      const fqdn = `${role}.${parentDomain}`;
      const agentId = configuredIds[role]!;
      const uaid =
        configuredUaids[role] ?? (await deriveAgentHcs14Uaid(role, agentId, parentDomain));
      const endpoint =
        role === 'redteam' ? `${appBaseUrl}/api/audit` : `${appBaseUrl}/api/cycle/run`;

      const txHash = await setRecords(adminWallet, {
        name: fqdn,
        resolverAddress,
        texts: [
          {
            key: 'agent-context',
            value: JSON.stringify({
              role,
              network: 'hedera:testnet',
              erc8004AgentId: agentId,
              uaid,
              hcsTopicId,
              ...(role === 'redteam'
                ? { x402UnderwriteEndpoint: `${appBaseUrl}/api/x402/underwrite` }
                : {}),
            }),
          },
          { key: 'agent-endpoint[https]', value: endpoint },
        ],
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      console.log(`✅ Updated "${fqdn}" -> ${endpoint}: ${buildSepoliaEtherscanTxUrl(txHash)}`);
    }

    console.log('\n🎉 ENSIP-26 Live Production Endpoints Updated on Sepolia!');
    console.log(`   Verify: ${appBaseUrl}/api/ens/resolve?fresh=1`);
    return;
  }

  // Deploy PermissionedResolver if missing
  if (!resolverAddress) {
    console.log('\nDeploying ENSv2 PermissionedResolver verifiable proxy...');
    const initCallData = encodeFunctionData({
      abi: PERMISSIONED_RESOLVER_INIT_ABI,
      functionName: 'initialize',
      args: [[{ account: adminAccount.address, roleBitmap: RESOLVER_ALL_ROLES }], []],
    });
    const deployResHash = await deployVerifiableProxy(adminWallet, {
      factoryAddress: ensChain.contracts.ensVerifiableFactory.address,
      implAddress: ensChain.contracts.ensPermissionedResolverImpl.address,
      callData: initCallData,
    });
    const resReceipt = await publicClient.waitForTransactionReceipt({ hash: deployResHash });
    if (resReceipt.status !== 'success') {
      throw new Error(`PermissionedResolver deployment failed: ${deployResHash}`);
    }
    resolverAddress = extractProxyAddressFromLogs(resReceipt.logs);
    console.log(`✅ Deployed PermissionedResolver: ${resolverAddress}`);
    console.log(`   Tx: ${buildSepoliaEtherscanTxUrl(deployResHash)}`);
  } else {
    console.log(`✅ Reusing existing PermissionedResolver: ${resolverAddress}`);
  }

  // Deploy UserRegistry subregistry if missing
  if (!subregistryAddress) {
    console.log('\nDeploying ENSv2 UserRegistry subregistry proxy...');
    const deploySubHash = await deploySubregistry(adminWallet, {
      factoryAddress: ensChain.contracts.ensUserRegistryFactory.address,
      implAddress: ensChain.contracts.ensUserRegistryImpl.address,
      adminAddress: adminAccount.address,
    });
    const subReceipt = await publicClient.waitForTransactionReceipt({ hash: deploySubHash });
    if (subReceipt.status !== 'success') {
      throw new Error(`UserRegistry deployment failed: ${deploySubHash}`);
    }
    subregistryAddress = extractProxyAddressFromLogs(subReceipt.logs);
    console.log(`✅ Deployed UserRegistry subregistry: ${subregistryAddress}`);
    console.log(`   Tx: ${buildSepoliaEtherscanTxUrl(deploySubHash)}`);
  } else {
    console.log(`✅ Reusing existing UserRegistry subregistry: ${subregistryAddress}`);
  }

  // Register parent domain via ENSv2 commit -> wait -> USDC approve -> register if still available
  if (available) {
    console.log(`\nRegistering "${parentDomain}" on Sepolia ENSv2 ETHRegistrar...`);
    const usdcAddress = ensChain.contracts.usdc.address;
    const registrarAddress = ensChain.contracts.ensEthRegistrar.address;

    const { base, premium } = await getRegisterPrice(publicClient, {
      label: parentLabel,
      duration: REGISTRATION_DURATION_SEC,
      paymentToken: usdcAddress,
    });
    const totalUsdc = base + premium;
    const neededUsdc = totalUsdc + 1_000_000n; // +1 USDC buffer
    console.log(`   Rent price: ${formatUnits(totalUsdc, 6)} Sepolia Test USDC`);

    const usdcBal = await publicClient.readContract({
      address: usdcAddress,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [adminAccount.address],
    });
    if (usdcBal < neededUsdc) {
      const mintAmount = neededUsdc - usdcBal + 10_000_000n;
      console.log(`   Minting ${formatUnits(mintAmount, 6)} Sepolia Test USDC to Admin...`);
      const mintHash = await adminWallet.writeContract({
        address: usdcAddress,
        abi: SEPOLIA_TEST_USDC_MINT_ABI,
        functionName: 'mint',
        args: [adminAccount.address, mintAmount],
      });
      await publicClient.waitForTransactionReceipt({ hash: mintHash });
      console.log(`   ✅ Minted Test USDC: ${buildSepoliaEtherscanTxUrl(mintHash)}`);
    }

    const secret = `0x${crypto.randomBytes(32).toString('hex')}` as Hex;
    const registrationParams = {
      label: parentLabel,
      owner: adminAccount.address,
      duration: Number(REGISTRATION_DURATION_SEC),
      secret,
      resolverAddress,
      subregistryAddress,
      paymentToken: usdcAddress,
    };

    console.log('   Step 1/3: Submitting ENSv2 commitment...');
    const commitHash = await commitName(adminWallet, registrationParams);
    await publicClient.waitForTransactionReceipt({ hash: commitHash });
    console.log(`   ✅ Commitment confirmed: ${buildSepoliaEtherscanTxUrl(commitHash)}`);

    console.log('   Step 2/3: Approving Test USDC for ETHRegistrar while waiting 65s commitment window...');
    const commitConfirmedAt = Date.now();
    const approveHash = await adminWallet.writeContract({
      address: usdcAddress,
      abi: erc20Abi,
      functionName: 'approve',
      args: [registrarAddress, neededUsdc],
    });
    await publicClient.waitForTransactionReceipt({ hash: approveHash });
    console.log(`   ✅ USDC approved: ${buildSepoliaEtherscanTxUrl(approveHash)}`);

    const elapsedMs = Date.now() - commitConfirmedAt;
    const remainingMs = Math.max(0, 65_000 - elapsedMs);
    if (remainingMs > 0) {
      console.log(`   Waiting ${Math.ceil(remainingMs / 1000)}s for ENSv2 minCommitmentAge...`);
      await sleep(remainingMs);
    }

    console.log('   Step 3/3: Completing ENSv2 registerName()...');
    const regHash = await registerName(adminWallet, registrationParams);
    const regReceipt = await publicClient.waitForTransactionReceipt({ hash: regHash });
    if (regReceipt.status !== 'success') {
      throw new Error(`ENSv2 registerName failed: ${regHash}`);
    }
    console.log(`✅ Registered "${parentDomain}" on Sepolia ENSv2!`);
    console.log(`   Tx: ${buildSepoliaEtherscanTxUrl(regHash)}`);
  } else {
    console.log(`\n✅ "${parentDomain}" already owned by Admin (${adminAccount.address})`);
    // Ensure resolver & subregistry are linked on the parent .eth registry
    if (!existingResolver || existingResolver.toLowerCase() !== resolverAddress.toLowerCase()) {
      const h = await setResolver(adminWallet, {
        registryAddress: ethRegistryAddress,
        label: parentLabel,
        resolverAddress,
      });
      await publicClient.waitForTransactionReceipt({ hash: h });
      console.log(`   Linked PermissionedResolver on parent registry: ${buildSepoliaEtherscanTxUrl(h)}`);
    }
    if (!existingRegistries[0] || existingRegistries[0].toLowerCase() !== subregistryAddress.toLowerCase()) {
      const h = await setSubregistry(adminWallet, {
        registryAddress: ethRegistryAddress,
        label: parentLabel,
        subregistryAddress,
      });
      await publicClient.waitForTransactionReceipt({ hash: h });
      console.log(`   Linked UserRegistry on parent registry: ${buildSepoliaEtherscanTxUrl(h)}`);
    }
  }

  upsertEnvValue(envPath, 'ENS_PERMISSIONED_RESOLVER', resolverAddress);
  upsertEnvValue(envPath, 'ENS_SUBREGISTRY_ADDRESS', subregistryAddress);

  // Step 2: Create 4 agent subnames inside UserRegistry
  console.log('\nProvisioning 4 ENSv2 agent subnames in UserRegistry...');
  const subnameRoleBitmap = encodeRoleBitmap([
    'ROLE_RENEW',
    'ROLE_SET_RESOLVER',
    'ROLE_SET_SUBREGISTRY',
    'ROLE_UNREGISTER',
  ]);

  for (const role of ALL_ROLES) {
    const fqdn = `${role}.${parentDomain}`;
    const subOwner = await getOwner(publicClient, { name: fqdn }).catch(() => zeroAddress);
    if (subOwner && subOwner.toLowerCase() !== zeroAddress) {
      console.log(`✅ Subname "${fqdn}" already exists (owner=${subOwner})`);
      continue;
    }
    const subHash = await createSubname(adminWallet, {
      registryAddress: subregistryAddress,
      label: role,
      owner: adminAccount.address,
      subregistryAddress: zeroAddress,
      resolverAddress,
      roleBitmap: subnameRoleBitmap,
    });
    const subRcpt = await publicClient.waitForTransactionReceipt({ hash: subHash });
    if (subRcpt.status !== 'success') {
      throw new Error(`createSubname failed for "${fqdn}": ${subHash}`);
    }
    console.log(`✅ Created subname "${fqdn}": ${buildSepoliaEtherscanTxUrl(subHash)}`);
  }

  // Step 3: Write governance policy records on parent domain
  console.log('\nWriting ENSv2 governance records on parent domain...');
  const parentTextsHash = await setRecords(adminWallet, {
    name: parentDomain,
    resolverAddress,
    texts: [
      { key: 'risk.max_notional', value: '250' },
      { key: 'risk.min_rr', value: '2.0' },
      { key: 'hedera.hcs_topic', value: hcsTopicId },
      { key: 'agent.status', value: 'ACTIVE' },
      {
        key: 'agent-context',
        value: JSON.stringify({
          swarm: 'Verdict Swarm',
          network: 'hedera:testnet',
          hcsTopicId,
          governance: 'ENSv2 PermissionedResolver + EAC',
        }),
      },
      { key: 'agent-endpoint[https]', value: `${appBaseUrl}/api/cycle/run` },
    ],
  });
  await publicClient.waitForTransactionReceipt({ hash: parentTextsHash });
  console.log(`✅ Set governance records on "${parentDomain}": ${buildSepoliaEtherscanTxUrl(parentTextsHash)}`);

  // Step 4: Write ENSIP-25 + ENSIP-26 records on all 4 subnames
  console.log('\nWriting ENSIP-25 & ENSIP-26 records on all 4 subnames...');
  for (const role of ALL_ROLES) {
    const fqdn = `${role}.${parentDomain}`;
    const agentId = configuredIds[role]!;
    const uaid =
      configuredUaids[role] ?? (await deriveAgentHcs14Uaid(role, agentId, parentDomain));
    const ensip25Key = buildEnsip25RegistrationKey(
      HEDERA_TESTNET_CHAIN_ID,
      identityRegistry,
      agentId
    );
    const endpoint =
      role === 'redteam' ? `${appBaseUrl}/api/audit` : `${appBaseUrl}/api/cycle/run`;

    const subTexts: { key: string; value: string }[] = [
      { key: ensip25Key, value: '1' },
      {
        key: 'agent-context',
        value: JSON.stringify({
          role,
          network: 'hedera:testnet',
          erc8004AgentId: agentId,
          uaid,
          hcsTopicId,
        }),
      },
      { key: 'agent-endpoint[https]', value: endpoint },
      { key: 'agent.status', value: 'ACTIVE' },
    ];

    if (role === 'redteam') {
      subTexts.push(
        { key: 'risk.max_notional', value: '250' },
        { key: 'risk.min_rr', value: '2.0' },
        { key: 'hedera.hcs_topic', value: hcsTopicId }
      );
    }

    const txHash = await setRecords(adminWallet, {
      name: fqdn,
      resolverAddress,
      texts: subTexts,
    });
    await publicClient.waitForTransactionReceipt({ hash: txHash });
    console.log(`✅ Configured "${fqdn}" (${ensip25Key}=1): ${buildSepoliaEtherscanTxUrl(txHash)}`);
  }

  // Step 5: Delegate per-text-key EAC role (`agent.status` ONLY) to Agent wallet
  console.log('\nConfiguring ENSv2 Enhanced Access Control (EAC) on PermissionedResolver...');
  const agentHasStatusRole = await hasRoles(publicClient, {
    resolverAddress,
    resource: computeResolverResource({ kind: 'text', key: 'agent.status' }),
    roles: ['ROLE_SET_TEXT'],
    account: agentAccount.address,
  });

  if (!agentHasStatusRole) {
    const grantHash = await grantResolverRoles(adminWallet, {
      resolverAddress,
      targetAccount: agentAccount.address,
      scope: 'setter',
      setter: { kind: 'text', key: 'agent.status' },
    });
    const grantRcpt = await publicClient.waitForTransactionReceipt({ hash: grantHash });
    if (grantRcpt.status !== 'success') {
      throw new Error(`grantResolverRoles(agent.status) failed: ${grantHash}`);
    }
    console.log(
      `✅ Delegated ROLE_SET_TEXT scoped strictly to "agent.status" -> Agent (${agentAccount.address})`
    );
    console.log(`   Tx: ${buildSepoliaEtherscanTxUrl(grantHash)}`);
  } else {
    console.log(`✅ Agent (${agentAccount.address}) already holds ROLE_SET_TEXT for "agent.status"`);
  }

  const [canStatus, canRiskCap] = await Promise.all([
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

  console.log(`   hasRoles(agent, "agent.status"):      ${canStatus} (expected: true)`);
  console.log(`   hasRoles(agent, "risk.max_notional"): ${canRiskCap} (expected: false)`);

  if (!canStatus || canRiskCap) {
    throw new Error(
      `Unexpected EAC role matrix: canStatus=${canStatus}, canRiskCap=${canRiskCap}`
    );
  }

  // Step 6: Live control check — Agent wallet writes authorized `agent.status` update
  console.log('\nRunning authorized control check: Agent updates "agent.status" on PermissionedResolver...');
  const statusValue = `ACTIVE:${Math.floor(Date.now() / 1000)}`;
  const statusTxHash = await agentWallet.writeContract({
    address: resolverAddress,
    abi: PERMISSIONED_RESOLVER_SET_TEXT_ABI,
    functionName: 'setText',
    args: [toHex(packetToBytes(parentDomain)), 'agent.status', statusValue],
  });
  const statusReceipt = await publicClient.waitForTransactionReceipt({ hash: statusTxHash });
  if (statusReceipt.status !== 'success') {
    throw new Error(`Authorized Agent setText("agent.status") failed: ${statusTxHash}`);
  }
  console.log(`✅ Authorized Agent status write SUCCEEDED ("${statusValue}"): ${buildSepoliaEtherscanTxUrl(statusTxHash)}`);

  console.log('\n🎉 ENSv2 Sepolia Provisioning Complete!');
  console.log(`   ENS App:              ${buildSepoliaEnsAppUrl(parentDomain)}`);
  console.log(`   PermissionedResolver: ${buildSepoliaEtherscanAddressUrl(resolverAddress)}`);
  console.log(`   UserRegistry:         ${buildSepoliaEtherscanAddressUrl(subregistryAddress)}`);
}

main().catch((err) => {
  console.error('❌ setup-ensv2.ts failed:', err);
  process.exit(1);
});
