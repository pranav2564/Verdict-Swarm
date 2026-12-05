# Verdict Swarm — Strict Engineering & Build Verification Rules

These rules are **mandatory** for every code change in this repository (`Verdict-Swarm`, ETHGlobal Agentic Markets — submission deadline **Dec 6, 2026 at 10:30 PM IST**, hard code freeze **Dec 6 at 7:00 PM IST**).

## 1. Mandatory 5-Step Block Completion Loop (No Exceptions)

Never declare a block, feature, or module complete until ALL FIVE steps pass cleanly in order:

1. **Write Clean, Spec-Aligned Code**
   - Always check `docs/02-technical-architecture.md` before writing code so file paths, Zod schemas, math formulas, and protocol endpoints stay 100% consistent.
   - Strict TypeScript (`strict: true`), Zod validation at every external & LLM boundary, zero `any` shortcuts in `src/core/`, and zero secrets hardcoded or committed.
2. **Typecheck & Lint Verification**
   - Run `pnpm typecheck` (`tsc --noEmit`). Zero errors allowed.
3. **Test Verification**
   - Run `pnpm test` (`vitest run`). Every pure deterministic module (`src/core/*`) and HAK v4 policy (`src/hedera/policies.ts`) MUST have unit tests covering both happy paths and adversarial/failure cases. 100% pass rate required.
4. **Production Build Verification**
   - Run `pnpm build` (`next build`). Zero TypeScript, SSR, or native-module bundling errors allowed.
5. **Knowledge Base Doc-Sync (Mandatory)**
   - Immediately update the **Live Build Progress Tracker** in `docs/02-technical-architecture.md` after every verified block:
     - Mark the block status (`DONE` / `IN_PROGRESS` / `BLOCKED`) with timestamp.
     - Record exact files built, test count passed, `pnpm build` verification status, and any live on-chain IDs/hashes (HCS Topic ID, ERC-8004 agent IDs, ENSv2 domain, verified tx links).
   - If any architectural detail, package version, or endpoint changes during implementation, update `docs/02-technical-architecture.md` (and `docs/01-project-overview.md` if demo-facing) in the same turn so the docs never drift from code.

## 2. Hard Architectural Invariants

1. **LLMs Never Size or Sign:** LLMs (`src/agents/*`) only emit Zod-validated structured proposals with `[src:...]` provenance tags. Pure TypeScript (`src/core/*`) computes position sizes (`S*`), and only HAK v4 `BaseTool` executors touch signers.
2. **Single Policy Path (UI = Agent):** Both autonomous runs and dashboard REST endpoints (`/api/cycle/run`, `/api/hitl/*`) MUST route through the exact same `DeterministicHub` + `VerdictSwarmGuardrailPolicy` (`AbstractPolicy`).
3. **Zero Hardcoded ENSv2 Values:** All ENSv2 identities, ENSIP-25/26 records, and `risk.*` caps (`risk.max_notional`, `risk.min_rr`, `hedera.hcs_topic`) must resolve dynamically from Ethereum Sepolia at runtime.
4. **Honest Live vs. Chaos Separation:** All Hedera Testnet & Sepolia transactions must be live on-chain. Any simulated attack trigger (`FAKE_HEADLINE`, `ORACLE_SPIKE_8PCT`) MUST be explicitly labeled `[CHAOS TEST HARNESS]` in UI and tagged `chaosMode` in HCS audit logs.

## 3. Mandatory Late-2026 Hedera Engineering Guardrails

1. **Guaranteed HashScan Execution Tx:** Use SaucerSwap V3 public REST (`/books`, `/depth/:id`, `/trades/:id`) for live microstructure perception and execute approved swaps live on **SaucerSwap V2 SwapRouter (`0.0.1414040`)** so every approved cycle yields a confirmed HashScan transaction hash.
2. **HAK v4 `AbstractPolicy` & `BaseTool`:** Policy overrides (`shouldBlockPreToolExecution`, `shouldBlockPostCoreAction`) take **TWO arguments**, not three. Every custom tool needing policy or `HcsAuditTrailHook` coverage MUST extend `BaseTool` (or `BaseQueryTool`).
3. **Blocky402 Native HBAR Opt-In:** In `@x402/hedera`, explicitly opt in native HBAR (`0.0.0`) via `setSpendControls({ allowedAssets: [{ network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment }] })` and query `GET https://api.testnet.blocky402.com/supported` dynamically for the active `feePayer`.
4. **8-Decimal Tinybars:** Whenever passing HBAR amounts to Hedera EVM contracts or `@x402/hedera`, convert using **8-decimal tinybars** (`1 HBAR = 10^8 tinybars`), never 18-decimal wei.
5. **No Bonzo Lend / No Hedera Agent Accounts:** Do not depend on paused Bonzo Lend or partner-only Hedera Agent Accounts; build live with HAK v4 `AbstractPolicy`, Native Hedera Scheduled Transactions, and `RETURN_BYTES`.
6. **Next.js + `@hiero-ledger/sdk` Config:** Keep `esModuleInterop: true`, `allowSyntheticDefaultImports: true` in `tsconfig.json`, and `serverExternalPackages` configured in `next.config.ts`.
