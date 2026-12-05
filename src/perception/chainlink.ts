import { createPublicClient, http, parseAbi } from 'viem';
import type { ChainlinkQuote } from '@/core/schemas';

const AGGREGATOR_V3_ABI = parseAbi([
  'function decimals() view returns (uint8)',
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
]);

/**
 * Verified Chainlink AggregatorV3 Data Feed contracts deployed on Hedera Testnet (Chain ID 296).
 * Queried directly via `viem` JSON-RPC (`latestRoundData` + `decimals`).
 */
export const HEDERA_TESTNET_CHAINLINK_FEEDS = {
  'HBAR/USD': '0x59bc155eb6c6c415fe43255af66ecf0523c92b4a',
  'BTC/USD': '0x058fe79cb5775d4b167920ca6036b824805a9abd',
  'ETH/USD': '0xb9d461e0b962af219866adfa7dd19c52bb9871b9',
} as const satisfies Record<string, `0x${string}`>;

/**
 * Reads live decentralized oracle prices directly from Hedera Testnet Chainlink contracts.
 */
export async function fetchChainlinkHederaFeeds(): Promise<Record<string, ChainlinkQuote>> {
  const rpcUrl = process.env.HEDERA_RPC_URL || 'https://testnet.hashio.io/api';
  const client = createPublicClient({ transport: http(rpcUrl, { timeout: 10_000 }) });

  const entries = await Promise.all(
    Object.entries(HEDERA_TESTNET_CHAINLINK_FEEDS).map(async ([symbol, contractAddress]) => {
      try {
        const [decimals, round] = await Promise.all([
          client.readContract({
            address: contractAddress,
            abi: AGGREGATOR_V3_ABI,
            functionName: 'decimals',
          }),
          client.readContract({
            address: contractAddress,
            abi: AGGREGATOR_V3_ABI,
            functionName: 'latestRoundData',
          }),
        ]);

        const dec = Number(decimals);
        const price = Number(round[1]) / Math.pow(10, dec);
        if (!Number.isFinite(price) || price <= 0) return null;

        const quote: ChainlinkQuote = {
          symbol,
          contractAddress,
          price: Number(price.toFixed(price < 1 ? 6 : 4)),
          decimals: dec,
          roundId: round[0].toString(),
          updatedAt: Number(round[3]),
        };
        return [symbol, quote] as const;
      } catch {
        return null;
      }
    })
  );

  const result: Record<string, ChainlinkQuote> = {};
  for (const item of entries) {
    if (item) {
      result[item[0]] = item[1];
    }
  }
  return result;
}
