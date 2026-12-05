import dotenv from 'dotenv';
import path from 'node:path';
import { createPublicClient, formatEther, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

type CheckStatus = 'PASS' | 'FAIL' | 'NEEDS_ENV';

interface CheckResult {
  name: string;
  group: 'PUBLIC' | 'KEYED';
  status: CheckStatus;
  detail: string;
}

const results: CheckResult[] = [];

function record(group: 'PUBLIC' | 'KEYED', name: string, status: CheckStatus, detail: string) {
  results.push({ group, name, status, detail });
  const icon = status === 'PASS' ? '✅' : status === 'NEEDS_ENV' ? '🟡' : '❌';
  console.log(`${icon} [${group}] ${name}: ${detail}`);
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

const AGGREGATOR_V3_ABI = parseAbi([
  'function decimals() view returns (uint8)',
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
]);

const HEDERA_TESTNET_CHAINLINK_FEEDS = {
  'HBAR/USD': '0x59bc155eb6c6c415fe43255af66ecf0523c92b4a',
  'BTC/USD': '0x058fe79cb5775d4b167920ca6036b824805a9abd',
} as const;

async function checkChainlinkHederaTestnet() {
  const rpcUrl = process.env.HEDERA_RPC_URL || 'https://testnet.hashio.io/api';
  try {
    const client = createPublicClient({ transport: http(rpcUrl) });
    const prices: string[] = [];
    for (const [symbol, address] of Object.entries(HEDERA_TESTNET_CHAINLINK_FEEDS)) {
      const [decimals, round] = await Promise.all([
        client.readContract({ address, abi: AGGREGATOR_V3_ABI, functionName: 'decimals' }),
        client.readContract({ address, abi: AGGREGATOR_V3_ABI, functionName: 'latestRoundData' }),
      ]);
      const val = Number(round[1]) / Math.pow(10, Number(decimals));
      prices.push(`${symbol}=$${val.toFixed(val < 1 ? 4 : 2)}`);
    }
    record('PUBLIC', 'Chainlink Hedera Testnet Oracles', 'PASS', prices.join(', '));
  } catch (err) {
    record('PUBLIC', 'Chainlink Hedera Testnet Oracles', 'FAIL', (err as Error).message);
  }
}

async function checkPythCatalogPublic() {
  try {
    const feeds = await fetchJson<Array<{ id: string; attributes?: { symbol?: string } }>>(
      'https://hermes.pyth.network/v2/price_feeds?query=HBAR&asset_type=crypto'
    );
    const hbar = feeds.find((f) => f.attributes?.symbol === 'Crypto.HBAR/USD');
    if (!hbar) {
      throw new Error('HBAR/USD feed not found in Pyth catalog');
    }
    record('PUBLIC', 'Pyth Hermes Feed Catalog', 'PASS', `Crypto.HBAR/USD id=0x${hbar.id.slice(0, 12)}...`);
  } catch (err) {
    record('PUBLIC', 'Pyth Hermes Feed Catalog', 'FAIL', (err as Error).message);
  }
}

async function checkPythAuthenticatedPrices() {
  const apiKey = process.env.PYTH_API_KEY?.trim();
  if (!apiKey) {
    record(
      'KEYED',
      'Pyth Hermes Live Prices (SPY/Gold/FX/HBAR)',
      'NEEDS_ENV',
      'Set PYTH_API_KEY in .env.local (https://docs.pyth.network/price-feeds/pro/acquire-api-key)'
    );
    return;
  }

  const lazerUrl =
    process.env.PYTH_LAZER_URL?.trim() || 'https://pyth-lazer.dourolabs.app/v1/latest_price';
  try {
    const grantedFeeds: Array<{ label: string; lazerId: number }> = [
      { label: 'VOO/USD', lazerId: 1472 },
      { label: 'QQQ/USD', lazerId: 1363 },
      { label: 'XAU/USD', lazerId: 346 },
      { label: 'EUR/USD', lazerId: 327 },
      { label: 'BTC/USD', lazerId: 1 },
      { label: 'ETH/USD', lazerId: 2 },
    ];

    const latest = await fetchJson<{
      parsed?: {
        priceFeeds?: Array<{ priceFeedId: number; price?: string; exponent?: number }>;
      };
    }>(lazerUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        channel: 'fixed_rate@200ms',
        formats: [],
        properties: ['price', 'exponent'],
        priceFeedIds: grantedFeeds.map((f) => f.lazerId),
        parsed: true,
      }),
    });

    const feeds = latest.parsed?.priceFeeds ?? [];
    const summary = feeds
      .map((p) => {
        const meta = grantedFeeds.find((r) => r.lazerId === p.priceFeedId);
        const val = Number(p.price ?? 0) * Math.pow(10, p.exponent ?? 0);
        return `${meta?.label ?? p.priceFeedId}=$${val.toFixed(val < 1 ? 4 : 2)}`;
      })
      .join(', ');

    record('KEYED', 'Pyth Pro Lazer 200ms Feeds (VOO/QQQ/XAU/EUR/BTC/ETH)', 'PASS', `${feeds.length}/6 live (${summary})`);
  } catch (err) {
    record('KEYED', 'Pyth Pro Lazer 200ms Feeds (VOO/QQQ/XAU/EUR/BTC/ETH)', 'FAIL', (err as Error).message);
  }
}

async function checkSaucerSwapV3() {
  const candidates = [
    process.env.SAUCERSWAP_V3_API_URL || 'https://testnet-orderbook-api.saucerswap.finance',
    process.env.SAUCERSWAP_V3_FALLBACK_API_URL || 'https://orderbook-api.saucerswap.finance',
  ];

  let lastErr = '';
  for (const baseUrl of candidates) {
    try {
      const booksRaw = await fetchJson<unknown>(`${baseUrl}/books`);
      const books = Array.isArray(booksRaw)
        ? booksRaw
        : (booksRaw as { orderbooks?: unknown[]; books?: unknown[]; data?: unknown[] }).orderbooks ??
          (booksRaw as { books?: unknown[] }).books ??
          (booksRaw as { data?: unknown[] }).data ??
          [];

      if (!Array.isArray(books) || books.length === 0) {
        record('PUBLIC', 'SaucerSwap V3 Orderbook API', 'PASS', `${baseUrl} reachable (0 books)`);
        return;
      }

      const hbarBook =
        (books as Array<Record<string, unknown>>).find((b) => b.baseTokenId === '0.0.0') ??
        (books[0] as Record<string, unknown>);
      const bookId = String(hbarBook.id ?? hbarBook.orderbookId ?? '');
      let depthNote = `${baseUrl} -> ${books.length} books (HBAR/USDC id=${bookId})`;

      if (bookId) {
        try {
          const depth = await fetchJson<Record<string, unknown>>(`${baseUrl}/depth/${encodeURIComponent(bookId)}`);
          const bids = Array.isArray(depth.bids) ? depth.bids.length : 0;
          const asks = Array.isArray(depth.asks) ? depth.asks.length : 0;
          depthNote += `, depth bids=${bids}, asks=${asks}`;
        } catch {
          depthNote += ' (depth check skipped)';
        }
      }

      record('PUBLIC', 'SaucerSwap V3 Orderbook API', 'PASS', depthNote);
      return;
    } catch (err) {
      lastErr = `${baseUrl}: ${(err as Error).message}`;
    }
  }

  record('PUBLIC', 'SaucerSwap V3 Orderbook API', 'FAIL', lastErr);
}

async function checkBlocky402() {
  const baseUrl = process.env.BLOCKY402_FACILITATOR_URL || 'https://api.testnet.blocky402.com';
  try {
    const supported = await fetchJson<{ kinds?: Array<{ x402Version?: number; scheme?: string; network?: string; extra?: { feePayer?: string } }> }>(
      `${baseUrl}/supported`
    );
    const hedera = supported.kinds?.find((k) => k.network === 'hedera:testnet');
    if (!hedera) {
      throw new Error('hedera:testnet not listed in Blocky402 /supported');
    }
    record(
      'PUBLIC',
      'Blocky402 Testnet Facilitator',
      'PASS',
      `v${hedera.x402Version} ${hedera.scheme} on ${hedera.network} (feePayer=${hedera.extra?.feePayer ?? 'unknown'})`
    );
  } catch (err) {
    record('PUBLIC', 'Blocky402 Testnet Facilitator', 'FAIL', (err as Error).message);
  }
}

async function checkHederaMirrorNode() {
  const mirrorUrl = process.env.HEDERA_MIRROR_NODE_URL || 'https://testnet.mirrornode.hedera.com';
  try {
    const data = await fetchJson<{ nodes?: Array<{ node_id: number }> }>(
      `${mirrorUrl}/api/v1/network/nodes?limit=1`
    );
    record(
      'PUBLIC',
      'Hedera Testnet Mirror Node',
      'PASS',
      `Reachable (${data.nodes?.length ?? 0} node record fetched)`
    );
  } catch (err) {
    record('PUBLIC', 'Hedera Testnet Mirror Node', 'FAIL', (err as Error).message);
  }
}

async function checkSepoliaRpc() {
  const rpcUrl = process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';
  try {
    const client = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
    const [chainId, blockNumber] = await Promise.all([client.getChainId(), client.getBlockNumber()]);
    if (chainId !== 11155111) {
      throw new Error(`Expected chainId 11155111, got ${chainId}`);
    }
    record('PUBLIC', 'Ethereum Sepolia RPC', 'PASS', `chainId=${chainId}, block=${blockNumber}`);
  } catch (err) {
    record('PUBLIC', 'Ethereum Sepolia RPC', 'FAIL', (err as Error).message);
  }
}

async function checkHederaAccount(envVar: string, label: string) {
  const accountId = process.env[envVar];
  if (!accountId || accountId.includes('xxx') || accountId.includes('yyy') || accountId.includes('zzz')) {
    record('KEYED', label, 'NEEDS_ENV', `Set ${envVar} in .env.local`);
    return;
  }
  const mirrorUrl = process.env.HEDERA_MIRROR_NODE_URL || 'https://testnet.mirrornode.hedera.com';
  try {
    const data = await fetchJson<{ balance?: { balance?: number } }>(
      `${mirrorUrl}/api/v1/accounts/${encodeURIComponent(accountId)}`
    );
    const tinybars = data.balance?.balance ?? 0;
    const hbar = tinybars / 1e8;
    record('KEYED', label, 'PASS', `${accountId} balance = ${hbar.toFixed(2)} HBAR`);
  } catch (err) {
    record('KEYED', label, 'FAIL', `${accountId}: ${(err as Error).message}`);
  }
}

async function checkSepoliaWallet(envVar: string, label: string) {
  const pk = process.env[envVar];
  if (!pk || pk === '0x' || pk.length < 64) {
    record('KEYED', label, 'NEEDS_ENV', `Set ${envVar} in .env.local`);
    return;
  }
  const rpcUrl = process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';
  try {
    const formattedPk = (pk.startsWith('0x') ? pk : `0x${pk}`) as `0x${string}`;
    const account = privateKeyToAccount(formattedPk);
    const client = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
    const bal = await client.getBalance({ address: account.address });
    record('KEYED', label, 'PASS', `${account.address} balance = ${Number(formatEther(bal)).toFixed(4)} Sepolia ETH`);
  } catch (err) {
    record('KEYED', label, 'FAIL', (err as Error).message);
  }
}

async function checkGeminiKey() {
  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) {
    record('KEYED', 'Google Gemini API Key', 'NEEDS_ENV', 'Set GOOGLE_GENERATIVE_AI_API_KEY in .env.local');
    return;
  }
  try {
    const data = await fetchJson<{ models?: Array<{ name: string }> }>(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=3`
    );
    record('KEYED', 'Google Gemini API Key', 'PASS', `Valid key (${data.models?.length ?? 0}+ models visible)`);
  } catch (err) {
    record('KEYED', 'Google Gemini API Key', 'FAIL', (err as Error).message);
  }
}

async function main() {
  console.log('\n=== Verdict Swarm — Block 0 Connectivity Smoke Test ===\n');

  await Promise.all([
    checkChainlinkHederaTestnet(),
    checkPythCatalogPublic(),
    checkSaucerSwapV3(),
    checkBlocky402(),
    checkHederaMirrorNode(),
    checkSepoliaRpc(),
  ]);

  console.log('');

  await Promise.all([
    checkGeminiKey(),
    checkPythAuthenticatedPrices(),
    checkHederaAccount('HEDERA_ACCOUNT_ID', 'Hedera Operator Account'),
    checkHederaAccount('HEDERA_HUMAN_ACCOUNT_ID', 'Hedera Human Co-Signer Account'),
    checkHederaAccount('X402_RECEIVER_ACCOUNT_ID', 'Hedera x402 Receiver Account'),
    checkSepoliaWallet('SEPOLIA_ADMIN_PRIVATE_KEY', 'Sepolia ENSv2 Admin Wallet'),
    checkSepoliaWallet('SEPOLIA_AGENT_PRIVATE_KEY', 'Sepolia ENSv2 Restricted Agent Wallet'),
  ]);

  const publicFails = results.filter((r) => r.group === 'PUBLIC' && r.status === 'FAIL');
  const keyedFails = results.filter((r) => r.group === 'KEYED' && r.status === 'FAIL');
  const needsEnv = results.filter((r) => r.status === 'NEEDS_ENV');

  console.log('\n--- Summary ---');
  console.log(`Public checks passed: ${results.filter((r) => r.group === 'PUBLIC' && r.status === 'PASS').length}/6`);
  console.log(`Public checks failed: ${publicFails.length}`);
  console.log(`Keyed checks failed:  ${keyedFails.length}`);
  console.log(`Waiting on .env.local: ${needsEnv.length}\n`);

  if (publicFails.length > 0 || keyedFails.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Unexpected smoke test error:', err);
  process.exit(1);
});
