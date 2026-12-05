import {
  ContractExecuteTransaction,
  ContractId,
  Hbar,
} from '@hiero-ledger/sdk';
import { encodeFunctionData } from 'viem';
import { hbarToTinybars, resolveAccountEvmAddress } from './client';

/**
 * Verified live SaucerSwap V2 Testnet deployment constants.
 * Verified via live Hedera Testnet Mirror Node + eth_call simulation:
 * - SwapRouter `0.0.1414040` implements Uniswap V3-style `exactInputSingle`
 *   and automatically wraps payable native HBAR into WHBAR (`0.0.15058`).
 * - Both USDC (`0.0.429274`, fee 1500) and SAUCE (`0.0.1183558`, fee 3000) pools are liquid.
 */
export const SAUCERSWAP_V2_TESTNET = {
  ROUTER_CONTRACT_ID: process.env.SAUCERSWAP_V2_ROUTER_ID?.trim() || '0.0.1414040',
  WHBAR_TOKEN_ID: '0.0.15058',
  WHBAR_EVM: '0x0000000000000000000000000000000000003ad2' as `0x${string}`,
  POOLS: {
    USDC: {
      symbol: 'USDC',
      tokenId: '0.0.429274',
      tokenEvm: '0x0000000000000000000000000000000000068cda' as `0x${string}`,
      fee: 1500, // 0.15%
    },
    SAUCE: {
      symbol: 'SAUCE',
      tokenId: '0.0.1183558',
      tokenEvm: '0x0000000000000000000000000000000000120f46' as `0x${string}`,
      fee: 3000, // 0.30%
    },
  },
  GAS_LIMIT: 1_500_000,
  DEADLINE_SECONDS: 600,
  TESTNET_MIN_HBAR: 0.5,
  TESTNET_MAX_HBAR: 5.0,
  TESTNET_USD_TO_HBAR_DIVISOR: 100, // 1:100 testnet treasury scale ($170 -> 1.70 HBAR)
} as const;

export type SaucerSwapOutputSymbol = keyof typeof SAUCERSWAP_V2_TESTNET.POOLS;

const EXACT_INPUT_SINGLE_ABI = [
  {
    name: 'exactInputSingle',
    type: 'function',
    stateMutability: 'payable',
    inputs: [
      {
        name: 'params',
        type: 'tuple',
        components: [
          { name: 'tokenIn', type: 'address' },
          { name: 'tokenOut', type: 'address' },
          { name: 'fee', type: 'uint24' },
          { name: 'recipient', type: 'address' },
          { name: 'deadline', type: 'uint256' },
          { name: 'amountIn', type: 'uint256' },
          { name: 'amountOutMinimum', type: 'uint256' },
          { name: 'sqrtPriceLimitX96', type: 'uint160' },
        ],
      },
    ],
    outputs: [{ name: 'amountOut', type: 'uint256' }],
  },
] as const;

/**
 * Scales institutional USD notional (`S*`, e.g. $100-$1000) to repeatable
 * Hedera Testnet HBAR execution size (`0.5` to `5.0` HBAR, 1:100 scale)
 * so testnet faucet balances sustain repeated live demo & judge runs.
 */
export function computeTestnetSwapHbar(notionalUsd: number): number {
  if (!Number.isFinite(notionalUsd) || notionalUsd <= 0) {
    throw new Error(`Invalid notionalUsd for swap scaling: ${notionalUsd}`);
  }
  const scaled = notionalUsd / SAUCERSWAP_V2_TESTNET.TESTNET_USD_TO_HBAR_DIVISOR;
  const clamped = Math.min(
    SAUCERSWAP_V2_TESTNET.TESTNET_MAX_HBAR,
    Math.max(SAUCERSWAP_V2_TESTNET.TESTNET_MIN_HBAR, scaled)
  );
  return Number(clamped.toFixed(4));
}

export interface BuiltSaucerSwapV2Tx {
  transaction: ContractExecuteTransaction;
  routerContractId: string;
  tokenInId: string;
  tokenOutId: string;
  tokenOutSymbol: SaucerSwapOutputSymbol;
  poolFee: number;
  executionHbar: number;
  tinybars: bigint;
  recipientEvm: `0x${string}`;
  deadline: number;
  testnetScaleNote: string;
}

/**
 * Constructs a Hedera `ContractExecuteTransaction` calling SaucerSwap V2 SwapRouter
 * (`0.0.1414040`) `exactInputSingle` using 8-decimal tinybars (`1 HBAR = 10^8 tinybars`).
 */
export async function buildSaucerSwapV2ExactInputSingleTx(params: {
  notionalUsd: number;
  recipientAccountId: string;
  outputToken?: SaucerSwapOutputSymbol;
  memo?: string;
}): Promise<BuiltSaucerSwapV2Tx> {
  const outputToken: SaucerSwapOutputSymbol = params.outputToken ?? 'USDC';
  const pool = SAUCERSWAP_V2_TESTNET.POOLS[outputToken];
  const executionHbar = computeTestnetSwapHbar(params.notionalUsd);
  const tinybars = hbarToTinybars(executionHbar);
  const recipientEvm = await resolveAccountEvmAddress(params.recipientAccountId);
  const deadline = Math.floor(Date.now() / 1000) + SAUCERSWAP_V2_TESTNET.DEADLINE_SECONDS;

  // MANDATORY AGENTS.md Guardrail #4:
  // WHBAR on Hedera uses 8-decimal tinybars (1 HBAR = 10^8 tinybars), NEVER 18-decimal wei!
  const encodedCalldata = encodeFunctionData({
    abi: EXACT_INPUT_SINGLE_ABI,
    functionName: 'exactInputSingle',
    args: [
      {
        tokenIn: SAUCERSWAP_V2_TESTNET.WHBAR_EVM,
        tokenOut: pool.tokenEvm,
        fee: pool.fee,
        recipient: recipientEvm,
        deadline: BigInt(deadline),
        amountIn: tinybars,
        amountOutMinimum: 0n,
        sqrtPriceLimitX96: 0n,
      },
    ],
  });

  const routerContractId = SAUCERSWAP_V2_TESTNET.ROUTER_CONTRACT_ID;
  const tx = new ContractExecuteTransaction()
    .setContractId(ContractId.fromString(routerContractId))
    .setGas(SAUCERSWAP_V2_TESTNET.GAS_LIMIT)
    .setPayableAmount(Hbar.fromTinybars(tinybars.toString()))
    .setFunctionParameters(Buffer.from(encodedCalldata.slice(2), 'hex'));

  if (params.memo) {
    tx.setTransactionMemo(params.memo.slice(0, 100));
  }

  return {
    transaction: tx,
    routerContractId,
    tokenInId: SAUCERSWAP_V2_TESTNET.WHBAR_TOKEN_ID,
    tokenOutId: pool.tokenId,
    tokenOutSymbol: pool.symbol,
    poolFee: pool.fee,
    executionHbar,
    tinybars,
    recipientEvm,
    deadline,
    testnetScaleNote: `1:${SAUCERSWAP_V2_TESTNET.TESTNET_USD_TO_HBAR_DIVISOR} testnet demo settlement (payable HBAR -> ${pool.symbol} via exactInputSingle; $${params.notionalUsd.toFixed(2)} strategy -> ${executionHbar} HBAR / ${tinybars.toString()} tinybars)`,
  };
}
