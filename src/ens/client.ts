import { extendChainWithEns } from '@ensdomains/ensjs/chain';
import {
  createPublicClient,
  createWalletClient,
  http,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

const DEFAULT_SEPOLIA_RPC_URL = 'https://ethereum-sepolia-rpc.publicnode.com';

const ensSepoliaChain = extendChainWithEns(sepolia);

export function getEnsSepoliaChain() {
  return ensSepoliaChain;
}

export function getSepoliaRpcUrl(): string {
  return (process.env.SEPOLIA_RPC_URL?.trim() || DEFAULT_SEPOLIA_RPC_URL).replace(/\/$/, '');
}

export function getEnsParentDomain(): string {
  return (process.env.ENS_PARENT_DOMAIN?.trim() || 'verdictswarm.eth').toLowerCase();
}

function parseSepoliaPrivateKey(raw: string | undefined, envLabel: string): Hex {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed || trimmed === '0x' || !/^(0x)?[0-9a-fA-F]{64}$/.test(trimmed)) {
    throw new Error(
      `Missing or invalid ${envLabel} in environment (expected 32-byte hex private key).`
    );
  }
  return (trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`) as Hex;
}

export function tryGetSepoliaAccount(envLabel: 'SEPOLIA_ADMIN_PRIVATE_KEY' | 'SEPOLIA_AGENT_PRIVATE_KEY'): PrivateKeyAccount | null {
  try {
    return privateKeyToAccount(parseSepoliaPrivateKey(process.env[envLabel], envLabel));
  } catch {
    return null;
  }
}

export function getSepoliaAdminAccount(): PrivateKeyAccount {
  return privateKeyToAccount(
    parseSepoliaPrivateKey(process.env.SEPOLIA_ADMIN_PRIVATE_KEY, 'SEPOLIA_ADMIN_PRIVATE_KEY')
  );
}

export function getSepoliaAgentAccount(): PrivateKeyAccount {
  return privateKeyToAccount(
    parseSepoliaPrivateKey(process.env.SEPOLIA_AGENT_PRIVATE_KEY, 'SEPOLIA_AGENT_PRIVATE_KEY')
  );
}

export function getSepoliaPublicClient() {
  return createPublicClient({
    chain: ensSepoliaChain,
    transport: http(getSepoliaRpcUrl()),
  });
}

export function getSepoliaAdminWalletClient() {
  return createWalletClient({
    account: getSepoliaAdminAccount(),
    chain: ensSepoliaChain,
    transport: http(getSepoliaRpcUrl()),
  });
}

export function getSepoliaAgentWalletClient() {
  return createWalletClient({
    account: getSepoliaAgentAccount(),
    chain: ensSepoliaChain,
    transport: http(getSepoliaRpcUrl()),
  });
}

export function buildSepoliaEtherscanTxUrl(txHash: string): string {
  return `https://sepolia.etherscan.io/tx/${encodeURIComponent(txHash.trim())}`;
}

export function buildSepoliaEtherscanAddressUrl(address: Address | string): string {
  return `https://sepolia.etherscan.io/address/${encodeURIComponent(address.trim())}`;
}

export function buildSepoliaEnsAppUrl(name: string): string {
  return `https://sepolia.app.ens.domains/${encodeURIComponent(name.trim().toLowerCase())}`;
}
