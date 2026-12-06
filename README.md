<p align="center">
  <img src="docs/assets/banner.png" alt="Verdict Swarm — The Adversarial DeFi Execution Harness" width="100%" />
</p>

<p align="center">
  <strong><a href="https://verdict-swarm.vercel.app">Live Command Center</a></strong> &nbsp;·&nbsp;
  <a href="https://verdict-swarm.vercel.app/how-it-works">Visual Walkthrough</a> &nbsp;·&nbsp;
  <a href="https://verdict-swarm.vercel.app/api/x402/underwrite">Public x402 API</a> &nbsp;·&nbsp;
  <a href="https://hashscan.io/testnet/topic/0.0.11740516">HCS Audit Stream</a> &nbsp;·&nbsp;
  <a href="https://sepolia.etherscan.io/address/0xa89a3Db7A00909BE882a5c65d55210a24e37885E">ENSv2 Resolver</a>
</p>

---

> **DeFi does not need agents that trade faster; it needs an adversarial harness that proves when *not* to trade.**

**Verdict Swarm** is a four-stage adversarial DeFi execution harness on **Hedera Testnet** with cross-chain governance on **Ethereum Sepolia ENSv2**. Three isolated Gemini desks propose provenance-tagged trades blind to each other, a **100% deterministic TypeScript Red-Team Critic** tries to falsify them—paying for external corroboration via **Blocky402 (x402)** only when Expected Value of Information exceeds the fee—and **pure TypeScript math + Hedera Agent Kit v4 `AbstractPolicy`** decides whether to execute autonomously on **SaucerSwap**, escalate to a **Native Hedera Scheduled Transaction**, or hard-block the trap while anchoring proof to **HCS** and slashing the fooled agent's **ERC-8004** reputation.

<p align="center">
  <img src="docs/assets/demo-trap-blocked.png" alt="Split-screen battleground: Naive Single-Agent Bot falls for 8.47% oracle spike while Verdict Swarm blocks at $0.00 x402 spend" width="100%" />
</p>
<p align="center">
  <sub><strong>Live Split-Screen Battleground:</strong> Under a labeled 8% oracle-spike chaos trigger, the unguarded Naive Bot chases the spoofed print (<code>-$14.40</code>), while Verdict Swarm catches the <code>8.47% &gt; 5.0%</code> cross-oracle divergence inside HAK v4 <code>AbstractPolicy</code> at <code>$0.00</code> x402 spend and anchors proof to HCS.</sub>
</p>

### Try It Live in 60 Seconds

Open **[verdict-swarm.vercel.app](https://verdict-swarm.vercel.app)** (or start with the visual **[How It Works](https://verdict-swarm.vercel.app/how-it-works)** page):

1. **Zero-Hardcode ENSv2 Hydration:** Top header resolves `verdictswarm.eth`, `$250` autonomy cap, and `4/4 ENSIP-25` bindings live from Ethereum Sepolia.
2. **Clean Execution (`Run Live Cycle (A)`):** Watch the 6-stage SSE pipeline run 3 blind desks, click any `[src:...]` tag to inspect `0.0000%` provenance error, and verify live Blocky402, SaucerSwap V2, and HCS HashScan receipts.
3. **Adversarial Traps (`Fake Headline B1` & `8% Oracle Spike B2`):** Watch the Naive Bot lose money in vermilion while Verdict Swarm refutes B1 via paid Blocky402 RSS corroboration (slashing only `event`'s ERC-8004 weight) and kills B2 for **`$0.00` x402 spend**.
4. **Unbreakable Governance (`High-Value > Cap C` & `Test EAC Revert`):** Escalates above `$250` into a live Hedera `ScheduleId` + `RETURN_BYTES` multisig, then proves a compromised agent attempting to raise `risk.max_notional` to `$50,000` reverts on Sepolia with `EACUnauthorizedAccountRoles`.

---

## Why Single-Agent Trading Bots Get Wrecked

| 2026 Failure Mode | What Happens to a Normal Bot | How Verdict Swarm Neutralizes It |
| :--- | :--- | :--- |
| **Information Injection** | Fabricated breaking news triggers synchronized losing buys before verification. | News-blind Macro + Orderbook desks spike Jensen-Shannon Divergence ($D_{\text{JS}}$); EVOI-gated Blocky402 checks independent CoinTelegraph + Decrypt RSS wires with anti-collision semantic verification and fails closed. |
| **Single-Oracle Spoofing** | An anomalous print on one venue (e.g. Bonzo-style 8% spike) triggers a catastrophic fill. | Free cross-oracle audit compares independent HBAR spot vs. Chainlink Hedera EVM vs. SaucerSwap V3 mid-price. Spreads `> 5.0%` hard-block at **`$0.00` x402 spend** inside HAK v4 `AbstractPolicy`. |
| **Hallucinated Precision & Sycophantic Debate** | LLMs invent numbers behind real citations, or freeform "bull vs. bear" chats converge on bad trades. | Every numeric claim requires `[src:<provider>:<key>@<ts>]` verified within `0.5%` and `<= 600s` drift against the SHA-256 `MarketSnapshot`. Red-Team is pure deterministic TypeScript; LLMs never size or sign. |

---

## Verified On-Chain Proof Index

Every integration below is live on **Hedera Testnet (Chain ID `296`)** and **Ethereum Sepolia (Chain ID `11155111`)** — zero mocked transactions, zero hardcoded ENS records, **`112/112` passing Vitest unit & policy tests**.

| Track / Criteria | Live Implementation | Verifiable On-Chain Proof |
| :--- | :--- | :--- |
| **Hedera Core DeFi Execution** | Live **SaucerSwap V3** public orderbook perception (`/books`, `/depth/:id`) + guaranteed on-chain **SaucerSwap V2** `exactInputSingle` settlement (`0.0.1414040`) | [SaucerSwap V2 Live Swap Tx](https://hashscan.io/testnet/transaction/0.0.11726910-1796482245-055309372) |
| **HAK v4 Policies & Hooks** | 2-argument `AbstractPolicy` (`VerdictSwarmGuardrailPolicy`), `BaseTransactionTool` / `BaseQueryTool` wrappers, 8-decimal tinybar ceiling (`<= 5 HBAR`), `HcsAuditTrailHook` | [`src/hedera/policies.ts`](src/hedera/policies.ts) · [`src/hedera/tools.ts`](src/hedera/tools.ts) |
| **Human-in-the-Loop (HITL)** | Trades `> risk.max_notional` create a **Native Hedera Scheduled Transaction**, expose frozen HAK v4 `RETURN_BYTES`, and survive Vercel cold starts via Mirror Node hydration | [Co-Signed Schedule `0.0.11747281`](https://hashscan.io/testnet/schedule/0.0.11747281) · [Deleted Schedule `0.0.11748747`](https://hashscan.io/testnet/schedule/0.0.11748747) |
| **Multi-Oracle Price Feeds** | **Pyth Pro (Lazer)** 200ms cross-asset feeds (`VOO`, `QQQ`, `XAU`, `EUR`, `BTC`, `ETH`) + independent HBAR spot (`Kraken → Coinbase → CoinGecko → Binance`) + **Chainlink Hedera EVM** | [`src/perception/pyth.ts`](src/perception/pyth.ts) · [`src/perception/chainlink.ts`](src/perception/chainlink.ts) |
| **x402 Paid Data (Blocky402)** | EVOI-gated `@x402/fetch` + `@x402/hedera` settling native HBAR (`0.0.0`) via `api.testnet.blocky402.com` for internal corroboration + public underwriting | [Corroboration Tx](https://hashscan.io/testnet/transaction/0.0.7162784-1796479733-073770611) · [Underwrite Tx](https://hashscan.io/testnet/transaction/0.0.7162784-1796531410-964097247) · [Live `/api/x402/underwrite`](https://verdict-swarm.vercel.app/api/x402/underwrite) |
| **HCS Immutable Audit Trail** | Structured JSON decision ledger written on every `APPROVE_AUTONOMOUS`, `ESCALATE_HITL`, and `DECLINE` verdict and streamed back via Mirror Node | [HCS Topic `0.0.11740516`](https://hashscan.io/testnet/topic/0.0.11740516) |
| **ERC-8004 + HCS-14 Identity** | 4 Hedera ERC-8004 NFTs (`#323` Macro, `#324` Event, `#325` Orderbook, `#326` Red-Team) + HCS-14 `uaid:aid:...` + parallel HCS-anchored `ReputationRegistry` weight updates | [ERC-8004 Feedback Tx](https://hashscan.io/testnet/transaction/0x4966c5e027574ef063543551891f7dbff4b0e89cb6a13c07afd9a5c5c9e89367) |
| **ENSv2 AI Agents (Sepolia)** | `verdictswarm.eth` + 4 subnames on `PermissionedResolver`, 4/4 bidirectional **ENSIP-25** bindings to Hedera ERC-8004, live **ENSIP-26** Vercel endpoints, dynamic `risk.*` caps, and live **EAC** revert | [PermissionedResolver](https://sepolia.etherscan.io/address/0xa89a3Db7A00909BE882a5c65d55210a24e37885E) · [Live EAC Revert Tx](https://sepolia.etherscan.io/tx/0x9f21a275ff95186c51c628a9f178263ff6158b77a4f322ba472d56b8ee1bcd4f) |

---

## Architecture: Four-Layer Separation of Powers

**`LLMs Reason → Red-Team Falsifies → Math Decides → Hedera Proves`**

```mermaid
flowchart TD
    subgraph L1["Layer 1: Live Perception (SHA-256 Snapshot Plane)"]
        P1["Pyth Pro Lazer (VOO, QQQ, XAU, EUR, BTC, ETH) + Independent HBAR Spot"]
        P2["Chainlink Hedera EVM (HBAR/USD, BTC/USD, ETH/USD)"]
        P3["SaucerSwap V3 Orderbook (/books, /depth) + 24h 1h Candles"]
        P4["Live CoinDesk RSS Wire + Labeled Chaos Test Harness"]
    end

    subgraph L2["Layer 2: Blind Strategist Desks & Deterministic Red-Team"]
        S1["Macro Desk (macro.verdictswarm.eth #323)"]
        S2["Event Desk (event.verdictswarm.eth #324)"]
        S3["Orderbook Desk (orderbook.verdictswarm.eth #325)"]
        RT["Deterministic TS Red-Team & EVOI Gate (redteam.verdictswarm.eth #326)"]
        X402["Blocky402 x402 Corroboration (/api/x402/corroborate · 0.25 HBAR)"]
    end

    subgraph L3["Layer 3: Deterministic Math Hub & HAK v4 Policy Engine"]
        DM["Pure TS Sizing Engine (ERC-8004 Weights, JSD, Realized Vol, 2:1 R:R, S*)"]
        POL["HAK v4 AbstractPolicy + BaseTransactionTool + HcsAuditTrailHook"]
        ENS["Sepolia ENSv2 PermissionedResolver (risk.max_notional, risk.min_rr, EAC)"]
    end

    subgraph L4["Layer 4: Three-Tier Hedera Settlement & Proof"]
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

1. **LLMs Never Size or Sign:** Strategists ([`src/agents/strategists.ts`](src/agents/strategists.ts)) run `gemini-3.5-flash-lite` via Vercel AI SDK v7 structured outputs with strict per-desk information isolation. Raw geometry flows unaltered into pure TypeScript ([`src/core/sizing-engine.ts`](src/core/sizing-engine.ts)); only HAK v4 `BaseTransactionTool` wrappers touch signers.
2. **Single Policy Path (`UI = Agent`):** Autonomous `Auto-Run 60s`, interactive dashboard cycles (`/api/cycle/{stream,run}`), HITL approve/reject (`/api/hitl/{approve,reject}`), and external underwriting (`/api/x402/underwrite`) all pass through the exact same `DeterministicHub` + `VerdictSwarmGuardrailPolicy`.
3. **Zero Hardcoded ENSv2 Governance:** `risk.max_notional`, `risk.min_rr`, `hedera.hcs_topic`, ENSIP-25 bindings, and ENSIP-26 endpoints resolve dynamically from Sepolia ([`src/ens/resolver.ts`](src/ens/resolver.ts)). EAC delegates only `agent.status` to the agent key—any attempt to raise `risk.max_notional` reverts on-chain.
4. **Serverless Cold-Start Resilience:** Pending HITL schedules reconcile directly from Hedera Mirror Node + HCS (`reconcileHitlQueueFromChain` in [`src/hedera/hitl-store.ts`](src/hedera/hitl-store.ts)), verifying Mirror Node ownership and memo fields across Vercel cold starts.

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/demo-autonomous-approve.png" alt="Live Autonomous Approval on Hedera Testnet" width="100%" />
      <sub><strong>Tier 1 — Autonomous Execution (<code>S* &le; $250</code>):</strong> <code>9/9</code> provenance claims verified, EVOI opens Blocky402 (<code>0.25 HBAR</code>), and SaucerSwap V2 executes live on HashScan.</sub>
    </td>
    <td width="50%">
      <img src="docs/assets/demo-hitl-escalation.png" alt="Live HITL Scheduled Transaction Escalation on Vercel" width="100%" />
      <sub><strong>Tier 2 — HITL Escalation (<code>S* &gt; $250</code>):</strong> Computed size <code>$417.99</code> breaches the live Sepolia ENSv2 cap, creating a native Hedera <code>ScheduleId</code> + inspectable <code>RETURN_BYTES</code> payload.</sub>
    </td>
  </tr>
</table>

<details>
<summary><strong>Codebase Map (7 Layers · Click to Inspect)</strong></summary>

| Directory | Responsibility | Key Files |
| :--- | :--- | :--- |
| [`src/core/`](src/core/) | Pure deterministic TS math & validation (zero network, zero LLM) | `provenance.ts`, `evoi.ts`, `jsd.ts`, `volatility.ts`, `reputation.ts`, `sizing-engine.ts`, `ens-policy.ts` |
| [`src/perception/`](src/perception/) | Live market & news plane producing SHA-256 `MarketSnapshot` | `pyth.ts`, `chainlink.ts`, `saucerswap-v3-feed.ts`, `news-feed.ts`, `rss-parser.ts`, `snapshot.ts` |
| [`src/agents/`](src/agents/) | 3 blind Gemini desks, Naive Bot comparator, deterministic TS Red-Team | `prompts.ts`, `strategists.ts`, `naive-comparator.ts`, `red-team.ts` |
| [`src/x402/`](src/x402/) | Blocky402 v2 client (native HBAR `0.0.0`), anti-collision corroborator & public underwrite | `blocky402-client.ts`, `blocky402-gate.ts`, `corroborator.ts`, `underwrite-handler.ts` |
| [`src/hedera/`](src/hedera/) | HAK v4 `AbstractPolicy`, `BaseTransactionTool` wrappers, SaucerSwap V2, HITL, HCS, ERC-8004 | `policies.ts`, `tools.ts`, `saucerswap-v2-exec.ts`, `hitl.ts`, `hitl-store.ts`, `hcs-audit.ts`, `erc8004.ts` |
| [`src/ens/`](src/ens/) | Ethereum Sepolia ENSv2 `PermissionedResolver` & live EAC revert proof | `client.ts`, `resolver.ts`, `eac-proof.ts` |
| [`src/orchestrator/`](src/orchestrator/) | Single shared 6-stage pipeline driving SSE, JSON API, and Auto-Run | `run-cycle.ts` |

</details>

---

## Economic Model

### 1. EVOI Rational Paid-Data Gate ([`src/core/evoi.ts`](src/core/evoi.ts))

Before spending a single tinybar via Blocky402 (`0.25 HBAR`, nominal fee $c_{\text{x402}} = \$0.05$), Red-Team runs all **free checks first** (provenance + cross-oracle divergence) and pays **if and only if**:

$$\text{EVOI} = p_{\text{flip}} \cdot \mathbb{E}\!\left[\text{Loss Avoided} \mid \text{Verify}\right] \cdot S_{\text{cand}} > c_{\text{x402}}$$

| Observed Live Regime | Free Checks | $D_{\text{JS}}$ | EVOI vs. Fee (`$0.05`) | x402 Spend | Outcome |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **Scenario A (Clean Signal)** | Pass (`0.17%` spread, `9/9` tags) | `0.226` | `$0.67 > $0.05` | **PAID** (`0.25 HBAR`) | Corroborated live → SaucerSwap V2 execution |
| **Scenario B1 (Fake Headline)** | Pass (`0.29%` spread) | `0.216` | `$3.32 > $0.05` | **PAID** (`0.25 HBAR`) | RSS wires refute headline → `$350` trap blocked, `event` slashed |
| **Scenario B2 (8% Oracle Spike)** | **FAIL** (`8.47% > 5.0%`) | `0.096` | **`$0.00 <= $0.05`** | **SKIPPED (`$0.00`)** | Trap killed at zero data cost; zero HBAR wasted |

### 2. Deterministic Position Sizing & Reputation Feedback ([`src/core/sizing-engine.ts`](src/core/sizing-engine.ts))

$$S^* = \min\!\left(S_{\max},\; B_{\text{drawdown}} \cdot \frac{\max\!\left(0,\; \sum_{i} w_i c_i - \lambda \cdot D_{\text{JS}} - \gamma \cdot r_{\text{red}}\right)}{\sigma_{\text{realized}} \cdot k_{\text{vol}}}\right)$$

- **ERC-8004 Bounded Weights ($w_i \in [0.10, 0.60]$):** Live `ReputationRegistry` scores normalized via multiplicative bisection ([`src/core/reputation.ts`](src/core/reputation.ts)) — fooled desks lose voting share on-chain without permanent zeroing or monopoly.
- **Disagreement & Risk Penalties:** Weighted normalized $D_{\text{JS}}$ ($\lambda = 0.60$) + Red-Team risk score $r_{\text{red}}$ ($\gamma = 0.85$; `1.0` on any detected attack).
- **Inverse-Volatility Sizing ($\sigma_{\text{realized}}$):** Recomputed directly from 24 hourly HBAR/USD candles (`Kraken → Coinbase → Binance → downsampled CoinGecko`, floor `0.015`, $k_{\text{vol}} = 100$) — doubling volatility cuts $S^*$ strictly in half.
- **Hard Floors & Routing:** Any violation of oracle divergence (`<= 5%`), Reward-to-Risk (`>= risk.min_rr`), provenance (`100%`), or drawdown budget forces `DECLINE` ($S^* = 0$). Valid trades route to `APPROVE_AUTONOMOUS` ($S^* \le \$250$) or `ESCALATE_HITL` ($S^* > \$250$).

### 3. Why Continuous Adversarial Auditing Requires Hedera & Self-Funding x402 API

| Per-Cycle Operation | Hedera Cost / Profile | Why It Matters |
| :--- | :--- | :--- |
| **HCS Verdict Trace** (every cycle, including rejections) | `~$0.0001` USD fixed | `$1` funds `~10,000` cryptographically audited cycles. |
| **EVOI-Gated x402 Corroboration** | `0.25 HBAR` conditional | Zero fixed data SaaS burn; `$0` spent when free checks catch traps. |
| **HITL Multisig Escalation** | Native `ScheduleCreate` / `ScheduleSign` | Protocol-native multisig without deploying custom vault contracts. |
| **Settlement & Ordering** | `~3s` finality, fair ordering | Prevents mempool sandwiching between oracle audit and SaucerSwap swap. |

**Self-Funding Revenue Path (Live):** External trading agents can pay **`0.25 HBAR`** via Blocky402 to our public **[`/api/x402/underwrite`](https://verdict-swarm.vercel.app/api/x402/underwrite)** endpoint to run their own proposed trades through Verdict Swarm's exact multi-oracle and HAK v4 policy engine:

```bash
# 1. Inspect service schema & pricing (HTTP 200)
curl -s https://verdict-swarm.vercel.app/api/x402/underwrite

# 2. Submit an unpaid candidate trade -> returns HTTP 402 + ExactHederaScheme PAYMENT-REQUIRED header
curl -i -X POST https://verdict-swarm.vercel.app/api/x402/underwrite \
  -H "Content-Type: application/json" \
  -d '{"direction":"LONG","entryPrice":0.045,"targetPrice":0.055,"stopLossPrice":0.040,"notionalUsd":120}'
```

---

## Honest Live vs. Chaos Simulation Boundary

| 100% Live On-Chain / Real Data (Zero Mocking) | Explicitly Badged `[CHAOS TEST HARNESS]` |
| :--- | :--- |
| SaucerSwap V3 orderbook depth (`/books`, `/depth/:id`) & SaucerSwap V2 AMM swaps (`0.0.1414040`) | **Fake Headline B1** — injects an unverified breaking headline (`isChaosInjected: true`) to test Information Injection on demand |
| Blocky402 native HBAR (`0.0.0`) x402 settlements (`api.testnet.blocky402.com`) | **8% Oracle Spike B2** — injects an 8% single-feed price anomaly (`chaos-injected`) to test cross-oracle guards on demand |
| Native Hedera Scheduled Transactions (`ScheduleCreate`, `ScheduleSign`, `ScheduleDelete`) + `RETURN_BYTES` | **High-Value > Cap C** — widens drawdown budget cleanly so valid trades breach the live Sepolia cap into HITL |
| HCS audit messages (`0.0.11740516`), Mirror Node readback, and ERC-8004 `ReputationRegistry` writes | **Custom Chaos** — lets judges test arbitrary custom fake headlines or spike percentages (`0.1%–100%`) |
| Ethereum Sepolia ENSv2 dynamic resolution (`?fresh=1`), ENSIP-25/26, and live `EACUnauthorizedAccountRoles` revert | Every chaos run is permanently tagged with its exact `chaosMode` inside the immutable HCS audit JSON |

---

## Future Scope & Mainnet Path

Verdict Swarm is engineered with clean protocol boundaries so each post-hackathon upgrade drops in without rewriting the core risk engine:

1. **Hedera Mainnet (`295`) Cutover:** Our Dec 6 live RPC preflight confirmed `api.blocky402.com/supported` is live on Hedera Mainnet (`295`), while ERC-8004 `IdentityRegistry` bytecode is currently `0x` on `295`. Once ERC-8004 deploys on Hedera Mainnet, switching `HEDERA_NETWORK=mainnet` activates mainnet SaucerSwap V2, HCS, Blocky402, and mainnet ERC-8004 with zero architectural changes.
2. **Hedera Agent Accounts Custody Upgrade:** Intentionally omitted partner-only Hedera Agent Accounts preview APIs (and paused Bonzo Lend) to ship 100% live today; once Agent Accounts enters public testnet/mainnet (Q1 2027), our `BaseTransactionTool` boundary swaps cleanly to protocol-native account-level guardrails.
3. **Multi-Asset & Authenticated SaucerSwap V3 Execution:** Expand beyond HBAR/USDC to multi-pair cross-asset baskets and authenticated SaucerSwap V3 limit-order execution once V3 testnet orderbooks stabilize.
4. **Decentralized Multi-Evaluator Risk Underwriting Network:** Evolve `/api/x402/underwrite` into an open, self-funding committee where multiple independent staked evaluators attest to trade underwriting verdicts on ERC-8004 + HCS.

---

<details>
<summary><strong>Local Setup, Testnet Provisioning & Verification (112/112 Vitest Tests)</strong></summary>

### Prerequisites
- **Node.js `22.x`** and **`pnpm 9.x`**
- **3 Hedera Testnet ECDSA accounts** ([portal.hedera.com](https://portal.hedera.com)): Operator (`HEDERA_ACCOUNT_ID`), Human Co-Signer & independent ERC-8004 Evaluator (`HEDERA_HUMAN_ACCOUNT_ID`), and x402 Receiver (`X402_RECEIVER_ACCOUNT_ID`)
- **2 Ethereum Sepolia wallets** funded with Sepolia ETH: Risk Admin (`SEPOLIA_ADMIN_PRIVATE_KEY`) and Restricted Agent (`SEPOLIA_AGENT_PRIVATE_KEY`)
- **API keys:** Google Gemini (`GOOGLE_GENERATIVE_AI_API_KEY`) and Pyth Pro (`PYTH_API_KEY`)

### 1. Install & Configure
```bash
git clone https://github.com/pranav2564/Verdict-Swarm.git
cd Verdict-Swarm
pnpm install
cp .env.example .env.local
```

| Group | Required Variables | Purpose |
| :--- | :--- | :--- |
| **LLM & Oracles** | `GOOGLE_GENERATIVE_AI_API_KEY`, `PYTH_API_KEY`, `PYTH_LAZER_URL` | 3 isolated Gemini strategists + Naive comparator + Pyth Pro 200ms feeds |
| **Hedera Testnet** | `HEDERA_NETWORK=testnet`, `HEDERA_RPC_URL`, `HEDERA_MIRROR_NODE_URL`, `HEDERA_ACCOUNT_ID`, `HEDERA_PRIVATE_KEY`, `HEDERA_HUMAN_ACCOUNT_ID`, `HEDERA_HUMAN_PRIVATE_KEY`, `X402_RECEIVER_ACCOUNT_ID`, `BLOCKY402_FACILITATOR_URL` | SaucerSwap V2 swaps, HITL schedules, Blocky402 x402, HCS logging, ERC-8004 |
| **Provisioned IDs** | `HEDERA_HCS_TOPIC_ID`, `ERC8004_*_AGENT_ID`, `HCS14_*_UAID` | Output by `scripts/setup-hedera.ts` |
| **Sepolia ENSv2** | `SEPOLIA_RPC_URL`, `ENS_PARENT_DOMAIN`, `SEPOLIA_ADMIN_PRIVATE_KEY`, `SEPOLIA_AGENT_PRIVATE_KEY` | `PermissionedResolver`, ENSIP-25/26, dynamic `risk.*` caps, EAC revert |
| **App Origin** | `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` locally or `https://<your-app>.vercel.app` |

### 2. Provision On-Chain Infrastructure (One-Shot)
```bash
pnpm smoke                                  # Verify RPCs, feeds, and wallet balances
pnpm tsx scripts/setup-hedera.ts            # Create HCS topic, mint 4 ERC-8004 NFTs & HCS-14 UAIDs
pnpm tsx scripts/setup-ensv2.ts             # Configure Sepolia ENSv2 subnames, ENSIP-25/26 & EAC roles
```

### 3. Verify & Run Locally
```bash
pnpm typecheck   # Strict TypeScript check (tsc --noEmit)
pnpm test        # 112/112 Vitest unit & HAK v4 policy tests across 16 files
pnpm build       # Production Next.js 15 Turbopack build
pnpm dev         # Launch Command Center at http://localhost:3000
```

> **Next.js + Hedera SDK Note:** [`next.config.ts`](next.config.ts) keeps `@hiero-ledger/sdk`, `@hashgraph/hedera-agent-kit`, `@x402/hedera`, and `@hashgraphonline/standards-sdk` under `serverExternalPackages`, and `pnpm build` uses `next build --turbopack`.

</details>

---

## Documentation

- [`docs/01-project-overview.md`](docs/01-project-overview.md) — Concept guide, worked numerical case studies, and sponsor track alignment.
- [`docs/02-technical-architecture.md`](docs/02-technical-architecture.md) — Canonical Zod schemas, HAK v4 & Blocky402 engineering guardrails, and verified build ledger.
