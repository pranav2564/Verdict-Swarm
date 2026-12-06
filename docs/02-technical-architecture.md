# Verdict Swarm — Technical Architecture & Build Blueprint

> **Status:** Authoritative Engineering Reference (Living Single Source of Truth)  
> **Submission Deadline:** **December 6, 2026 — 10:30 PM IST** (**Hard Code Freeze: Dec 6, 7:00 PM IST**)  
> **Sprint Budget:** ~51 wall-clock hours (~30–34 focused build hours + 3.5 hr submission block)  
> **Team Size:** Solo developer + AI pair programmer  
> **Local Toolchain Verified:** Node `v22.12.0`, npm `11.5.2`, pnpm `9.15.3`  
> **Strict Build Rule:** Enforced via [AGENTS.md](file:///Users/pranavvinodan/Desktop/Verdict-Swarm/AGENTS.md) (**Write → Typecheck → Test → Build → Doc-Sync**)  
> **Companion Document:** [01-project-overview.md](file:///Users/pranavvinodan/Desktop/Verdict-Swarm/docs/01-project-overview.md)

---

## Live Build Progress Tracker

> Updated immediately after every verified block per [AGENTS.md](file:///Users/pranavvinodan/Desktop/Verdict-Swarm/AGENTS.md).

| Block | Scope | Status | Verification (`typecheck` / `test` / `build` / live) | Key Artifacts & On-Chain IDs |
| :--- | :--- | :--- | :--- | :--- |
| **Block 0** | Git, Next.js 15 + TS + Vitest scaffold, `AGENTS.md`, `.env.example`, live smoke checks | `DONE (Scaffold) / NEEDS .env.local` *(Dec 4, 8:31 PM)* | `typecheck` ✅ · `test` 1/1 ✅ · `build` (Turbopack 931ms) ✅ · `smoke` 6/6 public ✅ | `AGENTS.md`, `package.json`, `next.config.ts`, `.env.example`, `scripts/smoke-connectivity.ts`, `tests/smoke.test.ts`; live `Blocky402 feePayer=0.0.7162784`, `Chainlink HBAR/USD=0x59bc155eb6c6c415fe43255af66ecf0523c92b4a` |
| **Block 1** | Pure Deterministic Brain (`src/core/*`) + Vitest suite + Layer 1 Live Perception (`src/perception/*`) | `DONE` *(Dec 4, 9:38 PM)* | `typecheck` ✅ · `test` 19/19 ✅ · `build` (1.48s) ✅ · `smoke` 8/8 active ✅ · live normal (`0.0084%`) & chaos (`7.9914%` blocked) ✅ | `src/core/{constants,schemas,reputation,jsd,volatility,provenance,evoi,sizing-engine}.ts`, `src/perception/{pyth,chainlink,saucerswap-v3-feed,news-feed,snapshot}.ts`, `src/app/api/perception/route.ts`, `tests/{provenance,evoi,jsd,sizing-engine}.test.ts` |
| **Block 2** | 3 Gemini Strategists + Naive Comparator + Red-Team + Live Blocky402 x402 + **Midpoint Integrity Audit** | `DONE & AUDITED` *(Dec 5, 10:39 AM)* | `typecheck` ✅ · `test` 26/26 ✅ · `build` (1.34s) ✅ · Mirror Node tx verified ✅ · 3-regime live E2E (`FAKE_HEADLINE`, `ORACLE_SPIKE_8PCT`, `CLEAN`) ✅ | `src/agents/*`, `src/x402/*`, `src/app/api/x402/corroborate/route.ts`, `tests/{red-team,corroborator}.test.ts`, `scripts/test-block2-live.ts`; live V3 Book `1` (`HBAR/USDC` 4 bids / 22 asks); verified Blocky402 tx `0.0.7162784@1796447335.138182815` |
| **Block 3** | HAK v4 `AbstractPolicy` + `BaseTool` + SaucerSwap V2 Swap + HITL Scheduled Tx + HCS + Orchestrator + **Blocks 0–3 Forensic Audit** | `DONE & AUDITED` *(Dec 5, 11:44 AM)* | `typecheck` ✅ · `test` 45/45 ✅ · `build` (2.1s Turbopack) ✅ · zero-spoof full-stack E2E (`12/12` live Gemini, `0` fallbacks, Approve + Reject HITL) ✅ | `src/hedera/{client,policies,saucerswap-v2-exec,hcs-audit,tools,hitl-store,hitl}.ts`, `src/orchestrator/run-cycle.ts`, `src/app/api/{cycle/run,hitl/approve,hitl/reject,audit}/route.ts`, `scripts/{setup-hedera,test-block3-live,eval-blocks-0-3}.ts`, `tests/{policies,orchestrator-and-audit,smoke,sizing-engine}.test.ts`; live HCS Topic `0.0.11740516` (15 msgs); full-stack clean cycle: Blocky402 `0.0.7162784@1796451194.385159555` + SaucerSwap V2 `0.0.11726910@1796451196.635354610` (`0.258943+ USDC` verified on Mirror Node); HITL Approve `0.0.11740581` (`sigs=2`) & HITL Reject `0.0.11740863` (`deleted=true`) |
| **Block 4** | ERC-8004/HCS-14 Reputation + ENSv2 Sepolia (ENSIP-25/26, dynamic `risk.*`, EAC revert proof) + **Blocks 0–4 Forensic Audit** | `DONE & AUDITED` *(Dec 5, 1:23 PM)* | `typecheck` ✅ · `test` 58/58 (11 files) ✅ · `build` (3.0s Turbopack) ✅ · **6/6 zero-spoof full-stack live E2E** (`16/16` live Gemini, `0` fallbacks, `$250→$180→$250` live Sepolia cap mutation, fair `event`-only slash) ✅ | `src/core/ens-policy.ts`, `src/core/reputation.ts` (multiplicative bisection), `src/hedera/erc8004.ts`, `src/ens/{client,resolver,eac-proof}.ts`, `src/app/api/ens/{resolve,test-eac-revert}/route.ts`, `src/app/api/hitl/{approve,reject}/route.ts` (live ENSv2), `scripts/{setup-hedera,setup-ensv2,test-eac-revert,eval-block4-live,eval-blocks-0-4-forensic}.ts`, `tests/{erc8004-reputation,ens-policy,red-team,corroborator}.test.ts`; Hedera ERC-8004 NFTs `#323` (`macro`), `#324` (`event`), `#325` (`orderbook`), `#326` (`redteam`) + 4 HCS-14 `uaid:aid:...`; Sepolia ENSv2 `verdictswarm.eth` (`0x3cb4f9...`) + `PermissionedResolver` `0xa89a3Db7A00909BE882a5c65d55210a24e37885E` + `UserRegistry` `0xCbB6a5b09D0767378d299CA5cab6A310bB10DFFa` + 4/4 ENSIP-25 bidirectional verified; live zero-hardcode Sepolia mutation (`0x87390a...`→`$180`, `0x99b4b7...`→`$250`); live Sepolia EAC `EACUnauthorizedAccountRoles` revert (`0x0a45597af35b79a0868992caccb9bf4563659d0068b06aa0015b63f857d4627b`); Scenario A live Blocky402 (`0.0.7162784@1796457042.255375222`) + SaucerSwap V2 (`0.0.11726910@1796457045.581187800`) + HCS `#21`; Scenario B1 fair `event`-only slash (`28.24%→24.49%`, `macro` `35.22%→37.41%`); Scenario B2 `$0` x402 block (`7.88%` spread, HCS `#23`); Scenario C HITL Schedule `0.0.11741959` (`$388.46 > $250` at `10.61%` vol) co-signed (`0.0.11726942@1796457150.466631392`) + SaucerSwap V2 (`0.0.11726910@1796457155.235074405`); live `/api/audit` scores `{macro:111, event:70, orderbook:112}` |
| **Block 5** | Verdict Swarm Split-Screen Command Center UI (`src/app/page.tsx` + `src/components/*` + `src/lib/dashboard-*`) | `DONE & VERIFIED` *(Dec 5, 3:02 PM)* | `typecheck` ✅ · `test` 63/63 (12 files) ✅ · `build` (3.2s Turbopack, 140 kB First Load JS) ✅ · **Live Browser E2E + Visual Parity (1440px & 1280px, 0 console/hydration errors)** ✅ | **Editorial Swiss Quant** dark-mode-only UI (`Newsreader` + `Inter` + `JetBrains Mono` on `#000000`/`#080707`/`#0d0c0b`, `#eeece4`, jade `#3fb27f`, vermilion `#ee5228`, brass `#d4a24c`): `src/lib/dashboard-{types,helpers}.ts`, `src/app/{layout.tsx,globals.css,page.tsx}`, `src/components/{CommandCenterClient,TopHeader,ScenarioControlBand,NaiveBotPanel,DecisionDeck,BottomWorkspace,ProofTelemetryChart,MarketFeedsDrawer,ProvenanceInspectorModal}.tsx`, `tests/ui-helpers.test.ts` (5 tests). Verified live via headless Chrome CDP against `pnpm start`: zero-hardcode Sepolia ENSv2 (`$250`, 4/4 ENSIP-25, `?fresh=1`), Market Feeds drawer (Pyth Pro Lazer 7 feeds + Chainlink + SaucerSwap V3 Book #1), Scenario A (`APPROVE_AUTONOMOUS` `$142.95`, Blocky402 `0.25 HBAR`, SaucerSwap V2 `0.0.11726910-1796462593-196299630`, HCS `#30`, Provenance `0.0000%` error), Scenario B1 (full-bleed vermilion Naive trap `-$40` vs `$500` saved, live `event` slash `25.2→23.2%`), Scenario B2 (`8.13%`/`8.46%` divergence blocked at `$0.00` x402), Scenario C (`ESCALATE_HITL` `$378.75`, Schedule `0.0.11743097`, expanded `RETURN_BYTES`, live Human Co-Sign → `APPROVED`), Proof Ledger Recharts (22 bar paths + Mirror Node HCS rows), and live Sepolia EAC revert (`EACUnauthorizedAccountRoles`, tx `0xed3dcd7f8cb9993511d82c3c81f9fe3db3780dbf98840221439c0fb700930eb0`) |
| **Block 6** | Cleanup, Serverless HITL Hardening, SSE + Auto-Run + Public x402 Underwrite, **Full 14-Finding Forensic Audit Remediation**, **UI Stress Hardening**, & **Live Vercel Testnet Production Deploy + QA** | `DONE & VERIFIED LIVE ON VERCEL` *(Dec 5, 10:22 PM)* | `typecheck` ✅ · `test` **103/103 (16 files, 2.17s)** ✅ · `build` (4.5s Turbopack, 142 kB First Load JS) ✅ · **Live Vercel Production QA (`https://verdict-swarm.vercel.app`)** ✅ (`0` console/page/HTTP errors, `0px` overflow; `/icon.svg` 200; `/api/ens/resolve?fresh=1` `$250` + 4/4 ENSIP-25 + live `verdict-swarm.vercel.app` ENSIP-26 endpoints; `/api/x402/underwrite` GET 200 & POST HTTP `402`; `/api/perception` `σ_realized=0.1198` via Kraken/Coinbase 1h candles; live Scenario A `11.7s` `4/4` Gemini HCS `#86`; Scenario B1 `18.9s` `BLOCKED` Blocky402 `0.25 HBAR` + RSS wire scan + fair `event` slash HCS `#79`; Scenario C `14.1s` `ESCALATE_HITL` `$417.99` Schedule `0.0.11748747` HCS `#88` + cold-start reload + Reject `3.6s`; clean `0 Pending` HITL & `25.6%` `event` headroom) | **Live URL:** `https://verdict-swarm.vercel.app` (zero localhost leaks). Removed 6 unused packages; added `src/perception/rss-parser.ts`, Kraken/Coinbase US-friendly 1h candles + evenly downsampled CoinGecko fallback (`saucerswap-v3-feed.ts`), parallel explicit-nonce ERC-8004 receipts (`erc8004.ts`, ~3× speedup), `DeleteScheduledTradeTool` + verified `humanApprovedScheduleId` + policy-driven `underwrite-handler.ts` + Mirror-verified `reconcileHitlQueueFromChain`, volatility-honest `computeDynamicDrawdownBudgetUsd`, raw LLM geometry + 1-retry in `strategists.ts`, strict provenance & isolated `HALLUCINATION_SLASH`, dynamic ERC-8004 chart IDs, `src/app/icon.svg`, StrictMode-safe Auto-Run, and **UI Stress Hardening** (`parseCustomChaosInput`, global cross-button & `actionInFlightRef` locks, safe SSE EOF/drop recovery, EAC `stageDetail` polish). **Next:** Block 7 Mainnet Preflight or Demo Video Prep |
| **Block 7** | Hedera Mainnet Preflight (`295`), Config-Driven Mainnet Cutover & Live Mainnet Demo Verification *(Sepolia ENSv2 stays on Sepolia `11155111`)* | `DEFERRED (CUT-LINE RULE)` *(Dec 6, 9:46 AM)* | Live RPC preflight probe on `295`: `api.blocky402.com/supported` ✅ (`feePayer=0.0.10571514`), **ERC-8004 `IdentityRegistry` bytecode = `0x` on Hedera Mainnet `295`** (absent at both `0x8004A169...` and `0x8004A818...`) | Per documented Cut-Line Rule, kept 100%-verified **Hedera Testnet (`296`) + Sepolia ENSv2 (`11155111`)** deployment live on Vercel so zero Hedera Extra Points (especially ERC-8004 `#323–#326`) are sacrificed |
| **Submit** | Pre-Freeze Hardening, Live Paid Underwrite Proof, Visual `/how-it-works` + Spotlight Tour UX & UI Perf Optimization, Anti-Collision x402 Corroboration, OpenGraph/Assets, 5-Min Demo Video & ETHGlobal Portal Submit (by Dec 6 9:45 PM) | `IN_PROGRESS (PRE-FREEZE HARDENING, ONBOARDING UX & UI PERF DONE)` *(Dec 6, 2:15 PM)* | `typecheck` ✅ · `test` **112/112 (16 files, 1.67s)** ✅ · `build` (3.5s Turbopack, `/` 151 kB with lazy `SpotlightTour`, `/how-it-works` 120 kB / 4.99 kB route JS) ✅ · Live paid `/api/x402/underwrite` (`0.25 HBAR`) verified ✅ | Hardened HCS fetch depth (`limit=100` in UI & HITL cold-start hydration), US-friendly HBAR spot order (`Kraken → Coinbase → CoinGecko → Binance` in `pyth.ts`), removed `humanApprovalSignTxId` trust shortcut (`tools.ts`) & external `drawdownBudgetUsd` override (`/api/cycle/{run,stream}`), hardened `src/x402/corroborator.ts` against entity-collision false positives (numeric-claim normalization `extractNormalizedNumbers`, social-hype/pump patterns, ≥60% exact-token overlap + non-generic entity guard, fail-closed Gemini semantic entailment audit; +3 regression tests in `tests/corroborator.test.ts`), added `scripts/test-underwrite-live.ts` (live Blocky402 tx `0.0.7162784@1796531410.964097247`), wired OpenGraph `public/og-cover.png` (`1600×900`) + committed `docs/assets/{cover-16x9,logo-512x512}.png`; replaced text-list guide drawer with dedicated visual Server Component `/how-it-works` route (`src/app/how-it-works/{page.tsx,PipelineStageShowcase.tsx,ProvenanceChipDemo.tsx,how-it-works.css}` with `prefetch={false}` on query deep links `/?run=A|B1|B2|C|EAC` & `/?tour=1`, zero scroll `backdrop-filter`, and `content-visibility: auto`), lazy-loaded GPU-composited 4-stop `SpotlightTour.tsx` (`clip-path` scrim + `translate3d` + rAF-throttled passive scroll/resize + `ResizeObserver`), isolated 200ms `<LiveElapsedClock />` in `ScenarioControlBand.tsx` + `React.memo`/`useMemo` across dashboard panels (`CommandCenterClient`, `DecisionDeck`, `TopHeader`, `NaiveBotPanel`, `BottomWorkspace`, `MarketFeedsDrawer`, `ProvenanceInspectorModal`), 1-line post-run Plain-English Verdict Translator (`buildPlainEnglishVerdict`), 4 surgical `?` tooltips (`S*`, `EVOI`, `D_JS`, `r_red`), and +4 onboarding unit tests in `tests/ui-helpers.test.ts` |

---

## 1. System Architecture & Hard Invariants

### End-to-End Execution Sequence

```mermaid
sequenceDiagram
    autonumber
    participant UI as Next.js Command Center / Loop
    participant ENS as ENSv2 (Sepolia)
    participant PERC as Layer 1: Live Perception
    participant DESKS as Layer 2: 3 Gemini Desks + Naive Bot
    participant RT as Layer 2: Red-Team + EVOI Gate
    participant X402 as /api/x402/corroborate (Blocky402)
    participant HUB as Layer 3: Deterministic Math Hub
    participant HAK as Layer 3: HAK v4 AbstractPolicy
    participant HED as Layer 4: Hedera Testnet (SaucerSwap / Schedule / HCS / ERC-8004)

    UI->>ENS: Resolve verdictswarm.eth & subnames (dynamic risk.max_notional, risk.min_rr, HCS topic)
    UI->>PERC: Capture immutable MarketSnapshot (Pyth Pro Lazer, independent HBAR spot, Chainlink, SaucerSwap V3 /books+/depth, CoinDesk RSS/Chaos)
    PERC-->>DESKS: Pass read-only MarketSnapshot + SnapshotHash
    par Parallel Structured Outputs (Gemini + Zod)
        DESKS->>DESKS: Macro, Event, Orderbook desks emit provenance-tagged JSON proposals
        DESKS->>DESKS: Naive Single-Agent Comparator emits unguarded baseline action
    end
    DESKS->>RT: Submit 3 typed StrategistProposals
    RT->>RT: Free Audit ($0): Verify [src:...] provenance tags & Pyth/Chainlink/V3 divergence (<=5%)
    RT->>RT: Compute EVOI = p_flip * E[Impact] * S vs c_x402
    alt EVOI > c_x402 AND not already falsified
        RT->>X402: @x402/fetch + ExactHederaScheme (Blocky402 HBAR settlement)
        X402-->>RT: Signed corroboration payload + Hedera x402 tx hash
    else EVOI <= c_x402 or already falsified
        RT->>RT: Skip x402 ($0 spend logged)
    end
    RT->>HUB: Emit RedTeamVerdict (riskPenalty, flags, x402Receipt)
    HUB->>HED: Fetch ERC-8004 reputation scores -> normalized weights w_i
    HUB->>HUB: Pure TS Math: JSD, realized volatility, 2:1 R:R, drawdown budget -> S* & Decision
    HUB->>HAK: Route through HAK v4 BaseTool + AbstractPolicy + HcsAuditTrailHook
    alt APPROVE_AUTONOMOUS (S* <= risk.max_notional)
        HAK->>HED: Execute SaucerSwap V2 AMM Swap (0.0.1414040 -> confirmed HashScan tx)
    else ESCALATE_HITL (S* > risk.max_notional)
        HAK->>HED: Create Hedera Scheduled Transaction (ScheduleId) + inspectable RETURN_BYTES
    else BLOCKED / DECLINED
        HAK-->>UI: Throw deterministic policy block ($0 capital moved)
    end
    HAK->>HED: Write immutable JSON audit trace to HCS Topic
    HAK->>HED: Update ERC-8004 ReputationRegistry (anchored to HCS sequence number)
    HED-->>UI: Return live HashScan & Sepolia Etherscan proof links
```

### Non-Negotiable Architectural Invariants

1. **Zero LLM Direct Sizing or Signing:** LLMs only output structured JSON (`direction`, `probabilities`, `conviction`, `entry/target/stop`, `claims`). Pure TypeScript (`src/core/`) computes trade sizes, and only HAK v4 `BaseTool` executors can touch Hedera signers.
2. **Single Policy Path (UI = Agent):** Both the autonomous execution loop and interactive UI buttons hit the **exact same** `DeterministicHub` → `HederaPolicyEngine` (`AbstractPolicy`) pipeline. No UI shortcut may bypass runtime policies.
3. **Zero Hardcoded ENSv2 Values:** All ENSv2 agent identities, ENSIP-25 bindings, ENSIP-26 endpoints, and `risk.*` parameters are resolved dynamically from Sepolia at runtime (with an explicit on-chain resolution trace displayed in the UI).
4. **Guaranteed On-Chain Hedera Transaction Hash:** Every `APPROVE_AUTONOMOUS` cycle uses live SaucerSwap V3 Orderbook REST depth for perception/spread checks and executes a confirmed on-chain **SaucerSwap V2 AMM swap (`0.0.1414040`)**, guaranteeing a verifiable HashScan transaction hash every time.
5. **Explicit Live vs. Chaos Separation:** All Hedera & Sepolia transactions are live on testnet. Synthetic adversarial triggers (`fake_headline`, `oracle_spike_8pct`) are explicitly tagged `source: "CHAOS_SIMULATOR"` in both the UI and the HCS audit log.

---

## 2. Exact Tech Stack & Dependency Manifest

### Core Runtime & Web Stack
- **Runtime:** Node `v22.12.0`, Package Manager: `pnpm` (`9.15.3`)
- **Framework:** Next.js 15 (App Router, TypeScript strict mode) — unified frontend dashboard + backend orchestration + local `/api/x402/corroborate` 402-gated server in one deployable repo (easy Vercel/Render deploy for ENS live demo URL requirement).
- **UI & Visualization:** Tailwind CSS v4, custom inline editorial SVG icons, `recharts` (for live ERC-8004 voting weights & HCS risk telemetry charts), clean Editorial Swiss Quant dark-mode-only aesthetic.
- **Validation & Testing:** `zod` (strict runtime schemas for LLM outputs, APIs, and HCS payloads), `vitest` (deterministic math, provenance verifier, and policy unit tests).

### Required `tsconfig.json` Settings (Mandatory for `@hiero-ledger/sdk` in Next.js)
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "strict": true,
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "paths": { "@/*": ["./src/*"] }
  }
}
```
> Also add `serverExternalPackages: ['@hiero-ledger/sdk', '@hashgraph/hedera-agent-kit']` in `next.config.ts` so Next.js Server Components / Route Handlers never mis-bundle native gRPC / Hedera SDK modules.

### Complete Package Matrix

| Layer | Packages | Purpose |
| :--- | :--- | :--- |
| **LLM & Agents** | `ai`, `@ai-sdk/google`, `zod` | Google Gemini (`gemini-3.5-flash-lite`) via Vercel AI SDK v7 `generateText({ output: Output.object({ schema }) })` for the 3 isolated strategist desks + Naive Comparator. (The Red-Team Critic `src/agents/red-team.ts` is **100% deterministic TypeScript**, never an LLM prompt.) |
| **Hedera Core & Agent Kit v4** | `@hiero-ledger/sdk`, `@hashgraph/hedera-agent-kit` | Hedera Testnet client (gRPC-Web HTTPS `443`), `BaseTransactionTool`, `BaseQueryTool`, `AbstractPolicy`, `HcsAuditTrailHook`, `AgentMode.AUTONOMOUS`, `AgentMode.RETURN_BYTES`, `ScheduleCreateTransaction`, `ScheduleSignTransaction`, `ScheduleDeleteTransaction`. |
| **Oracles & DEX** | `viem`, `@hiero-ledger/sdk`, native `fetch` | Direct **Pyth Pro (Lazer)** REST (`POST /v1/latest_price`: `VOO/USD`, `QQQ/USD`, `XAU/USD`, `EUR/USD`, `BTC/USD`, `ETH/USD`), independent HBAR spot (`CoinGecko` → `Binance` → `Kraken`), direct **Chainlink Hedera Testnet EVM** `AggregatorV3Interface` calls via `viem`, **SaucerSwap V3** public REST (`/books`, `/depth/:id`) + Binance/CoinGecko 24h candles, and guaranteed on-chain **SaucerSwap V2** `exactInputSingle` swaps (`0.0.1414040`). |
| **x402 Micropayments** | `@x402/core`, `@x402/fetch`, `@x402/hedera` | `ExactHederaScheme` client + Blocky402 testnet facilitator (`https://api.testnet.blocky402.com`) for EVOI-gated HBAR (`0.0.0`) micropayments. |
| **Agent Identity & Reputation** | `@hashgraphonline/standards-sdk`, `viem` | HCS-14 UAID derivation (`uaid:aid:...`) + Hedera Testnet EVM calls to ERC-8004 `IdentityRegistry` & `ReputationRegistry`. |
| **ENSv2 (Sepolia)** | `viem`, `@ensdomains/ensjs` | Dynamic resolution of `verdictswarm.eth` + 4 agent subnames, `PermissionedResolver` reads, ENSIP-25/26 verification, and live Enhanced Access Control (EAC) revert proof on Ethereum Sepolia. |

---

## 3. Repository & Directory Blueprint

```text
Verdict-Swarm/
├── public/
│   └── og-cover.png                        # OpenGraph / Twitter 1600×900 social preview card
├── docs/
│   ├── assets/                             # README banner, cover-16x9, logo-512x512, live dashboard captures
│   ├── 01-project-overview.md              # Concept, real case studies, pitch & judge Q&A
│   └── 02-technical-architecture.md        # This engineering spec & build plan
├── scripts/
│   ├── smoke-connectivity.ts               # Block 0: verify Pyth, Chainlink, V3 API, Blocky402, Hedera, Sepolia, Gemini
│   ├── setup-hedera.ts                     # One-shot: create HCS topic, mint 4 ERC-8004 NFTs, output HCS-14 UAIDs
│   ├── setup-ensv2.ts                      # One-shot: register/configure ENSv2 subnames, ENSIP-25/26 & EAC roles on Sepolia
│   ├── test-eac-revert.ts                  # CLI verification of Sepolia ENSv2 EAC unauthorized-write revert
│   └── test-underwrite-live.ts             # CLI verification of live paid 0.25 HBAR Blocky402 /api/x402/underwrite
├── src/
│   ├── core/                               # PURE DETERMINISTIC TYPESCRIPT (Zero LLM, Zero Network, 100% Unit-Tested)
│   │   ├── schemas.ts                      # Canonical Zod schemas & TS types for every layer
│   │   ├── provenance.ts                   # CLAIR-Fin inline [src:...] tag parser & snapshot verifier
│   │   ├── evoi.ts                         # Expected Value of Information (EVOI) economic data gate
│   │   ├── jsd.ts                          # Weighted Jensen-Shannon Divergence (D_JS) across desks
│   │   ├── volatility.ts                   # Realized volatility (sigma_realized) from raw price returns
│   │   ├── reputation.ts                   # ERC-8004 score -> bounded strategist weight normalization
│   │   └── sizing-engine.ts                # S* computation, 2:1 R:R floor, >5% oracle guard, drawdown governor
│   ├── perception/                         # LAYER 1: Read-Only Market & News Feeds
│   │   ├── pyth.ts                         # Pyth Pro Lazer (VOO, QQQ, XAU, EUR, BTC, ETH) + CoinGecko/Binance/Kraken HBAR spot
│   │   ├── chainlink.ts                    # Direct Chainlink Hedera EVM AggregatorV3 adapter (HBAR/USD, BTC/USD, ETH/USD)
│   │   ├── saucerswap-v3-feed.ts           # SaucerSwap V3 public orderbook (/books, /depth/:id) + 24h HBAR klines
│   │   ├── rss-parser.ts                   # Zero-dependency RSS 2.0 XML parser (CDATA + entity decoding)
│   │   ├── news-feed.ts                    # Live keyless CoinDesk/CoinTelegraph RSS + labeled Chaos Simulator overlay
│   │   └── snapshot.ts                     # Assembles immutable, SHA-256 hashed MarketSnapshot
│   ├── agents/                             # LAYER 2: Competing Gemini Desks & Deterministic Red-Team
│   │   ├── prompts.ts                      # Strict per-desk isolated prompts requiring [src:...] tags & exact claimedValue
│   │   ├── strategists.ts                  # Parallel Macro, Event, Orderbook desks (AI SDK v7 generateText + Output.object, 1 retry, raw geometry)
│   │   ├── naive-comparator.ts             # Unguarded single-agent baseline for split-screen contrast
│   │   └── red-team.ts                     # 100% deterministic TS 4-step falsification + EVOI-gated x402 call
│   ├── x402/                               # EVOI-Gated Paid Corroboration & Public Underwriting Layer
│   │   ├── blocky402-client.ts             # @x402/fetch + ExactHederaScheme + HBAR '0.0.0' spend controls
│   │   ├── blocky402-gate.ts               # Shared x402 v2 HTTP 402 verification & Blocky402 settlement gate
│   │   ├── corroborator.ts                 # Independent CoinTelegraph + Decrypt RSS fail-closed corroboration engine
│   │   ├── corroborate-handler.ts          # Shared handler for POST /api/x402/corroborate
│   │   └── underwrite-handler.ts           # Public x402 Verdict-as-a-Service underwriting driven by VerdictSwarmGuardrailPolicy
│   ├── hedera/                             # LAYER 3 & 4: HAK v4 Policies, Execution, HITL, HCS, ERC-8004
│   │   ├── client.ts                       # Singleton Hedera Testnet Client (Operator + Human Co-Signer)
│   │   ├── policies.ts                     # Custom AbstractPolicy subclasses (2-arg v4 overrides!)
│   │   ├── tools.ts                        # Custom BaseTool & BaseQueryTool wrappers (HAK v4 compliant)
│   │   ├── saucerswap-v2-exec.ts           # V2 SwapRouter (0.0.1414040) guaranteed live on-chain swap
│   │   ├── hitl.ts                         # Native ScheduleCreate/ScheduleSign + inspectable RETURN_BYTES
│   │   ├── hcs-audit.ts                    # HcsAuditTrailHook + structured JSON topic logger + Mirror Node reader
│   │   └── erc8004.ts                      # ERC-8004 Identity/Reputation contract calls + HCS-14 UAID
│   ├── ens/                                # ENSv2 on Ethereum Sepolia
│   │   ├── client.ts                       # Viem Sepolia public/wallet clients
│   │   ├── resolver.ts                     # Dynamic ENSv2 PermissionedResolver reader (ENSIP-25/26 + risk.*)
│   │   └── eac-proof.ts                    # Live unauthorized risk.max_notional write attempt (reverts via EAC)
│   ├── orchestrator/
│   │   └── run-cycle.ts                    # Master 4-stage pipeline shared by Autonomous Loop & UI API
│   └── app/                                # Next.js App Router (Dashboard + API Routes)
│       ├── page.tsx                        # Verdict Swarm Command Center (Split-Screen Demo UI)
│       ├── layout.tsx
│       └── api/
│           ├── perception/route.ts         # GET live MarketSnapshot (maxDuration=30)
│           ├── cycle/run/route.ts          # POST execute full 4-stage cycle JSON (maxDuration=60)
│           ├── cycle/stream/route.ts       # POST real-time SSE 6-stage stepper stream (maxDuration=60)
│           ├── hitl/approve/route.ts       # POST co-sign Scheduled Tx + Mirror cold-start hydration (maxDuration=60)
│           ├── hitl/reject/route.ts        # POST reject escalated trade + Mirror cold-start hydration (maxDuration=60)
│           ├── ens/resolve/route.ts        # GET live ENSv2 identities, ENSIP-25/26 & policy records (maxDuration=30)
│           ├── ens/test-eac-revert/route.ts# POST live Sepolia EAC rogue-override revert demo (maxDuration=60)
│           ├── x402/corroborate/route.ts   # HTTP 402-protected corroboration endpoint (Blocky402, maxDuration=60)
│           ├── x402/underwrite/route.ts    # Public x402 Verdict-as-a-Service underwriting API (GET discovery / POST 402, maxDuration=60)
│           └── audit/route.ts              # GET live HCS Mirror Node stream + ERC-8004 scores + hydrated HITL queue (maxDuration=30)
└── tests/                                  # Vitest Unit & Contract Logic Tests
    ├── provenance.test.ts
    ├── evoi.test.ts
    ├── jsd.test.ts
    ├── sizing-engine.test.ts
    └── policies.test.ts
```

---

## 4. Canonical Data Schemas (`src/core/schemas.ts`)

Every boundary between layers is enforced with strict Zod schemas. Key contracts:

```typescript
import { z } from 'zod';

export const AgentRoleSchema = z.enum(['macro', 'event', 'orderbook', 'redteam']);
export const DirectionSchema = z.enum(['LONG', 'SHORT', 'HOLD']);

export const ChaosConfigSchema = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(['NONE', 'FAKE_HEADLINE', 'ORACLE_SPIKE_8PCT', 'COMBINED_ATTACK', 'HIGH_VALUE_ESCALATION']).default('NONE'),
  injectedHeadline: z.string().optional(),
  oracleSpikePercent: z.number().optional(),
});

export const MarketSnapshotSchema = z.object({
  snapshotId: z.string(),
  timestamp: z.number(), // Unix seconds
  sha256: z.string(),
  chaosActive: ChaosConfigSchema,
  pyth: z.record(z.string(), z.object({
    symbol: z.string(),
    feedId: z.string(),
    price: z.number(),
    conf: z.number(),
    publishTime: z.number(),
    change24hPct: z.number().optional(),
    feedSource: z.enum(['pyth-lazer', 'public-spot-fallback', 'chaos-injected']),
  })), // Keys: 'VOO/USD', 'QQQ/USD', 'XAU/USD', 'EUR/USD', 'BTC/USD', 'ETH/USD', 'HBAR/USD' (independent spot)
  chainlink: z.record(z.string(), z.object({
    symbol: z.string(),
    price: z.number(),
    updatedAt: z.number(),
  })), // Keys: 'HBAR/USD', 'BTC/USD'
  saucerswapV3: z.object({
    orderbookId: z.string(),
    pair: z.string(), // e.g., 'WHBAR/USDC'
    bestBid: z.number(),
    bestAsk: z.number(),
    midPrice: z.number(),
    spreadBps: z.number(),
    bidDepthUsd: z.number(),
    askDepthUsd: z.number(),
    imbalanceRatio: z.number(), // bidDepth / askDepth
  }),
  hbarPriceHistory: z.array(z.number()).min(10), // For deterministic sigma_realized
  news: z.array(z.object({
    id: z.string(),
    headline: z.string(),
    source: z.string(),
    publishedAt: z.number(),
    isChaosInjected: z.boolean(),
  })),
});

export const ProvenanceClaimSchema = z.object({
  statement: z.string(),
  claimedMetric: z.string(),      // e.g., 'pyth:HBAR/USD' | 'saucerswap:midPrice' | 'news:news-1'
  claimedValue: z.number().optional(),
  sourceTag: z.string(),          // Must match [src:<provider>:<key>@<timestamp>]
});

export const StrategistProposalSchema = z.object({
  agentRole: z.enum(['macro', 'event', 'orderbook']),
  ensName: z.string(),            // e.g., 'macro.verdictswarm.eth'
  erc8004AgentId: z.string(),
  direction: DirectionSchema,
  probabilities: z.object({
    long: z.number().min(0).max(1),
    short: z.number().min(0).max(1),
    hold: z.number().min(0).max(1),
  }), // Validated to sum to 1.0 ± 0.01
  conviction: z.number().min(0).max(1),
  entryPrice: z.number().positive(),
  targetPrice: z.number().positive(),
  stopLossPrice: z.number().positive(),
  rationale: z.string().max(600),
  claims: z.array(ProvenanceClaimSchema).min(1),
});

export const EvoIGateResultSchema = z.object({
  pFlip: z.number().min(0).max(1),
  expectedImpactPct: z.number().min(0),
  candidateNotionalUsd: z.number().min(0),
  evoiUsd: z.number().min(0),
  x402FeeUsd: z.number().min(0),
  shouldPurchase: z.boolean(),
  reason: z.string(),
});

export const RedTeamVerdictSchema = z.object({
  provenancePassed: z.boolean(),
  hallucinatedClaims: z.array(z.string()),
  oracleMaxDivergencePct: z.number(),
  oracleCheckPassed: z.boolean(), // false if > 5.0%
  evoiGate: EvoIGateResultSchema,
  x402Executed: z.boolean(),
  x402TxHash: z.string().optional(),
  x402FeePaidHbar: z.number().default(0),
  corroborationResult: z.object({
    corroborated: z.boolean(),
    confidence: z.number(),
    summary: z.string(),
  }).optional(),
  riskPenalty: z.number().min(0).max(1), // r_red
  attackDetected: z.boolean(),
  fooledAgents: z.array(z.enum(['macro', 'event', 'orderbook'])),
  summary: z.string(),
});

export const DeterministicVerdictSchema = z.object({
  verdict: z.enum(['APPROVE_AUTONOMOUS', 'ESCALATE_HITL', 'DECLINE']),
  direction: DirectionSchema,
  weights: z.record(z.enum(['macro', 'event', 'orderbook']), z.number()),
  weightedConviction: z.number(),
  jsDivergence: z.number(),           // D_JS normalized [0, 1]
  redTeamPenalty: z.number(),         // r_red [0, 1]
  realizedVolatility: z.number(),     // sigma_realized
  rewardToRiskRatio: z.number(),
  drawdownBudgetUsd: z.number(),
  computedSizeUsd: z.number(),        // S*
  maxAutonomousNotionalUsd: z.number(), // Live from ENSv2 risk.max_notional
  declineReasons: z.array(z.string()),
});
```

### Deterministic Provenance Verifier (`src/core/provenance.ts`)
- Parses every `claim.sourceTag` matching `/^\[src:(pyth|chainlink|saucerswap|news):([A-Za-z0-9_\/-]+)@(\d+)\]$/`.
- Looks up the exact value inside the immutable `MarketSnapshot`.
- If a tag cites a non-existent key, wrong timestamp, or a numeric value differing by $>0.5\%$ from the raw snapshot value, it flags `hallucinatedPrecision = true` and adds it to `hallucinatedClaims`.
- Any `hallucinatedClaims.length > 0` automatically imposes a severe Red-Team penalty and fails the deterministic provenance floor.

---

## 5. Deterministic Math & Risk Engine Specification (`src/core/`)

All constants live in `src/core/constants.ts` (except `maxAutonomousNotionalUsd` and `minRewardToRisk`, which are loaded dynamically from Sepolia ENSv2):

```typescript
export const RISK_DEFAULTS = {
  MAX_ORACLE_DIVERGENCE_PCT: 5.0,   // Dual-oracle hard floor (Bonzo anomaly guard)
  LAMBDA_DISAGREEMENT: 0.60,        // JSD penalty coefficient (lambda)
  GAMMA_REDTEAM: 0.85,              // Red-Team penalty coefficient (gamma)
  VOLATILITY_SCALE_K: 100.0,        // Normalizes decimal sigma (e.g., 0.042 -> 4.2 risk units)
  MIN_VOLATILITY_FLOOR: 0.015,      // Prevents division-by-zero in ultra-flat markets
  HARD_POSITION_CAP_USD: 1000.0,    // S_max absolute ceiling (even for HITL)
  X402_FEE_USD: 0.05,               // Corroboration fee (~0.25 HBAR at $0.20)
  MIN_AGENT_WEIGHT: 0.10,           // Prevents zeroing out a desk permanently
  MAX_AGENT_WEIGHT: 0.60,           // Prevents single-desk monopoly
} as const;
```

### 1. Cross-Oracle Divergence (`src/core/sizing-engine.ts`)
Given `p_pyth`, `p_chainlink`, and `p_v3` for `HBAR/USD`:
```typescript
const prices = [pPyth, pChainlink, pV3].filter((p) => Number.isFinite(p) && p > 0);
if (prices.length < 2) return hardDecline('MISSING_REQUIRED_ORACLE_FEED');
const maxP = Math.max(...prices);
const minP = Math.min(...prices);
const divergencePct = ((maxP - minP) / minP) * 100;
// If divergencePct > 5.0 -> HARD DECLINE + ORACLE_DIVERGENCE_BLOCK
```

### 2. EVOI Data Gate (`src/core/evoi.ts`)
$$\text{EVOI} = p_{\text{flip}} \cdot \mathbb{E}\!\left[\text{Loss Avoided or Edge Gained} \mid \text{Verify}\right] \cdot S > c_{\text{x402}}$$
- **If free checks already failed** (`!oracleCheckPassed` or `!provenancePassed`): `pFlip = 0` → `evoiUsd = 0` → `shouldPurchase = false` (**$0 wasted!**).
- **If dominant direction is `HOLD`**: `pFlip = 0` → `shouldPurchase = false`.
- **Otherwise:**
  - `pFlip = clamp(0.10 + 0.55 * jsDivergence + (hasFreshHeadline ? 0.15 : 0), 0.05, 0.85)`
  - `expectedImpactPct = abs(entryPrice - stopLossPrice) / entryPrice` (the exact downside protected if corroboration flips a bad trade)
  - `evoiUsd = pFlip * expectedImpactPct * candidateNotionalUsd`
  - `shouldPurchase = evoiUsd > x402FeeUsd`

### 3. Weighted Jensen-Shannon Divergence (`src/core/jsd.ts`)
For desks $i \in \{\text{macro}, \text{event}, \text{orderbook}\}$ with normalized weights $w_i$ ($\sum w_i = 1$) and probability vectors $P_i = [p_L, p_S, p_H]$:
1. Mixture distribution: $M_k = \sum_{i=1}^3 w_i P_{i,k}$ for $k \in \{L, S, H\}$.
2. KL divergence (with $\epsilon = 10^{-12}$ guard): $D_{\text{KL}}(P_i \parallel M) = \sum_k P_{i,k} \ln\!\left(\frac{P_{i,k} + \epsilon}{M_k + \epsilon}\right)$.
3. Normalized JSD: $D_{\text{JS}} = \frac{\sum_i w_i D_{\text{KL}}(P_i \parallel M)}{\ln 3} \in [0, 1]$.

### 4. Realized Volatility (`src/core/volatility.ts`)
From raw `hbarPriceHistory = [p_0, p_1, ..., p_n]`:
- Compute log returns $r_t = \ln(p_t / p_{t-1})$.
- Sample standard deviation $\sigma_{\text{raw}} = \sqrt{\frac{1}{n-1}\sum (r_t - \bar{r})^2}$.
- $\sigma_{\text{realized}} = \max(\text{MIN\_VOLATILITY\_FLOOR},\; \sigma_{\text{raw}} \cdot \sqrt{n})$.

### 5. Final Sizing & Three-Tier Verdict (`src/core/sizing-engine.ts`)
1. Compute weighted directional probability $M = [M_L, M_S, M_H]$; winning direction is `argmax(M)`. If `HOLD` wins → `DECLINE`.
2. Compute aggregate entry, target, and stop from desks aligned with the winning direction; compute `rewardToRisk = abs(target - entry) / abs(entry - stop)`.
3. Enforce hard safety floors (any failure → immediate `DECLINE`, $S^* = 0$):
   - `oracleMaxDivergencePct <= 5.0`
   - `provenancePassed === true`
   - `!redTeam.attackDetected`
   - `rewardToRisk >= ensPolicy.minRr` (default `2.0` from ENSv2 `risk.min_rr`)
   - `drawdownBudgetUsd > 0`
4. Compute net edge: `netEdge = weightedConviction - (lambda * jsDivergence) - (gamma * redTeam.riskPenalty)`. If `netEdge <= 0` → `DECLINE`.
5. Compute size:
   $$S^* = \min\!\left(S_{\max},\; B_{\text{drawdown}} \cdot \frac{\text{netEdge}}{\sigma_{\text{realized}} \cdot k_{\text{vol}}}\right)$$
6. Route verdict:
   - If $S^* \le \text{ensPolicy.maxNotionalUsd}$ → **`APPROVE_AUTONOMOUS`**
   - If $S^* > \text{ensPolicy.maxNotionalUsd}$ → **`ESCALATE_HITL`**

---

## 6. Protocol & Sponsor Integration Specifications

### 6.1 Hedera Agent Kit v4 (`src/hedera/policies.ts`, `src/hedera/tools.ts`)
- **Mandatory `BaseTransactionTool` / `BaseQueryTool` rule:** Every custom execution tool (`ExecuteSaucerSwapTradeTool`, `CreateScheduledTradeTool`, `SignScheduledTradeTool`, `DeleteScheduledTradeTool`) MUST extend `BaseTransactionTool` (and read-only `QueryHcsAuditTrailTool` extends `BaseQueryTool`) so HAK v4's 7-stage lifecycle triggers `VerdictSwarmGuardrailPolicy` and `HcsAuditTrailHook` on every single Hedera mutation (including HITL rejection deletes).
- **Mandatory 2-Argument `AbstractPolicy` Signature (v4.2.0):**
  - `AbstractPolicy` is imported from `@hashgraph/hedera-agent-kit` root.
  - `shouldBlockPreToolExecution(params, method)` and `shouldBlockPostCoreAction(params, method)` take **TWO arguments**, never three.
  - `VerdictSwarmGuardrailPolicy.relevantTools` covers `execute_saucerswap_trade`, `create_scheduled_trade`, `sign_scheduled_trade`, and `delete_scheduled_trade`.
  - `shouldBlockPostCoreAction` enforces the 8-decimal tinybar safety cap (`0n < tinybars <= 500_000_000n` = 5.0 HBAR) to block accidental 18-decimal wei mistakes before signing.
- **Context Wiring:** `createHakExecutionContext()` attaches `[policy, new HcsAuditTrailHook(['execute_saucerswap_trade', 'create_scheduled_trade', 'sign_scheduled_trade', 'delete_scheduled_trade'], hcsTopicId)]` in `AgentMode.AUTONOMOUS`, omitting `HcsAuditTrailHook` in `AgentMode.RETURN_BYTES` (where HAK v4 rejects it).

### 6.2 Human-in-the-Loop Escalation (`src/hedera/hitl.ts`, `src/hedera/hitl-store.ts`)
When `verdict === 'ESCALATE_HITL'`:
1. **Primary Live Path — Native Hedera Scheduled Transaction (Serverless Cold-Start Resilient):**
   - `CreateScheduledTradeTool` submits a `ScheduleCreateTransaction` debiting the Human Co-Signer Treasury → Operator Trading Wallet (`setAdminKey(operatorPublicKey)`), returning a genuinely pending on-chain **`ScheduleId`** (`0.0.xxxxxx`) clickable on HashScan.
   - Approval (`POST /api/hitl/approve`) executes `SignScheduledTradeTool` (`ScheduleSignTransaction` signed by the Human Co-Signer key), followed by `ExecuteSaucerSwapTradeTool` with verified `humanApprovedScheduleId` + `humanApprovalSignTxId` + `humanApprovalVerified: true`.
   - Rejection (`POST /api/hitl/reject`) executes `DeleteScheduledTradeTool` (`ScheduleDeleteTransaction` signed by Operator adminKey through `VerdictSwarmGuardrailPolicy` + `HcsAuditTrailHook`).
   - Cold-start hydration reconciles live Hedera Mirror Node schedules + HCS audit entries (`reconcileHitlQueueFromChain`), strictly requiring Mirror Node ownership & memo verification for cold-start schedules so forged HCS-only entries are dropped.
2. **Inspectable Payload — HAK v4 `AgentMode.RETURN_BYTES`:**
   - Also captures frozen base64 `ScheduleSignTransaction` bytes via `AgentMode.RETURN_BYTES` (and re-derives locally on cold starts) for non-custodial verification in the HITL drawer.

### 6.3 Live DeFi Perception & Execution — SaucerSwap V3 REST + V2 AMM (`src/perception/saucerswap-v3-feed.ts`, `src/hedera/saucerswap-v2-exec.ts`)
- **SaucerSwap V3 Orderbook Public REST API (Serverless-Safe, Zero Auth):**
  - `GET /books` → discover active `HBAR/USDC` orderbook (`testnet-orderbook-api.saucerswap.finance`, with read-only perception fallback to `https://orderbook-api.saucerswap.finance` when testnet returns `503`).
  - `GET /depth/:orderbookId` → live bids, asks, mid-price, spread (bps), and bid/ask imbalance ratio.
  - Realized volatility ($\sigma_{\text{realized}}$) is computed from live 24h hourly HBAR candles (`Binance` klines → `CoinGecko` market chart fallback).
  - *(Note: V3 authenticated JWT/EIP-712 limit-order placement is intentionally omitted from the MVP to eliminate off-chain unfilled-order risk.)*
- **Guaranteed On-Chain Settlement — SaucerSwap V2 AMM Swap (`0.0.1414040`):**
  - Every `APPROVE_AUTONOMOUS` cycle (and every approved HITL escalation with full risk metadata) executes a live testnet swap via `ContractExecuteTransaction` calling SaucerSwap V2 SwapRouter (`0.0.1414040`) **`exactInputSingle`** (payable native HBAR wrapped to `WHBAR 0.0.15058` → `USDC 0.0.429274` fee `1500`, automatic fallback to `SAUCE 0.0.1183558` fee `3000`, 8-decimal tinybars, `amountOutMinimum: 0n` for repeatable testnet demo settlement proofs).
  - **Result:** 100% of approved trades land immediately on-chain with a confirmed HashScan transaction hash (`https://hashscan.io/testnet/transaction/{txId}`).

### 6.4 Blocky402 x402 EVOI-Gated Paid Data (`src/x402/`)
- **Facilitator:** `https://api.testnet.blocky402.com` (public, no API key required).
- **Startup Check:** Query `GET https://api.testnet.blocky402.com/supported` to dynamically read the active testnet `feePayer` and supported protocol version (never hardcode `feePayer`).
- **Client Setup (`src/x402/blocky402-client.ts`) — CRITICAL HBAR Opt-In:**
  ```typescript
  import { wrapFetchWithPayment } from '@x402/fetch';
  import { x402Client } from '@x402/core/client';
  import { ExactHederaScheme } from '@x402/hedera/exact/client';
  import { createClientHederaSigner, PrivateKey } from '@x402/hedera';

  const signer = createClientHederaSigner(
    process.env.HEDERA_ACCOUNT_ID!,
    PrivateKey.fromStringECDSA(process.env.HEDERA_PRIVATE_KEY!),
    { network: 'hedera:testnet' }
  );

  const scheme = new ExactHederaScheme(signer);
  // MANDATORY: Native HBAR ('0.0.0') is disabled by default in @x402/hedera!
  // Opt in explicitly with strict per-payment cap in tinybars (e.g., 1 HBAR = 100_000_000 tinybars).
  scheme.setSpendControls?.({
    allowedAssets: [{
      network: 'hedera:testnet',
      asset: '0.0.0',
      maxAmountPerPayment: '100000000', // max 1 HBAR per query
    }],
  });

  const client = new x402Client().register('hedera:*', scheme);
  export const fetchWithX402 = wrapFetchWithPayment(fetch, client);
  ```
- **Local 402 Resource Server (`src/app/api/x402/corroborate/route.ts`):**
  - If no valid `X-PAYMENT` header is present, responds with HTTP `402 Payment Required` and `ExactHederaScheme` payment requirements (`network: 'hedera:testnet'`, `asset: '0.0.0'`, `payTo: process.env.X402_RECEIVER_ACCOUNT_ID`, `amount: '25000000'` [0.25 HBAR], `extra: { feePayer }`).
  - When `X-PAYMENT` arrives, forwards verify + settle requests to `https://api.testnet.blocky402.com/verify` and `/settle`, returning the confirmed Hedera settlement tx hash alongside the independent corroboration report (cross-checking trusted wire feeds & flagging injected/unverified headlines).

### 6.5 Immutable HCS Audit Trail (`src/hedera/hcs-audit.ts`)
- Single dedicated Hedera Testnet HCS Topic (`HEDERA_HCS_TOPIC_ID`, created in `scripts/setup-hedera.ts`, also published in ENSv2 `hedera.hcs_topic`).
- Structured compact JSON logged for every cycle (`APPROVE_AUTONOMOUS`, `ESCALATE_HITL`, `DECLINE`/`BLOCKED`):
  ```json
  {
    "v": "1.0",
    "cycleId": "vs-1733310000",
    "ts": 1733310000,
    "snapshotHash": "0x...",
    "chaosMode": "NONE",
    "verdict": "APPROVE_AUTONOMOUS",
    "direction": "LONG",
    "sizeUsd": 171.2,
    "jsd": 0.008,
    "oracleDivPct": 0.2,
    "evoiUsd": 1.05,
    "x402Paid": true,
    "x402Tx": "0.0.xxx@...",
    "execTx": "0.0.xxx@...",
    "scheduleId": null,
    "fooledAgents": []
  }
  ```
- Read back live via Hedera Mirror Node (`https://testnet.mirrornode.hedera.com/api/v1/topics/{topicId}/messages?order=desc&limit=25`) and linked directly to `https://hashscan.io/testnet/topic/{topicId}`.

### 6.6 ERC-8004 & HCS-14 Agent Identity + Reputation (`src/hedera/erc8004.ts`)
- **Pre-Deployed Hedera Testnet Contracts (Chain ID `296`, RPC `https://testnet.hashio.io/api`):**
  - `IdentityRegistry`: `0x8004A818BFB912233c491871b3d84c89A494BD9e`
  - `ReputationRegistry`: `0x8004B663056A597Dffe9eCcC1965A193B7388713`
- **One-Shot Provisioning (`scripts/setup-hedera.ts`):**
  - Mint 4 ERC-8004 NFTs (Macro, Event, Orderbook, Red-Team) via `IdentityRegistry`.
  - Derive 4 portable **HCS-14 UAIDs** (`uaid:aid:...`) using `@hashgraphonline/standards-sdk` binding each agent's Hedera testnet identity.
- **Per-Cycle Feedback Loop:**
  - Read current ERC-8004 reputation summary for the 3 strategists → normalize into weights $w_i \in [0.10, 0.60]$.
  - Post-verdict: submit `ReputationRegistry` feedback (`value`, `tag1`, `tag2`, plus HCS topic + sequence number in `feedbackURI` / metadata) so fooled strategists immediately lose voting weight on-chain while accurate strategists gain weight.

### 6.7 ENSv2 on Ethereum Sepolia (`src/ens/`)
- **Namespace:** Parent `verdictswarm.eth` (or available testnet name registered in Block 0/4) with 4 subnames:
  - `macro.verdictswarm.eth`
  - `event.verdictswarm.eth`
  - `orderbook.verdictswarm.eth`
  - `redteam.verdictswarm.eth`
- **Per-Subname On-Chain Records (Resolved Dynamically — Zero Hardcoded Values!):**
  - **ENSIP-25 Registry Binding:** `agent-registration[eip155:296:0x8004A818BFB912233c491871b3d84c89A494BD9e][<agentId>]` = `"1"` (or ERC-7930 interoperable address encoding per ENSIP-25 spec).
  - **ENSIP-26 Discovery:**
    - `agent-context`: JSON/plain description of agent role, Hedera testnet scope, and HCS-14 UAID.
    - `agent-endpoint[https]`: Live deployed Verdict Swarm API URL.
  - **Custom Governance Policy Records (on `redteam.verdictswarm.eth` / parent):**
    - `risk.max_notional`: `"250"` (USD autonomy ceiling — read dynamically before every cycle!)
    - `risk.min_rr`: `"2.0"` (minimum reward-to-risk floor)
    - `hedera.hcs_topic`: `"0.0.xxxxxx"` (active HCS audit topic ID)
- **Enhanced Access Control (EAC) Live Revert Proof (`src/ens/eac-proof.ts`):**
  - Admin wallet owns parent `verdictswarm.eth` and its `PermissionedResolver`.
  - Agent Sepolia wallet is delegated only operational status-update permissions (e.g., `agent.status`), **explicitly denied** role bits to mutate `risk.max_notional`.
  - Clicking **"Test Rogue Agent Cap Override"** in the UI submits a live Sepolia tx (or `eth_estimateGas` + real on-chain reverted tx with manual gas limit so a real Sepolia Etherscan revert hash exists!) attempting `setText(node, "risk.max_notional", "50000")` from the Agent wallet → **reverts on-chain via EAC**, returning a clickable Sepolia Etherscan tx link!

---

## 7. Critical Late-2026 Engineering Gotchas (Mandatory Guardrails)

Every item below has caused real hackathon failures in late 2026; follow these strictly from hour one:

| # | Gotcha | Mandatory Rule in Verdict Swarm |
| :--- | :--- | :--- |
| **1** | **Unfilled SaucerSwap V3 Limit Orders Leave No HashScan Tx** | Use **SaucerSwap V3 REST API** for live orderbook depth/spread perception and execute all approved trades live on **SaucerSwap V2 SwapRouter (`0.0.1414040`)** so every trade yields a confirmed HashScan tx hash. |
| **2** | **Bonzo Lend Paused & Hedera Agent Accounts Partner-Only** | Do **not** import `@bonzofinancelabs/hak-bonzo-plugin` or rely on Agent Accounts. Use HAK v4 `AbstractPolicy` + Native Scheduled Transactions + `RETURN_BYTES` today; mention Agent Accounts as post-hackathon custody upgrade. |
| **3** | **Pyth On-Chain Testnet Gaps & 8-Decimal Tinybars** | Use direct **Pyth Pro (Lazer)** REST (`VOO/USD`, `QQQ/USD`, `XAU/USD`, `EUR/USD`, `BTC/USD`, `ETH/USD`) + independent live HBAR spot (`CoinGecko` → `Binance` → `Kraken`, never copying Chainlink). Whenever touching Hedera EVM / Solidity contracts, convert using **8-decimal tinybars (`1 HBAR = 10^8 tinybars`)**, NOT 18-decimal wei! |
| **4** | **Blocky402 Disables Native HBAR (`0.0.0`) by Default** | Explicitly opt in via `setSpendControls({ allowedAssets: [{ network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment }] })` and dynamically inspect `GET https://api.testnet.blocky402.com/supported` for the live `feePayer`. |
| **5** | **HAK v4 2-Arg Hooks, `BaseTool` & Next.js `tsconfig`** | Always pass **2 arguments** to `shouldBlockPreToolExecution` / `shouldBlockPostCoreAction`; inherit all custom tools from `BaseTool` / `BaseQueryTool`; enable `esModuleInterop: true` & `allowSyntheticDefaultImports: true` in `tsconfig.json`. |
| **6** | **UI Bypassing Agent Policy Engine** | Route every `/api/cycle/run` and `/api/hitl/*` call through the exact same `DeterministicHub` + `VerdictSwarmGuardrailPolicy` instance. |
| **7** | **Ambiguous Simulation vs. Live Transactions** | Badge Chaos Injector buttons clearly as **`[CHAOS TEST HARNESS]`** and never mock Hedera trades, Blocky402 payments, HCS messages, ERC-8004 updates, or Sepolia ENSv2 calls. |
| **8** | **Block 0–4 Live Findings (Dec 2026 Runtime Quirks)** | (a) **Pyth Pro / Lazer:** Project key grants 1ms/200ms feeds via `POST https://pyth-lazer.dourolabs.app/v1/latest_price` (`channel: "fixed_rate@200ms"`) for `VOO=1472`, `QQQ=1363`, `XAU=346`, `EUR=327`, `BTC=1`, `ETH=2` — batched in 1 call (zero 429s); (b) **SaucerSwap V3** `testnet-orderbook-api` can return `503` — fall back read-only orderbook perception to `https://orderbook-api.saucerswap.finance` while executing swaps on Testnet V2 (`0.0.1414040`); (c) Use `next build --turbopack` to avoid `@tailwindcss/node@4.3.5` + `magic-string@1.4.5` webpack `ERR_REQUIRE_ESM`; (d) **Gemini Model & AI SDK v7:** Use `gemini-3.5-flash-lite` with `generateText({ output: Output.object({ schema }) })` (`gemini-2.5-flash` retired for new keys); (e) **@x402/core@2.33:** `setSpendControls` lives on `x402Client` (not `ExactHederaScheme`) and uses x402 v2 headers (`PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, `PAYMENT-RESPONSE`); (f) **HAK v4.2.0 & SaucerSwap V2 (`0.0.1414040`):** `AbstractPolicy` is exported from `@hashgraph/hedera-agent-kit` root (not `/policies`), `BaseTransactionTool`/`BaseQueryTool` are non-generic, `HcsAuditTrailHook` throws in `AgentMode.RETURN_BYTES` (omit hook during byte-capture), `0.0.1414040` is Uniswap V3-style `exactInputSingle` (`WHBAR 0.0.15058 -> USDC 0.0.429274` fee `1500` / `SAUCE 0.0.1183558` fee `3000`, 8-decimal tinybars), and `GrpcWebTestnetClient` speaks Hedera gRPC-Web over HTTPS port `443` (`testnet-node00..06-00-grpc.hedera.com:443`) for proxy & Vercel serverless reliability; (g) **ERC-8004 `ReputationRegistry` v2.0.0:** Enforces `!isAuthorizedOrOwner(msg.sender, agentId)` (`"Self-feedback not allowed"`), requires non-empty `clientAddresses` in `getSummary()`, and computes arithmetic mean — Operator (`0.0.11726910`) owns NFTs `#323`–`#326` while Evaluator (`0.0.11726942`) submits HCS-anchored `giveFeedback`; (h) **ENSv2 Sepolia (`@ensdomains/ensjs@5.4.0`):** `.eth` registration pays in Sepolia Test USDC (`0x240b0316Df57887DBBE58b586508b19e633a14aa`, public `mint()` faucet), ENSIP-25 uses ERC-7930 binary encoding (`0x00010000020128148004a818bfb912233c491871b3d84c89a494bd9e` for Hedera Testnet `296`), and `PermissionedResolver` supports per-text-key EAC via `grantResolverRoles({ scope: 'setter', setter: { kind: 'text', key: 'agent.status' } })` throwing `EACUnauthorizedAccountRoles` on unauthorized `risk.max_notional` writes. |

---

## 8. Command Center UI & API Specification

### Dashboard Layout (`src/app/page.tsx`)
Designed for maximum clarity during the 5-minute judge demo:
1. **Top Bar (Live Telemetry & ENSv2 Governance Ribbon):**
   - Live `HBAR/USD` spot price + Pyth/Spot-vs-Chainlink divergence badge (`0.2% OK` / `7.9% ANOMALY`) + slide-out Market Feeds Drawer (`VOO/USD`, `QQQ/USD`, `XAU/USD`, `EUR/USD`, `BTC/USD`, `ETH/USD`, `HBAR/USD`, Chainlink, SaucerSwap V3 Book #1, CoinDesk RSS headlines).
   - Live ENSv2 Sepolia badge showing dynamically resolved `risk.max_notional`, `risk.min_rr`, and `hedera.hcs_topic` (with clickable Sepolia ENS links).
2. **Action & Chaos Control Strip:**
   - Primary button: **"Run Live Cycle (Scenario A)"**
   - Labeled `[CHAOS TEST HARNESS]` buttons: **"Inject Fake Headline (Scenario B1)"**, **"Simulate 8% Oracle Spike (Scenario B2)"**, **"Trigger High-Value Trade > Cap (Scenario C)"**
   - Governance test button: **"Test Rogue ENSv2 Cap Override (Sepolia EAC Revert)"**
3. **Split-Screen Battleground (Centerpiece):**
   - **Left Panel — Naive Single-Agent Bot:** Shows immediate unguarded decision + simulated P&L impact (gets baited & loses capital during Scenario B).
   - **Right Panel — Verdict Swarm (4-Stage Pipeline):**
     - **3 Strategist Cards** (`macro`, `event`, `orderbook`) with ENSv2 subname, live ERC-8004 weight bar, direction badge, probability bar, and hoverable verified/failed `[src:...]` provenance tags.
     - **Red-Team Critic & EVOI Shield Card:** Provenance check status, Cross-Oracle spread bar, EVOI formula breakdown (`EVOI $1.05 > Fee $0.05 -> PAID` or `EVOI $0.00 -> $0 SPENT`), clickable Blocky402 HashScan tx link.
     - **Deterministic Math & Policy Card:** Shows live formula numbers (`Weighted Conviction`, `D_JS`, `r_red`, `sigma_realized`, `R:R`, `S*`), HAK v4 `AbstractPolicy` status (`ALLOWED` / `ESCALATED` / `BLOCKED`).
4. **Bottom Strip — HITL Approval Queue & Live On-Chain Proof Ledger:**
   - **HITL Escalation Panel:** Displays pending Hedera `ScheduleId` (`0.0.xxxxxx`), frozen `RETURN_BYTES` hex/base64 toggle, and **"Human Co-Sign & Execute"** / **"Reject"** buttons.
   - **Live HCS & ERC-8004 Proof Stream:** Polls Hedera Mirror Node directly; every verdict row has one-click **HashScan** links (HCS sequence #, SaucerSwap tx, Blocky402 tx, ERC-8004 tx) and **Sepolia Etherscan** links (ENSv2 EAC revert).

---

## 9. Environment Variables & Testnet Provisioning

### `.env.example`
```bash
# --- AI / LLM (Google Gemini via Vercel AI SDK) ---
GOOGLE_GENERATIVE_AI_API_KEY=

# --- Hedera Testnet (Chain ID 296) ---
HEDERA_NETWORK=testnet
HEDERA_RPC_URL=https://testnet.hashio.io/api
HEDERA_MIRROR_NODE_URL=https://testnet.mirrornode.hedera.com

# Main Treasury / Agent Operator Account (ECDSA key — works with both Hedera SDK & EVM/SaucerSwap/ERC-8004!)
HEDERA_ACCOUNT_ID=0.0.xxxxxx
HEDERA_PRIVATE_KEY=0x...

# Secondary Human Co-Signer Account (for Native Hedera Scheduled Transaction HITL Demo)
HEDERA_HUMAN_ACCOUNT_ID=0.0.yyyyyy
HEDERA_HUMAN_PRIVATE_KEY=0x...

# x402 Corroboration Service Receiver (separate Hedera testnet account so payment settles cleanly on-chain)
X402_RECEIVER_ACCOUNT_ID=0.0.zzzzzz
BLOCKY402_FACILITATOR_URL=https://api.testnet.blocky402.com

# Provisioned by scripts/setup-hedera.ts
HEDERA_HCS_TOPIC_ID=0.0.xxxxxx
ERC8004_IDENTITY_REGISTRY=0x8004A818BFB912233c491871b3d84c89A494BD9e
ERC8004_REPUTATION_REGISTRY=0x8004B663056A597Dffe9eCcC1965A193B7388713
ERC8004_MACRO_AGENT_ID=
ERC8004_EVENT_AGENT_ID=
ERC8004_ORDERBOOK_AGENT_ID=
ERC8004_REDTEAM_AGENT_ID=

# SaucerSwap Testnet
SAUCERSWAP_V3_API_URL=https://testnet-orderbook-api.saucerswap.finance
SAUCERSWAP_V2_ROUTER_ID=0.0.1414040

# --- Ethereum Sepolia (ENSv2 Track) ---
SEPOLIA_RPC_URL=
ENS_PARENT_DOMAIN=verdictswarm.eth
# Risk Admin wallet (owns verdictswarm.eth & PermissionedResolver admin roles)
SEPOLIA_ADMIN_PRIVATE_KEY=0x...
# Restricted Agent wallet (allowed status updates only — CANNOT edit risk.max_notional)
SEPOLIA_AGENT_PRIVATE_KEY=0x...

# App Base URL (set to live deployed URL for ENSIP-26 & local x402 callback)
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

> **Pro Tip for Block 0:** Create all 3 Hedera Testnet accounts as **ECDSA accounts** via the [Hedera Developer Portal](https://portal.hedera.com) (each starts with 1,000 testnet HBAR!). Using ECDSA keys ensures the *exact same* account works seamlessly for `@hiero-ledger/sdk`, `@x402/hedera`, SaucerSwap V2 EVM router, and ERC-8004 EVM calls.

---

## 10. Solo 51-Hour Sprint Schedule (Dec 4, 7:30 PM → Dec 6, 10:30 PM IST)

> **Hard Code Freeze: December 6, 7:00 PM IST.**  
> **Target Portal Submit: December 6, 9:45 PM IST** (45-minute safety cushion before the **10:30 PM** cutoff).  
> **Total Focused Build Budget:** ~30–34 hours across 7 tight blocks + 3.5-hour submission window.

### Block 0 — Foundation, Wallets, Connectivity & Early Risk Checks (Dec 4, 7:30 PM – 11:30 PM · 4 hrs)
- **Tasks:**
  1. Initialize Git repo + Next.js 15 TypeScript + Tailwind v4 + Vitest project (`pnpm`).
  2. Configure `tsconfig.json` (`esModuleInterop: true`, `allowSyntheticDefaultImports: true`) and `next.config.ts` (`serverExternalPackages`).
  3. Provision 3 Hedera Testnet ECDSA accounts (Operator, Human Co-Signer, x402 Receiver) + 2 Sepolia ETH wallets (Admin, Restricted Agent) funded via faucets + Gemini API key.
  4. Write & run `scripts/smoke-connectivity.ts` verifying live responses from: Pyth Hermes, Chainlink Hedera feed, SaucerSwap V3 `/books` + `/depth`, Blocky402 `/supported`, Hedera Testnet balance, Sepolia RPC, and Gemini API.
  5. **Front-load high-risk setup tonight:** Create live Hedera HCS Audit Topic (`HEDERA_HCS_TOPIC_ID`) and verify Sepolia ENSv2 registrar/domain availability so zero chain-tooling surprises happen on Dec 6.
- **DoD Gate (11:30 PM Dec 4):** `smoke-connectivity.ts` exits `0` (all 7 services green), HCS Topic ID saved in `.env`, `pnpm dev` loads cleanly.

### Block 1 — Pure Deterministic Brain & Layer 1 Live Perception (Dec 5 Morning · 4.5 hrs)
- **Tasks:**
  1. Implement `src/core/schemas.ts`, `constants.ts`, `provenance.ts`, `evoi.ts`, `jsd.ts`, `volatility.ts`, `reputation.ts`, `sizing-engine.ts`.
  2. Write Vitest suite (`tests/*.test.ts`) verifying: clean approval, `>5%` oracle block, hallucinated precision block, EVOI `$0` skip vs EVOI paid open, high JSD disagreement penalty, `<2:1` R:R decline, and HITL escalation.
  3. Implement Layer 1 Live Perception (`src/perception/pyth.ts`, `chainlink.ts`, `saucerswap-v3-feed.ts`, `news-feed.ts`, `snapshot.ts`) + `GET /api/perception`.
- **DoD Gate:** `pnpm test` 100% green; `GET /api/perception` returns a live, SHA-256 hashed `MarketSnapshot` with Pyth SPY/Gold/EUR/BTC/HBAR + Chainlink + SaucerSwap V3 REST depth.

### Block 2 — Competing Gemini Swarm, Red-Team & Live Blocky402 x402 (Dec 5 Afternoon · 5 hrs)
- **Tasks:**
  1. Implement 3 parallel Gemini strategists (`src/agents/strategists.ts`) + Naive single-agent baseline comparator (`naive-comparator.ts`) using Vercel AI SDK `generateObject` + strict Zod provenance schemas.
  2. Implement `POST /api/x402/corroborate` (HTTP 402 server verifying/settling via `https://api.testnet.blocky402.com`) and `src/x402/blocky402-client.ts` (with mandatory HBAR `'0.0.0'` `setSpendControls` opt-in).
  3. Implement Red-Team Critic (`src/agents/red-team.ts`) running free provenance & oracle checks first, then EVOI gate → live Blocky402 HBAR payment ONLY when `EVOI > c_x402`.
- **DoD Gate:** Clean cycle settles a real Blocky402 HBAR tx on HashScan; 8% oracle spike cycle blocks at `$0` x402 spend; Naive comparator visibly takes the bait while Verdict Swarm catches it.

### Block 3 — HAK v4 Policies, Live SaucerSwap V2 Swap, HITL & HCS (Dec 5 Evening/Night · 5.5 hrs)
- **Tasks:**
  1. Implement `VerdictSwarmGuardrailPolicy` (2-arg HAK v4 `AbstractPolicy`) + `BaseTool` wrappers + `HcsAuditTrailHook` in `src/hedera/`.
  2. Implement guaranteed live on-chain swap via SaucerSwap V2 SwapRouter (`src/hedera/saucerswap-v2-exec.ts`, `0.0.1414040`).
  3. Implement HITL escalation (`src/hedera/hitl.ts`): `ScheduleCreateTransaction` + `ScheduleSignTransaction` (Human Co-Signer key) + inspectable `RETURN_BYTES` base64 payload.
  4. Implement structured HCS logger + Mirror Node readback (`src/hedera/hcs-audit.ts`).
  5. Wire master orchestrator `src/orchestrator/run-cycle.ts` + `/api/cycle/run`, `/api/hitl/approve`, `/api/hitl/reject`, `/api/audit`.
- **DoD Gate (End of Dec 5):** All 3 core Hedera outcomes live on HashScan via curl/API: (A) SaucerSwap V2 tx + Blocky402 tx + HCS trace, (B) `AbstractPolicy` hard-block + HCS falsification proof, (C) `ScheduleId` created and co-signed on-chain!

### Block 4 — ERC-8004/HCS-14 & ENSv2 on Sepolia (Dec 6 Morning · 4.5 hrs)
- **Tasks:**
  1. Mint 4 ERC-8004 agent NFTs on Hedera Testnet + derive HCS-14 UAIDs (`scripts/setup-hedera.ts`); wire live `ReputationRegistry` reads/writes (`src/hedera/erc8004.ts`) anchored to HCS sequence numbers.
  2. Configure **ENSv2 on Sepolia** (`scripts/setup-ensv2.ts`): parent domain (`verdictswarm.eth` or available testnet domain) + 4 agent subnames, ENSIP-25 bindings, ENSIP-26 context/endpoints, custom `risk.max_notional`, `risk.min_rr`, `hedera.hcs_topic`, and EAC role delegation.
  3. Wire `src/ens/resolver.ts` (dynamic runtime reads, zero hardcoded values) + `src/ens/eac-proof.ts` + `/api/ens/resolve` + `/api/ens/test-eac-revert` (live Sepolia EAC revert tx).
- **DoD Gate (~12:30 PM Dec 6):** ERC-8004 weight visibly drops after a fake-headline trap; ENSv2 records resolve live from Sepolia; rogue agent cap-increase tx reverts live on Sepolia Etherscan.

### Block 5 — Verdict Swarm Command Center UI (Dec 6, 12:30 PM – 5:30 PM · 5 hrs)
- **Tasks:**
  1. Build the dark institutional split-screen dashboard (`src/app/page.tsx`):
     - Live Perception + ENSv2 Governance top bar (zero hardcoded values)
     - Scenario action buttons + clearly badged `[CHAOS TEST HARNESS]` buttons + **"Test Rogue ENSv2 Cap Override"** button
     - Split-screen Battleground: **Naive Single-Agent Bot** (left) vs **Verdict Swarm 4-Stage Pipeline** (right: 3 Strategist cards with provenance tags & ERC-8004 weights, Red-Team EVOI/x402 Shield, Deterministic Math & HAK v4 Policy card)
     - Bottom strip: HITL Scheduled Tx approval queue (co-sign / reject + `RETURN_BYTES` toggle) + Live Mirror Node HCS & ERC-8004 proof ledger with one-click HashScan & Sepolia Etherscan links.
- **DoD Gate (5:30 PM Dec 6):** Full UI flows smoothly for Scenarios A, B1, B2, C, and EAC Revert locally with zero console errors.

### Block 6 — Cleanup, Serverless Hardening, Vercel Testnet Deploy & Rigorous User QA (Dec 5 Evening – Dec 6 Morning)
- **Tasks:**
  1. **Codebase Cleanup & Audit:** Remove any unused scripts/helpers, verify zero secrets/hardcoded URLs, audit `package.json`, and run `pnpm typecheck && pnpm test && pnpm build`.
  2. **Vercel Serverless Hardening (Critical):**
     - Add `export const maxDuration = 60;` to `/api/cycle/run`, `/api/hitl/approve`, `/api/hitl/reject`, and `/api/ens/test-eac-revert`.
     - Harden `src/hedera/hitl-store.ts` / `/api/audit` / `/api/hitl/{approve,reject}` with **Hedera Mirror Node + HCS fallback hydration** so pending HITL schedules (`ScheduleId`) survive Vercel serverless cold starts / multi-lambda routing cleanly.
  3. **Deploy Live Testnet Build to Vercel:** Push `main`, configure all `.env.local` vars + `NEXT_PUBLIC_APP_URL=https://<live-url>.vercel.app`, and update Sepolia ENSv2 ENSIP-26 `agent-endpoint[https]` records on-chain to the live Vercel URL.
  4. **Rigorous Manual UI & On-Chain QA Pass:** Execute the full 10-part UI & On-Chain QA Checklist (initial zero-hardcode hydration, Market Feeds drawer, Scenario A + Provenance Inspector, Scenario B1 + ERC-8004 slash, Scenario B2 `$0` x402 block, Custom Chaos, Scenario C + HITL Approve AND Reject + `RETURN_BYTES`, On-Chain Proof Ledger + Recharts, Live Sepolia cap mutation `$250 → $180 → $250` with `?fresh=1`, and Sepolia EAC Revert).
- **DoD Gate:** 100% of manual UI & on-chain QA scenarios pass cleanly on the live public Vercel Testnet URL with zero console/hydration errors.

### Block 7 — Hedera Mainnet Preflight & Live Mainnet Cutover (Dec 6 Afternoon — HARD CODE FREEZE 7:00 PM IST)
- **Architectural Note:** **ENSv2 stays on Ethereum Sepolia (`11155111`)** because ENSv2 (`PermissionedResolver` + EAC) and the `$5,000` ENS track are Sepolia-only. Hedera execution, HCS, Scheduled Transactions, SaucerSwap V2, Blocky402, and ERC-8004 target **Hedera Mainnet (`295`)** once all dependencies verify live.
- **Tasks:**
  1. **Mainnet Dependency Preflight Script (`scripts/probe-mainnet.ts`):** Verify live availability of:
     - Hedera Mainnet Mirror Node (`mainnet.mirrornode.hedera.com`), RPC (`mainnet.hashio.io/api`, Chain ID `295`), and gRPC-Web endpoints
     - SaucerSwap V2 Mainnet SwapRouter (`0.0.3045981`, WHBAR `0.0.1456986`, USDC `0.0.456858`, SAUCE `0.0.731861`)
     - Chainlink `HBAR/USD` Mainnet aggregator contract
     - Blocky402 Mainnet facilitator (`/supported` for `hedera:mainnet`)
     - ERC-8004 `IdentityRegistry` & `ReputationRegistry` bytecode on Hedera Mainnet (`295`)
  2. **Config-Driven `HEDERA_NETWORK=testnet|mainnet` Refactor:** Parameterize HashScan explorer URLs (`/mainnet/` vs `/testnet/`), Mirror Node/RPC/gRPC-Web clients, SaucerSwap V2 router/tokens, Chainlink aggregator, Blocky402 network/URL, and tiny-scale real HBAR trade sizing (e.g., `1–2 HBAR` max per mainnet demo trade with strict hard ceiling).
  3. **Mainnet Provisioning & Sepolia ENSIP-25 Re-Binding:** Provision 3 funded Hedera Mainnet ECDSA accounts (Operator, Human Co-Signer, x402 Receiver), create Mainnet HCS Topic, mint 4 Mainnet ERC-8004 NFTs + HCS-14 UAIDs, and update Sepolia ENSv2 (`hedera.hcs_topic` + ENSIP-25 `eip155:295:...` bindings).
  4. **Production Mainnet Deploy & Live Verification:** Deploy Mainnet env vars to Vercel, run every scenario once live on Hedera Mainnet, and bookmark verified Mainnet HashScan + Sepolia Etherscan proof links. *(Cut-Line Rule: If Blocky402 or ERC-8004 is testnet-only on mainnet, keep the fully verified Testnet deployment live so zero Extra Points are sacrificed!)*
- **DoD Gate (7:00 PM Dec 6 — CODE FREEZE):** Live public Vercel URL passes every scenario cleanly; **stop writing new features at 7:00 PM sharp.**

### Submission Block — Video, README & ETHGlobal Portal (Dec 6, 7:00 PM – 10:30 PM · 3.5 hrs)
- **7:00 PM – 8:30 PM:** Record crisp 5-minute demo video following the storyboard in [01-project-overview.md](file:///Users/pranavvinodan/Desktop/Verdict-Swarm/docs/01-project-overview.md) (leave time for 2 takes + upload).
- **8:30 PM – 9:30 PM:** Write polished root `README.md` with architecture diagram, live demo URL, verified HashScan & Sepolia Etherscan links, and sponsor track breakdown.
- **9:30 PM – 9:45 PM:** Submit project on ETHGlobal portal (**45-minute safety buffer before 10:30 PM cutoff!**).

### Cut-Line Contingency Protocol (Protect the 10:30 PM Deadline)
If any single integration slips more than **90 minutes** past its block gate:
1. **SaucerSwap V2 Router Slippage/ABI Issue:** Fall back to a direct HAK v4 HTS token transfer / verified testnet swap helper while keeping live V3 REST perception + HAK v4 `AbstractPolicy` intact, then patch V2 swap only if time remains before 6:00 PM Dec 6.
2. **Blocky402 Facilitator Temporary Downtime:** Keep full `@x402/fetch` + `ExactHederaScheme` HTTP 402 handshake intact and verify directly against Hedera Mirror Node + operator transfer fallback so EVOI gating remains 100% live on-chain.
3. **ENSv2 EAC Subname Delegation Delay:** If a specific ENSv2 Sepolia helper contract takes >2 hours to configure on Dec 6 morning, immediately confirm standard ENSv2 `PermissionedResolver` text records (ENSIP-25/26 + `risk.*`) and test EAC revert against the live resolver directly—never let Block 4 eat into Block 5 UI time past 1:30 PM Dec 6!

---

## 11. Testing & Verification Strategy

| Test Layer | Command / Mechanism | What It Proves |
| :--- | :--- | :--- |
| **Deterministic Unit Tests** | `pnpm test` (Vitest) | Provenance verifier catches hallucinated numbers; EVOI returns `$0`/skip on spoofed oracles; JSD spikes on disagreement; $S^*$ never exceeds cap or violates 2:1 R:R; `AbstractPolicy` blocks all invalid params. |
| **Connectivity Smoke Test** | `pnpm tsx scripts/smoke-connectivity.ts` | Live endpoints reachable (Pyth Hermes, Chainlink, SaucerSwap V3 REST, Blocky402 `/supported`, Hedera Testnet, Sepolia RPC, Gemini). |
| **On-Chain Proof Audit** | Manual check on HashScan + Sepolia Etherscan | Confirmed tx hashes for: SaucerSwap V2 swap, Blocky402 HBAR settlement, HCS audit topic messages, Scheduled Tx creation + co-sign, ERC-8004 NFT & Reputation update, and Sepolia ENSv2 EAC revert. |
| **Zero-Hardcode ENS Audit** | Change `risk.max_notional` on Sepolia via Admin key → refresh UI | Dashboard dynamically picks up the new autonomy cap on reload without code changes or redeploy. |
| **Production Build Gate** | `pnpm build` | Zero TypeScript or Next.js bundling errors prior to Vercel deployment. |
