import { AccountId, Client, LedgerId, PrivateKey } from '@hiero-ledger/sdk';

export interface HederaAccountConfig {
  accountId: string;
  privateKey: PrivateKey;
  publicKey: ReturnType<PrivateKey['publicKey']['toString']>;
  publicKeyObj: PrivateKey['publicKey'];
}

export const TINYBARS_PER_HBAR = 100_000_000n;
export const DEFAULT_HEDERA_MIRROR_URL = 'https://testnet.mirrornode.hedera.com';
export const DEFAULT_HEDERA_RPC_URL = 'https://testnet.hashio.io/api';

/**
 * Official Hedera Testnet gRPC-Web HTTPS (port 443) consensus node endpoints
 * from `@hiero-ledger/sdk` `WEB_TESTNET`. Works reliably behind HTTPS proxies
 * and inside Vercel serverless functions where raw TCP port 50211 is blocked.
 */
const HEDERA_TESTNET_GRPC_WEB_NODES: Record<string, AccountId> = {
  'testnet-node00-00-grpc.hedera.com:443': new AccountId(3),
  'testnet-node01-00-grpc.hedera.com:443': new AccountId(4),
  'testnet-node02-00-grpc.hedera.com:443': new AccountId(5),
  'testnet-node03-00-grpc.hedera.com:443': new AccountId(6),
  'testnet-node04-00-grpc.hedera.com:443': new AccountId(7),
  'testnet-node05-00-grpc.hedera.com:443': new AccountId(8),
  'testnet-node06-00-grpc.hedera.com:443': new AccountId(9),
};

interface RpcMethodDescriptor {
  name: string;
}

type UnaryCallback = (err: Error | null, response?: Uint8Array | null) => void;

interface PatchableChannel {
  _createUnaryClient: (
    serviceName: string
  ) => (method: RpcMethodDescriptor, requestData: Uint8Array, callback: UnaryCallback) => void;
  close: () => void;
}

function encodeGrpcWebFrame(payload: Uint8Array): Uint8Array {
  const buffer = new ArrayBuffer(payload.byteLength + 5);
  new DataView(buffer, 1, 4).setUint32(0, payload.byteLength, false);
  new Uint8Array(buffer, 5).set(payload);
  return new Uint8Array(buffer);
}

function decodeGrpcWebResponse(raw: ArrayBuffer): Uint8Array {
  const view = new DataView(raw);
  const decoder = new TextDecoder();
  let offset = 0;
  let dataFrame: Uint8Array | null = null;
  let grpcStatus = 0;
  let grpcMessage = '';

  while (offset + 5 <= view.byteLength) {
    const flag = view.getUint8(offset);
    const length = view.getUint32(offset + 1, false);
    const bodyStart = offset + 5;
    if (bodyStart + length > view.byteLength) {
      throw new Error(`Invalid gRPC-Web frame length (${length})`);
    }
    const frame = new Uint8Array(raw, bodyStart, length);
    if ((flag & 0x80) === 0) {
      dataFrame = frame;
    } else {
      const trailers = decoder.decode(frame);
      for (const line of trailers.split(/\r?\n/)) {
        const idx = line.indexOf(':');
        if (idx === -1) continue;
        const k = line.slice(0, idx).trim().toLowerCase();
        const v = line.slice(idx + 1).trim();
        if (k === 'grpc-status') grpcStatus = Number.parseInt(v, 10) || 0;
        if (k === 'grpc-message') grpcMessage = v;
      }
    }
    offset = bodyStart + length;
  }

  if (grpcStatus !== 0) {
    throw new Error(`Hedera gRPC-Web status ${grpcStatus}${grpcMessage ? `: ${grpcMessage}` : ''}`);
  }
  if (!dataFrame) {
    throw new Error('Hedera gRPC-Web returned no response frame');
  }
  return dataFrame;
}

/**
 * Drop-in `@hiero-ledger/sdk` `Client` subclass that speaks Hedera's official
 * gRPC-Web over HTTPS port 443 (`application/grpc-web+proto`) using native `fetch()`.
 * Preserves full `instanceof Client` compatibility with `@hashgraph/hedera-agent-kit` v4.
 */
class GrpcWebTestnetClient extends Client {
  constructor() {
    super({ scheduleNetworkUpdate: false });
    this.setNetwork(HEDERA_TESTNET_GRPC_WEB_NODES);
    this.setLedgerId(LedgerId.TESTNET);
    this.setMirrorNetwork(['testnet.mirrornode.hedera.com:443']);
  }

  override _createNetworkChannel(): ReturnType<Client['_createNetworkChannel']> {
    const baseFactory = super._createNetworkChannel();
    const deadlineMs = () => this.grpcDeadline || 15_000;

    return (address: string, cert?: string) => {
      const channel = baseFactory(address, cert);
      const patchable = channel as unknown as PatchableChannel;
      const baseUrl = address.startsWith('http://') || address.startsWith('https://')
        ? address
        : `https://${address}`;

      patchable.close = () => {
        // Stateless fetch channel has no persistent TCP socket to close
      };

      patchable._createUnaryClient = (serviceName: string) => {
        return (
          method: RpcMethodDescriptor,
          requestData: Uint8Array,
          callback: UnaryCallback
        ) => {
          const url = `${baseUrl}/proto.${serviceName}/${method.name}`;
          const framed = encodeGrpcWebFrame(requestData);
          const bodyBytes = Uint8Array.from(framed);

          fetch(url, {
            method: 'POST',
            headers: {
              'content-type': 'application/grpc-web+proto',
              'x-grpc-web': '1',
            },
            body: bodyBytes,
            signal: AbortSignal.timeout(deadlineMs()),
          })
            .then(async (res) => {
              if (!res.ok) {
                throw new Error(`HTTP ${res.status} from ${url}`);
              }
              const headerStatus = res.headers.get('grpc-status');
              if (headerStatus && headerStatus !== '0') {
                const msg = res.headers.get('grpc-message') || '';
                throw new Error(`Hedera gRPC-Web error ${headerStatus}: ${msg}`);
              }
              const buf = await res.arrayBuffer();
              return decodeGrpcWebResponse(buf);
            })
            .then((decoded) => callback(null, decoded))
            .catch((err) =>
              callback(err instanceof Error ? err : new Error(String(err)), null)
            );
        };
      };

      return channel;
    };
  }
}

let operatorClientSingleton: Client | null = null;
let humanClientSingleton: Client | null = null;
const evmAddressCache = new Map<string, string>();

function createTestnetClientInstance(): Client {
  if (process.env.HEDERA_TRANSPORT?.trim().toLowerCase() === 'grpc') {
    return Client.forTestnet();
  }
  return new GrpcWebTestnetClient();
}

/**
 * Converts a positive HBAR amount into 8-decimal tinybars (`1 HBAR = 10^8 tinybars`).
 * Enforces AGENTS.md Guardrail #4 (never 18-decimal wei).
 */
export function hbarToTinybars(hbar: number): bigint {
  if (!Number.isFinite(hbar) || hbar <= 0) {
    throw new Error(`Invalid HBAR amount for tinybar conversion: ${hbar}`);
  }
  const tinybars = BigInt(Math.round(hbar * 1e8));
  if (tinybars <= 0n) {
    throw new Error(`HBAR amount ${hbar} rounds to zero tinybars`);
  }
  return tinybars;
}

/**
 * Formats a Hedera transaction ID (`0.0.1234@1765000000.123456789`) into a clickable HashScan URL.
 */
export function buildHashScanTxUrl(txId: string): string {
  const trimmed = txId.trim();
  if (trimmed.includes('@')) {
    const [account, rest] = trimmed.split('@');
    const normalized = `${account}-${rest.replace('.', '-')}`;
    return `https://hashscan.io/testnet/transaction/${encodeURIComponent(normalized)}`;
  }
  return `https://hashscan.io/testnet/transaction/${encodeURIComponent(trimmed)}`;
}

export function buildHashScanTopicUrl(topicId: string): string {
  return `https://hashscan.io/testnet/topic/${encodeURIComponent(topicId.trim())}`;
}

export function buildHashScanScheduleUrl(scheduleId: string): string {
  return `https://hashscan.io/testnet/schedule/${encodeURIComponent(scheduleId.trim())}`;
}

export function getMirrorNodeBaseUrl(): string {
  return (process.env.HEDERA_MIRROR_NODE_URL || DEFAULT_HEDERA_MIRROR_URL).replace(/\/$/, '');
}

export function getHederaRpcUrl(): string {
  return (process.env.HEDERA_RPC_URL || DEFAULT_HEDERA_RPC_URL).replace(/\/$/, '');
}

export function getConfiguredHcsTopicId(): string {
  return process.env.HEDERA_HCS_TOPIC_ID?.trim() || '';
}

function parseHederaEcdsaKey(rawKey: string, envLabel: string): PrivateKey {
  const trimmed = rawKey.trim();
  if (!trimmed || trimmed === '0x') {
    throw new Error(`Missing or empty ${envLabel}`);
  }
  return PrivateKey.fromStringECDSA(trimmed);
}

export function getOperatorConfig(): HederaAccountConfig {
  const accountId = process.env.HEDERA_ACCOUNT_ID?.trim();
  const rawKey = process.env.HEDERA_PRIVATE_KEY?.trim();
  if (!accountId || !rawKey || rawKey === '0x') {
    throw new Error('Missing HEDERA_ACCOUNT_ID or HEDERA_PRIVATE_KEY in environment');
  }
  const privateKey = parseHederaEcdsaKey(rawKey, 'HEDERA_PRIVATE_KEY');
  return {
    accountId,
    privateKey,
    publicKey: privateKey.publicKey.toString(),
    publicKeyObj: privateKey.publicKey,
  };
}

export function getHumanCosignerConfig(): HederaAccountConfig {
  const accountId = process.env.HEDERA_HUMAN_ACCOUNT_ID?.trim();
  const rawKey = process.env.HEDERA_HUMAN_PRIVATE_KEY?.trim();
  if (!accountId || !rawKey || rawKey === '0x') {
    throw new Error('Missing HEDERA_HUMAN_ACCOUNT_ID or HEDERA_HUMAN_PRIVATE_KEY in environment');
  }
  const privateKey = parseHederaEcdsaKey(rawKey, 'HEDERA_HUMAN_PRIVATE_KEY');
  return {
    accountId,
    privateKey,
    publicKey: privateKey.publicKey.toString(),
    publicKeyObj: privateKey.publicKey,
  };
}

/**
 * Returns a singleton Hedera Testnet Client configured with the Agent Operator ECDSA key.
 */
export function getOperatorClient(): Client {
  if (operatorClientSingleton) {
    return operatorClientSingleton;
  }
  const cfg = getOperatorConfig();
  const client = createTestnetClientInstance();
  client.setOperator(AccountId.fromString(cfg.accountId), cfg.privateKey);
  operatorClientSingleton = client;
  return client;
}

/**
 * Returns a singleton Hedera Testnet Client configured with the Human Co-Signer ECDSA key.
 */
export function getHumanCosignerClient(): Client {
  if (humanClientSingleton) {
    return humanClientSingleton;
  }
  const cfg = getHumanCosignerConfig();
  const client = createTestnetClientInstance();
  client.setOperator(AccountId.fromString(cfg.accountId), cfg.privateKey);
  humanClientSingleton = client;
  return client;
}

/**
 * Resolves the canonical 20-byte EVM address for a Hedera Testnet account via Mirror Node,
 * falling back to its long-zero Solidity address if Mirror Node omits `evm_address`.
 */
export async function resolveAccountEvmAddress(accountId: string): Promise<`0x${string}`> {
  const cached = evmAddressCache.get(accountId);
  if (cached) {
    return cached as `0x${string}`;
  }

  try {
    const res = await fetch(`${getMirrorNodeBaseUrl()}/api/v1/accounts/${encodeURIComponent(accountId)}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const data = (await res.json()) as { evm_address?: string };
      if (data.evm_address && /^0x[0-9a-fA-F]{40}$/.test(data.evm_address)) {
        evmAddressCache.set(accountId, data.evm_address);
        return data.evm_address as `0x${string}`;
      }
    }
  } catch {
    // Fall through to deterministic long-zero address
  }

  const rawEvm = AccountId.fromString(accountId).toEvmAddress();
  const fallback = (rawEvm.startsWith('0x') ? rawEvm : `0x${rawEvm}`) as `0x${string}`;
  evmAddressCache.set(accountId, fallback);
  return fallback;
}

/**
 * Closes open singleton Hedera clients (useful at the end of CLI scripts).
 */
export function closeHederaClients(): void {
  if (operatorClientSingleton) {
    operatorClientSingleton.close();
    operatorClientSingleton = null;
  }
  if (humanClientSingleton) {
    humanClientSingleton.close();
    humanClientSingleton = null;
  }
}
