<p align="center">
  <img src="docs/assets/banner.png" alt="Verdict Swarm — The Adversarial DeFi Execution Harness" width="100%" />
</p>

<p align="center">
  <strong><a href="https://verdict-swarm.vercel.app">Live Command Center</a></strong> &nbsp;·&nbsp;
  <a href="https://verdict-swarm.vercel.app/api/x402/underwrite">Public x402 Underwriting API</a> &nbsp;·&nbsp;
  <a href="https://hashscan.io/testnet/topic/0.0.11740516">HCS Audit Stream (HashScan)</a> &nbsp;·&nbsp;
  <a href="https://sepolia.etherscan.io/address/0xa89a3Db7A00909BE882a5c65d55210a24e37885E">ENSv2 Resolver (Sepolia)</a> &nbsp;·&nbsp;
  <a href="docs/02-technical-architecture.md">Technical Spec</a>
</p>

---

> **DeFi does not need agents that trade faster; it needs an adversarial harness that proves when *not* to trade.**

**Verdict Swarm** is a four-stage adversarial DeFi execution harness on **Hedera Testnet** with cross-chain governance on **Ethereum Sepolia ENSv2**. Three isolated specialist strategists propose provenance-tagged trades, a deterministic **Red-Team Critic** attempts to falsify them—paying for external corroboration via **Blocky402 (x402)** only when Expected Value of Information exceeds the fee—and **pure deterministic TypeScript math + Hedera Agent Kit v4 `AbstractPolicy`** decides whether to execute autonomously on **SaucerSwap**, escalate to a **Native Hedera Scheduled Transaction** multisig, or hard-block the trade while anchoring proof to **HCS** and slashing the fooled agent's **ERC-8004** reputation.

| Single-LLM Trading Bot Failure Mode | Observed Mechanism | How Verdict Swarm Neutralizes It |
| :--- | :--- | :--- |
| **Information Injection** | Fabricated breaking news matching a bot's news-evidence prompt triggers synchronized losing buys before verification. | Isolated non-news desks (Macro + Orderbook) drive up Jensen-Shannon Divergence ($D_{\text{JS}}$); Red-Team opens an EVOI-gated Blocky402 x402 check against independent CoinTelegraph + Decrypt RSS wires and fails closed on uncorroborated extraordinary claims. |
| **Single-Oracle Spoofing / Price Anomalies** | An anomalous print on one venue or oracle (e.g., an 8% spike) causes an unguarded agent to fire a market order into a bad quote. | Deterministic cross-oracle check compares independent HBAR spot vs. Chainlink Hedera EVM vs. SaucerSwap V3 mid-price. Spreads $>5.0\%$ trigger an immediate **`$0` x402 hard block** inside HAK v4 `AbstractPolicy`. |
| **Hallucinated Precision & Sycophantic Debate** | An LLM fabricates numeric claims while attaching real citations, or freeform "bull vs. bear" chats converge politely on bad trades. | Every numeric claim requires an inline `[src:<provider>:<key>@<ts>]` tag, matching `claimedMetric`, and `claimedValue` verified within `0.5%` and `<=600s` drift against the SHA-256 `MarketSnapshot`. LLMs never output dollar trade sizes or touch signers. |

<p align="center">
  <img src="docs/assets/demo-trap-blocked.png" alt="Split-screen battleground: Naive Single-Agent Bot falls for 8.47% oracle spike while Verdict Swarm blocks at $0.00 x402 spend" width="100%" />
</p>
<p align="center">
  <sub><strong>Live Split-Screen Battleground:</strong> Under a labeled 8% oracle-spike chaos trigger, the unguarded Naive Bot chases the spoofed print (<code>-$14.40</code>), while Verdict Swarm intercepts the <code>8.47% &gt; 5.0%</code> cross-oracle divergence inside HAK v4 <code>AbstractPolicy</code> at <code>$0.00</code> x402 spend and anchors the proof to HCS <code>#71</code>.</sub>
</p>

---

## Verified On-Chain Proof Index

Every integration below is live on **Hedera Testnet (Chain ID `296`)** and **Ethereum Sepolia (Chain ID `11155111`)**—no mocked transactions, no hardcoded ENS records.

| Track / Criteria | Implementation | Live Verifiable Proof |
| :--- | :--- | :--- |
| **Hedera Core DeFi Execution** | Live **SaucerSwap V3** public orderbook perception (`/books`, `/depth/:id`) + guaranteed on-chain **SaucerSwap V2** `exactInputSingle` AMM settlement (`0.0.1414040`) | [SaucerSwap V2 Live Swap Tx](https://hashscan.io/testnet/transaction/0.0.11726910-1796482245-055309372) |
| **HAK v4 Policies & Hooks** | 2-argument `AbstractPolicy` (`VerdictSwarmGuardrailPolicy`), `BaseTransactionTool` / `BaseQueryTool` wrappers, 8-decimal tinybar ceiling (`<= 5 HBAR`), `HcsAuditTrailHook` | [`src/hedera/policies.ts`](src/hedera/policies.ts) · [`src/hedera/tools.ts`](src/hedera/tools.ts) |
| **Human-in-the-Loop (HITL)** | Trades exceeding ENSv2 `risk.max_notional` exit autonomous mode, create a **Native Hedera Scheduled Transaction**, expose frozen HAK v4 `RETURN_BYTES`, and survive serverless cold starts via Mirror Node hydration | [Co-Signed Schedule `0.0.11747281`](https://hashscan.io/testnet/schedule/0.0.11747281) · [Deleted Schedule `0.0.11748747`](https://hashscan.io/testnet/schedule/0.0.11748747) |
| **Multi-Oracle Price Feeds** | **Pyth Pro (Lazer)** 200ms cross-asset feeds (`VOO`, `QQQ`, `XAU`, `EUR`, `BTC`, `ETH`) + independent HBAR spot + **Chainlink Hedera EVM** (`AggregatorV3Interface`) + Kraken/Coinbase 1h candles | [`src/perception/pyth.ts`](src/perception/pyth.ts) · [`src/perception/chainlink.ts`](src/perception/chainlink.ts) |
| **x402 Paid Data (Blocky402)** | EVOI-gated `@x402/fetch` + `@x402/hedera` (`ExactHederaScheme`) settling native HBAR (`0.0.0`) via `api.testnet.blocky402.com` for both internal corroboration and public underwriting | [Corroboration Tx](https://hashscan.io/testnet/transaction/0.0.7162784-1796479733-073770611) · [Underwrite Tx](https://hashscan.io/testnet/transaction/0.0.7162784-1796531410-964097247) · [Live `/api/x402/underwrite`](https://verdict-swarm.vercel.app/api/x402/underwrite) |
| **HCS Immutable Audit Trail** | Structured JSON decision ledger written on every `APPROVE_AUTONOMOUS`, `ESCALATE_HITL`, and `DECLINE` verdict and streamed back via Hedera Mirror Node | [HCS Topic `0.0.11740516`](https://hashscan.io/testnet/topic/0.0.11740516) |
| **ERC-8004 + HCS-14 Identity** | 4 Hedera Testnet ERC-8004 NFTs (`#323` Macro, `#324` Event, `#325` Orderbook, `#326` Red-Team) + HCS-14 `uaid:aid:...` + HCS-anchored `ReputationRegistry` feedback dynamically adjusting strategist weights | [ERC-8004 Feedback Tx](https://hashscan.io/testnet/transaction/0x4966c5e027574ef063543551891f7dbff4b0e89cb6a13c07afd9a5c5c9e89367) |
| **ENSv2 AI Agents (Sepolia)** | `verdictswarm.eth` + 4 agent subnames on `PermissionedResolver`, 4/4 bidirectional **ENSIP-25** bindings to Hedera ERC-8004, live **ENSIP-26** Vercel endpoints, dynamic `risk.*` caps (zero hardcoding), and live **EAC** unauthorized-write revert | [PermissionedResolver](https://sepolia.etherscan.io/address/0xa89a3Db7A00909BE882a5c65d55210a24e37885E) · [Live EAC Revert Tx](https://sepolia.etherscan.io/tx/0x9f21a275ff95186c51c628a9f178263ff6158b77a4f322ba472d56b8ee1bcd4f) |

---

## Architecture

Verdict Swarm separates reasoning, falsification, sizing, and signing into four strict layers so no compromised prompt or single bad data feed can move funds.

```mermaid
flowchart TD
    subgraph L1["Layer 1: Live Perception (Read-Only Snapshot Plane)"]
        P1["Pyth Pro Lazer (VOO, QQQ, XAU, EUR, BTC, ETH) + Independent HBAR Spot"]
        P2["Chainlink Hedera EVM Feeds (HBAR/USD, BTC/USD, ETH/USD)"]
        P3["SaucerSwap V3 Orderbook REST (/books, /depth) + 24h 1h Candles"]
        P4["Live CoinDesk RSS Wire + Labeled Chaos Test Harness"]
    end

    subgraph L2["Layer 2: Isolated Competing Desks & Deterministic Red-Team"]
        S1["Macro Strategist (macro.verdictswarm.eth #323)"]
        S2["Event Strategist (event.verdictswarm.eth #324)"]
        S3["Orderbook Strategist (orderbook.verdictswarm.eth #325)"]
        RT["Deterministic TS Red-Team Critic & EVOI Gate (redteam.verdictswarm.eth #326)"]
        X402["Blocky402 x402 Corroboration (/api/x402/corroborate · 0.25 HBAR)"]
    end

    subgraph L3["Layer 3: Deterministic Math Hub & HAK v4 Policy Engine"]
        DM["Pure TS Sizing Engine (ERC-8004 Weights, JSD, Volatility, 2:1 R:R, S*)"]
        POL["HAK v4 AbstractPolicy + BaseTransactionTool + HcsAuditTrailHook"]
        ENS["Sepolia ENSv2 PermissionedResolver (risk.max_notional, risk.min_rr, EAC)"]
    end

    subgraph L4["Layer 4: Three-Tier Hedera Settlement & Cross-Chain Proof"]
        EX["APPROVE_AUTONOMOUS: SaucerSwap V2 SwapRouter (0.0.1414040)"]
        HITL["ESCALATE_HITL: Native Scheduled Tx (ScheduleId) + RETURN_BYTES"]
        BLK["BLOCKED / DECLINED: Policy Halt ($0 Capital Moved)"]
        HCS["Immutable HCS Audit Topic (0.0.11740516) + ERC-8004 Reputation Write"]
    end

    P1 & P2 & P3 & P4 --> S1 & S2 & S3
    S1 & S2 & S3 -->|"Zod-Validated Provenance-Tagged JSON"| RT
    RT -->|"Only if EVOI > 0.25 HBAR & Free Checks Pass"| X402
    X402 -->|"CoinTelegraph + Decrypt RSS Verification"| RT
    RT --> DM
    ENS -->|"Dynamic Runtime Policy (Zero Hardcoding)"| DM & POL
    DM --> POL
    POL -->|"S* <= Cap"| EX
    POL -->|"S* > Cap"| HITL
    POL -->|"Trap / Floor Failure"| BLK
    EX & HITL & BLK --> HCS
```

### Hard Architectural Invariants

1. **LLMs Never Size or Sign:** Strategists ([`src/agents/strategists.ts`](src/agents/strategists.ts)) run `gemini-3.5-flash-lite` via Vercel AI SDK v7 structured outputs (`Output.object`) with strict per-desk information isolation (Macro and Orderbook never see breaking news). Their raw geometry passes unaltered into pure TypeScript math ([`src/core/sizing-engine.ts`](src/core/sizing-engine.ts)); only HAK v4 `BaseTransactionTool` wrappers touch Hedera signers.
2. **Single Policy Path (`UI = Agent`):** Autonomous cycles (`POST /api/cycle/stream`, `POST /api/cycle/run`), HITL approvals/rejections (`/api/hitl/{approve,reject}`), and external underwriting calls (`/api/x402/underwrite`) all execute through the exact same `DeterministicHub` + `VerdictSwarmGuardrailPolicy` (`AbstractPolicy`).
3. **Zero Hardcoded ENSv2 Governance:** `risk.max_notional` (`$250`), `risk.min_rr` (`2.0`), `hedera.hcs_topic`, ENSIP-25 registrations, and ENSIP-26 endpoints resolve dynamically from Ethereum Sepolia at runtime ([`src/ens/resolver.ts`](src/ens/resolver.ts)). Enhanced Access Control (EAC) delegates only `agent.status` to the agent key—any attempt to raise `risk.max_notional` reverts on-chain with `EACUnauthorizedAccountRoles` ([`src/ens/eac-proof.ts`](src/ens/eac-proof.ts)).
4. **Serverless Cold-Start Resilience:** Pending HITL schedules reconcile directly from Hedera Mirror Node + HCS (`reconcileHitlQueueFromChain` in [`src/hedera/hitl-store.ts`](src/hedera/hitl-store.ts)), verifying Mirror Node ownership and memo fields so approvals and rejections survive Vercel cold starts without trusting unsigned memory state.

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/demo-autonomous-approve.png" alt="Live Autonomous Approval on Hedera Testnet" width="100%" />
      <sub><strong>Tier 1 — Autonomous Execution (<code>S* &le; $250</code>):</strong> All <code>9/9</code> provenance claims verified, EVOI gate settles <code>0.25 HBAR</code> via Blocky402, and SaucerSwap V2 executes live on HashScan.</sub>
    </td>
    <td width="50%">
      <img src="docs/assets/demo-hitl-escalation.png" alt="Live HITL Scheduled Transaction Escalation on Vercel" width="100%" />
      <sub><strong>Tier 2 — HITL Escalation (<code>S* &gt; $250</code>):</strong> Computed size <code>$417.99</code> breaches the live Sepolia ENSv2 cap, creating a pending Hedera <code>ScheduleId</code> + inspectable <code>RETURN_BYTES</code> payload for human co-signing.</sub>
    </td>
  </tr>
</table>

### Codebase Map

| Directory | Responsibility | Key Files |
| :--- | :--- | :--- |
| [`src/core/`](src/core/) | Pure deterministic TypeScript math & validation (zero network, zero LLM, 100% unit-tested) | `provenance.ts`, `evoi.ts`, `jsd.ts`, `volatility.ts`, `reputation.ts`, `sizing-engine.ts`, `ens-policy.ts` |
| [`src/perception/`](src/perception/) | Read-only live market & news plane producing SHA-256 `MarketSnapshot` | `pyth.ts`, `chainlink.ts`, `saucerswap-v3-feed.ts`, `news-feed.ts`, `rss-parser.ts`, `snapshot.ts` |
| [`src/agents/`](src/agents/) | 3 isolated Gemini strategists, unguarded Naive Bot baseline, and 100% deterministic TS Red-Team Critic | `prompts.ts`, `strategists.ts`, `naive-comparator.ts`, `red-team.ts` |
| [`src/x402/`](src/x402/) | Blocky402 v2 client (`ExactHederaScheme` + native HBAR `0.0.0` spend controls), corroboration & public underwriting | `blocky402-client.ts`, `blocky402-gate.ts`, `corroborator.ts`, `underwrite-handler.ts` |
| [`src/hedera/`](src/hedera/) | HAK v4 `AbstractPolicy`, `BaseTransactionTool` executors, SaucerSwap V2 swaps, HITL schedules, HCS, ERC-8004/HCS-14 | `policies.ts`, `tools.ts`, `saucerswap-v2-exec.ts`, `hitl.ts`, `hitl-store.ts`, `hcs-audit.ts`, `erc8004.ts` |
| [`src/ens/`](src/ens/) | Ethereum Sepolia ENSv2 `PermissionedResolver` resolution & live EAC revert verification | `client.ts`, `resolver.ts`, `eac-proof.ts` |
| [`src/orchestrator/`](src/orchestrator/) | Single shared 6-stage pipeline driving SSE streaming, JSON API, and autonomous loop | `run-cycle.ts` |

---

## Economic Model

Most autonomous trading agents treat verification as either **free-but-blind** (no external checks) or **unbounded spend** (blindly paying x402 APIs on every loop). Verdict Swarm models verification, position sizing, and reputation as an explicit expected-value optimization problem.

### 1. EVOI Rational Paid-Data Gate ([`src/core/evoi.ts`](src/core/evoi.ts))

Before spending a single tinybar via Blocky402 (`0.25 HBAR`, nominal fee $c_{\text{x402}} = \$0.05$), the Red-Team Critic runs all **free deterministic checks first** (provenance audit + cross-oracle divergence). It purchases external wire corroboration **if and only if**:

$$\text{EVOI} = p_{\text{flip}} \cdot \mathbb{E}\!\left[\text{Loss Avoided} \mid \text{Verify}\right] \cdot S_{\text{cand}} > c_{\text{x402}}$$

where:
- $p_{\text{flip}} = 0$ immediately if free checks already falsified the trade (`!oracleCheckPassed` or `!provenancePassed`) or if the swarm consensus is `HOLD`.
- Otherwise, $p_{\text{flip}} = \text{clamp}\!\left(0.10 + 0.55 \cdot D_{\text{JS}} + 0.15 \cdot \mathbb{1}_{\text{news}},\; 0.05,\; 0.85\right)$.
- $\mathbb{E}[\text{Loss Avoided}] = \frac{|\text{entry} - \text{stop}|}{\text{entry}}$ (exact downside protected if corroboration flips a trap).

| Observed Live Regime | Free Checks | $D_{\text{JS}}$ | EVOI vs. Fee (`$0.05`) | x402 Action & Spend | Economic Outcome |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **Scenario A (Clean Signal)** | Pass (`0.17%` spread, `9/9` tags) | `0.226` | `$0.67 > $0.05` | **PAID** (`0.25 HBAR`) | Corroborated live → SaucerSwap V2 execution |
| **Scenario B1 (Fake Headline)** | Pass (`0.29%` spread) | `0.216` | `$3.32 > $0.05` | **PAID** (`0.25 HBAR`) | Independent RSS wires refute headline → `$350` trap blocked, `event` slashed |
| **Scenario B2 (8% Oracle Spike)** | **FAIL** (`8.47% > 5.0%`) | `0.096` | **`$0.00 <= $0.05`** | **SKIPPED (`$0.00`)** | Trap killed at zero data cost; `$180` preserved without wasting HBAR |

### 2. Deterministic Position Sizing & Reputation Feedback ([`src/core/sizing-engine.ts`](src/core/sizing-engine.ts))

Position notional $S^*$ is computed strictly in pure TypeScript—never by an LLM:

$$S^* = \min\!\left(S_{\max},\; B_{\text{drawdown}} \cdot \frac{\max\!\left(0,\; \sum_{i} w_i c_i - \lambda \cdot D_{\text{JS}} - \gamma \cdot r_{\text{red}}\right)}{\sigma_{\text{realized}} \cdot k_{\text{vol}}}\right)$$

- **ERC-8004 Reputation Weights ($w_i \in [0.10, 0.60],\; \sum w_i = 1$):** Derived from live `ReputationRegistry` scores using bounded multiplicative bisection ([`src/core/reputation.ts`](src/core/reputation.ts)). Accurate desks gain influence; desks fooled by fake news or hallucinated precision lose voting weight on-chain in the next cycle, while floor/ceiling bounds prevent permanent desk monopoly or zeroing.
- **Disagreement Penalty ($\lambda \cdot D_{\text{JS}},\; \lambda = 0.60$):** Weighted normalized Jensen-Shannon Divergence across the three desks' probability vectors $[p_L, p_S, p_H]$. When an injection tricks only the Event desk while Macro and Orderbook stay `HOLD`/`SHORT`, $D_{\text{JS}}$ spikes and automatically compresses trade size.
- **Red-Team Penalty ($\gamma \cdot r_{\text{red}},\; \gamma = 0.85$):** Residual risk score from provenance, spread, and corroboration audits (`1.0` on any detected attack).
- **Realized Volatility ($\sigma_{\text{realized}}$):** Computed directly from 24 hourly HBAR/USD log returns (`Kraken OHLC → Coinbase → Binance → 24h-downsampled CoinGecko`) with $k_{\text{vol}} = 100$ and floor `0.015`. Doubling market volatility cuts $S^*$ strictly in half.
- **Non-Negotiable Hard Floors:** Any violation of oracle divergence (`<= 5.0%`), Reward-to-Risk (`>= risk.min_rr` from ENSv2, default `2.0:1`), provenance integrity (`100%`), or drawdown budget ($B_{\text{drawdown}} > 0$) forces an immediate **`DECLINE` ($S^* = 0$)**—never a silent dust trade.
- **Governance Routing:** $S^* \le \text{risk.max\_notional}$ (`$250` live on Sepolia ENSv2) routes to `APPROVE_AUTONOMOUS`; $S^* > \text{risk.max\_notional}$ routes to `ESCALATE_HITL`.

### 3. Unit Economics: Why Continuous Adversarial Auditing Requires Hedera

An adversarial harness writes an immutable audit record on **every single cycle—including rejected trades**. On high-variance gas markets, continuous negative-verdict logging and multisig escalation quickly exceed the expected edge of retail/mid-size DeFi positions.

| Per-Cycle Operation | Hedera Cost / Profile | Why It Matters to the Economic Model |
| :--- | :--- | :--- |
| **HCS Verdict Trace** (every cycle) | `~$0.0001` USD fixed | Makes always-on cryptographic logging of rejected trades economically trivial (`$1` funds `~10,000` audited cycles). |
| **EVOI-Gated x402 Corroboration** (conditional) | `0.25 HBAR` only when `EVOI > fee` | Eliminates fixed SaaS data subscriptions and guarantees `$0` spend when free checks already catch an anomaly. |
| **HITL Multisig Escalation** (`S* > Cap`) | Native `ScheduleCreate` / `ScheduleSign` | Protocol-native multisig with zero custom vault contract deployment or upgrade risk. |
| **Settlement & Ordering** | `~3s` finality, fair ordering | Eliminates mempool sandwiching between oracle verification and SaucerSwap V2 execution. |

### 4. Self-Funding Revenue Path: Risk Underwriting-as-a-Service (Live)

Beyond protecting its own treasury, Verdict Swarm exposes its deterministic policy engine and live multi-oracle verifier as a **public Blocky402 x402 service** at [`/api/x402/underwrite`](https://verdict-swarm.vercel.app/api/x402/underwrite). External DeFi trading agents pay **`0.25 HBAR`** per request to have Verdict Swarm underwrite a proposed trade before signing—turning the risk committee from a pure cost center into a self-funding protocol primitive.

Test the live x402 discovery and HTTP `402 Payment Required` handshake directly against production:

```bash
# 1. Inspect service schema & pricing (HTTP 200)
curl -s https://verdict-swarm.vercel.app/api/x402/underwrite

# 2. Submit an unpaid candidate trade -> returns HTTP 402 + ExactHederaScheme PAYMENT-REQUIRED header
curl -i -X POST https://verdict-swarm.vercel.app/api/x402/underwrite \
  -H "Content-Type: application/json" \
  -d '{"direction":"LONG","entryPrice":0.045,"targetPrice":0.055,"stopLossPrice":0.040,"notionalUsd":120}'
```

---

## Local Setup & Verification

### Prerequisites

- **Node.js `22.x`** and **`pnpm 9.x`**
- **Hedera Testnet ECDSA accounts** (via [portal.hedera.com](https://portal.hedera.com), funded with testnet HBAR):
  - Operator / Treasury account (`HEDERA_ACCOUNT_ID`)
  - Secondary Human Co-Signer & independent ERC-8004 Evaluator account (`HEDERA_HUMAN_ACCOUNT_ID` — separate from Operator because ERC-8004 `ReputationRegistry` enforces `!isAuthorizedOrOwner`)
  - x402 receiver account (`X402_RECEIVER_ACCOUNT_ID`)
- **2 Ethereum Sepolia wallets** funded with Sepolia ETH: Risk Admin (`SEPOLIA_ADMIN_PRIVATE_KEY`) and Restricted Agent (`SEPOLIA_AGENT_PRIVATE_KEY`)
- **API keys:** Google Gemini (`GOOGLE_GENERATIVE_AI_API_KEY`) and Pyth Pro (`PYTH_API_KEY`)

### 1. Clone, Install & Configure Environment

```bash
git clone https://github.com/pranav2564/Verdict-Swarm.git
cd Verdict-Swarm
pnpm install
cp .env.example .env.local
```

Populate `.env.local` using [`.env.example`](.env.example):

| Group | Required Variables | Purpose |
| :--- | :--- | :--- |
| **LLM & Oracles** | `GOOGLE_GENERATIVE_AI_API_KEY`, `PYTH_API_KEY`, `PYTH_LAZER_URL` | 3 isolated Gemini strategists + Naive comparator + Pyth Pro 200ms cross-asset feeds |
| **Hedera Testnet** | `HEDERA_NETWORK=testnet`, `HEDERA_RPC_URL`, `HEDERA_MIRROR_NODE_URL`, `HEDERA_ACCOUNT_ID`, `HEDERA_PRIVATE_KEY`, `HEDERA_HUMAN_ACCOUNT_ID`, `HEDERA_HUMAN_PRIVATE_KEY`, `X402_RECEIVER_ACCOUNT_ID`, `BLOCKY402_FACILITATOR_URL` | SaucerSwap V2 swaps, HITL schedules, Blocky402 x402 settlements, HCS logging, ERC-8004 feedback |
| **Provisioned IDs** | `HEDERA_HCS_TOPIC_ID`, `ERC8004_*_AGENT_ID`, `HCS14_*_UAID` | Output by `scripts/setup-hedera.ts` |
| **Sepolia ENSv2** | `SEPOLIA_RPC_URL`, `ENS_PARENT_DOMAIN`, `SEPOLIA_ADMIN_PRIVATE_KEY`, `SEPOLIA_AGENT_PRIVATE_KEY` | `PermissionedResolver`, ENSIP-25/26 records, dynamic `risk.*` caps, EAC revert proof |
| **App Origin** | `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` locally, or `https://<your-app>.vercel.app` in production |

### 2. Provision On-Chain Infrastructure (One-Shot)

```bash
# 1. Verify all public + keyed RPCs, feeds, and wallet balances
pnpm smoke

# 2. Create Hedera HCS topic, mint 4 ERC-8004 agent NFTs, and derive HCS-14 UAIDs
pnpm tsx scripts/setup-hedera.ts
# Copy the printed HEDERA_HCS_TOPIC_ID, ERC8004_*_AGENT_ID, and HCS14_*_UAID values into .env.local

# 3. Provision Sepolia ENSv2 parent domain, 4 subnames, ENSIP-25/26 records, risk.* caps & EAC roles
pnpm tsx scripts/setup-ensv2.ts

# (Optional after deploying to Vercel) Update ENSIP-26 live endpoints on Sepolia without redeploying contracts:
NEXT_PUBLIC_APP_URL=https://verdict-swarm.vercel.app pnpm tsx scripts/setup-ensv2.ts --endpoints-only
```

### 3. Run Verification Suite & Start Locally

```bash
pnpm typecheck   # Strict TypeScript check (tsc --noEmit)
pnpm test        # 105/105 Vitest unit & HAK v4 policy tests across 16 files
pnpm build       # Production Next.js 15 Turbopack build
pnpm dev         # Launch Command Center at http://localhost:3000
```

> **Next.js + Hedera SDK Note:** [`next.config.ts`](next.config.ts) keeps `@hiero-ledger/sdk`, `@hashgraph/hedera-agent-kit`, `@x402/hedera`, and `@hashgraphonline/standards-sdk` under `serverExternalPackages`, and `pnpm build` runs `next build --turbopack` for Tailwind v4 compatibility.

---

## Live On-Chain vs. Chaos Simulation Boundary

| 100% Live On-Chain / Real Data (Zero Mocking) | Explicitly Badged `[CHAOS TEST HARNESS]` |
| :--- | :--- |
| SaucerSwap V3 orderbook depth (`/books`, `/depth/:id`) & SaucerSwap V2 AMM swaps (`0.0.1414040`) | **Fake Headline B1** — injects an unverified breaking headline tagged `isChaosInjected: true` to test Information Injection defense on demand |
| Blocky402 native HBAR (`0.0.0`) x402 settlements (`api.testnet.blocky402.com`) | **8% Oracle Spike B2** — injects an 8% single-feed price anomaly tagged `chaos-injected` to test Bonzo-style oracle guards on demand |
| Native Hedera Scheduled Transactions (`ScheduleCreate`, `ScheduleSign`, `ScheduleDelete`) + `RETURN_BYTES` | **High-Value > Cap C** — widens drawdown budget cleanly to guarantee `S* > risk.max_notional` for demonstrating live HITL escalation |
| HCS audit topic messages (`0.0.11740516`), Mirror Node readback, and ERC-8004 `ReputationRegistry` writes | **Custom Chaos** — allows judges to supply custom fake headlines or custom spike percentages (`0.1%–100%`) |
| Ethereum Sepolia ENSv2 dynamic resolution (`?fresh=1`), ENSIP-25/26 bindings, and live `EACUnauthorizedAccountRoles` revert transactions | Every chaos cycle is permanently tagged with its exact `chaosMode` inside the immutable HCS audit JSON |
| Pyth Pro Lazer, Chainlink Hedera EVM, Kraken/Coinbase 1h candles, and CoinDesk/CoinTelegraph/Decrypt RSS feeds | — |

### Engineering Design Notes

- **SaucerSwap V3 + V2 Pairing:** Unfilled SaucerSwap V3 resting limit orders live off-chain until settled by `PartialFillLimitOrderReactor`. Reading live V3 orderbook depth/imbalance for microstructure perception while settling approved swaps through **SaucerSwap V2 SwapRouter (`0.0.1414040`)** guarantees a confirmed HashScan settlement transaction on every approved trade.
- **No Paused or Partner-Gated Dependencies:** Deliberately omits paused Bonzo Lend contracts and partner-only Hedera Agent Accounts preview APIs, building live today on production HAK v4 `AbstractPolicy`, Native Scheduled Transactions, and `RETURN_BYTES`.
- **8-Decimal Tinybars & US-Friendly Volatility Feeds:** All Hedera EVM & `@x402/hedera` HBAR values enforce 8-decimal tinybars (`1 HBAR = 10^8 tinybars`, guarded in `shouldBlockPostCoreAction`). Realized volatility prioritizes US/global serverless-friendly 1-hour candles (Kraken OHLC → Coinbase → Binance → 24h-downsampled CoinGecko) so Vercel US deployments never suffer geo-block volatility distortion.

---

## Further Documentation

- [`docs/01-project-overview.md`](docs/01-project-overview.md) — Concept guide, worked numerical case studies, judge Q&A playbook, and 5-minute demo storyboard.
- [`docs/02-technical-architecture.md`](docs/02-technical-architecture.md) — Full Zod schemas, HAK v4 & Blocky402 runtime gotchas, and verified build progress ledger.
