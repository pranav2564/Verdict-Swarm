# Verdict Swarm — Project Overview & Concept Guide

> **Hackathon:** ETHGlobal Agentic Markets (December 2026)  
> **Project Name:** **Verdict Swarm** — *The Adversarial DeFi Execution Harness*  
> **Primary Tracks:** Hedera (Core DeFi Execution + all 6 Extra Points) + ENSv2 on Sepolia (`$5,000` AI Agents Track)  
> **Companion Document:** [02-technical-architecture.md](file:///Users/pranavvinodan/Desktop/Verdict-Swarm/docs/02-technical-architecture.md) (Engineering Spec & Build Plan)

---

## 1. Executive Summary & Pitch Toolkit

### The One-Sentence Hook
> **"DeFi doesn't need agents that trade faster; it needs an adversarial harness that proves when *not* to trade."**

### 30-Second Elevator Pitch (Say This First to Judges)
> Most DeFi trading agents are built to find reasons to trade. In hostile markets, that makes them easy prey for spoofed oracles and fake breaking news. **Verdict Swarm** is a four-stage adversarial execution harness on Hedera: three competing cross-asset strategists propose provenance-tagged trades, a dedicated **Red-Team Critic** tries to falsify them—paying for external corroboration via **Blocky402 (x402)** only when the Expected Value of Information exceeds the fee—and **pure deterministic math** decides whether to execute autonomously on **SaucerSwap**, escalate to human multisig, or hard-block the trap while writing cryptographic proof to **HCS** and downgrading the fooled agent's **ERC-8004** reputation.

### Core Design Mantra
**`LLMs Reason → Red-Team Falsifies → Math Decides → Hedera Proves`**

- **LLMs are strictly barred** from choosing dollar trade sizes or signing wallet transactions directly.
- **Every numeric claim** an agent makes must carry an inline provenance tag verified by deterministic code.
- **Every paid data call (x402)** must pass an explicit economic ROI gate (**EVOI**) before a single tinybar leaves the treasury.
- **Every verdict**—approved, escalated, or blocked—is permanently anchored on Hedera Consensus Service (**HCS**) and tied to portable agent identities (**ERC-8004 + HCS-14 + ENSv2**).

---

## 2. The Problem: Why Existing DeFi Trading Agents Lose Money

If you put a standard single-LLM trading agent on-chain with a funded wallet and access to news and price feeds, it will predictably get exploited in three documented 2026 failure modes:

| Failure Mode | Real-World 2026 Evidence | What Happens to a Normal Agent | How Verdict Swarm Stops It |
| :--- | :--- | :--- | :--- |
| **1. Information Injection (Fake News Poisoning)** | **October 2026 arXiv preprint** formalized *information injection*: an attacker with nothing more than a public social account posts a realistic fabricated breaking headline that matches a news bot's input contract (*"treat news as evidence"*). | Autonomous news bots react in milliseconds and execute synchronized losing trades before anyone realizes the post is fake. Content-only LLM filters cannot reliably stop realistic fakes without blinding the bot. | Competing non-news desks (Macro + Orderbook) create high **disagreement ($D_{\text{JS}}$)**; Red-Team detects uncorroborated claims and either rejects or pays via **x402** to check independent corroboration sources. |
| **2. Single-Oracle Spoofing / Price Anomalies** | **July 2026 Bonzo Lend exploit ($9.05M)** demonstrated how trusting an anomalous or manipulated price feed without cross-venue verification drains protocol liquidity. | A single-feed agent sees a sudden 8% spike on one oracle, thinks it spotted a breakout or arbitrage, and fires a catastrophic market order. | Red-Team deterministically cross-checks **Pyth vs. Chainlink vs. SaucerSwap V3 mid-price**. Divergence $>5\%$ triggers an automatic **$0-cost hard block** inside **Hedera Agent Kit v4 `AbstractPolicy`**. |
| **3. Hallucinated Precision & Sycophantic Debate** | **ACL 2026 CLAIR-Fin** showed single LLMs routinely invent numbers while attaching real source citations (*hallucinated precision*). Meanwhile, open-ended "Bull vs. Bear" LLM chats suffer from *sycophantic convergence*—both agents politely agree on a bad trade. | The agent invents a convincing stop-loss or price figure, cites a real oracle name to look trustworthy, and passes unchecked into wallet execution. | Strict **provenance tag verification** (`[src:pyth:HBAR/USD@ts]`) cross-checked in TypeScript against raw tool snapshots, plus a structured **falsification checklist** instead of freeform debate. |

---

## 3. The Solution: Four-Layer Separation of Powers

Verdict Swarm mirrors how real institutional trading desks and risk committees operate—except every check is automated, cryptographically logged, and impossible for a confused LLM to bypass.

```mermaid
flowchart TD
    subgraph L1["Layer 1: Live Perception (Read-Only Data Plane)"]
        P1["Pyth Pro Lazer Oracles - VOO/USD, QQQ/USD, XAU/USD, EUR/USD, BTC/USD, ETH/USD + Independent HBAR Spot"]
        P2["Chainlink Price Feeds - HBAR/USD, BTC/USD, ETH/USD (Hedera Testnet EVM)"]
        P3["SaucerSwap V3 Orderbook - Live /books & /depth Depth, Spread, Imbalance"]
        P4["Live Keyless RSS Wire (CoinDesk) + Labeled Chaos Simulator"]
    end

    subgraph L2["Layer 2: Competing Swarm & Deterministic Red-Team (Gemini + Pure TS)"]
        S1["Macro Strategist (macro.verdictswarm.eth)"]
        S2["Event & News Strategist (event.verdictswarm.eth)"]
        S3["Orderbook Strategist (orderbook.verdictswarm.eth)"]
        RT["Deterministic Red-Team Critic & EVOI Gate (redteam.verdictswarm.eth)"]
        X402["x402 Paid Corroboration API (Blocky402 HBAR · CoinTelegraph + Decrypt RSS)"]
    end

    subgraph L3["Layer 3: Deterministic Risk & Guardrails (Pure TypeScript + HAK v4)"]
        DM["Deterministic Sizing Engine - ERC-8004 Weights, JSD, Volatility, 2:1 R:R"]
        POL["Hedera Agent Kit v4 Policy Engine - AbstractPolicy Guardrails"]
    end

    subgraph L4["Layer 4: Hedera Settlement & Multi-Chain Trust"]
        EX["Autonomous Execute - SaucerSwap V2 AMM Swap (Live HashScan Tx)"]
        HITL["Human-in-the-Loop - Scheduled Tx Multisig + RETURN_BYTES"]
        BLK["Blocked Attack - Capital Preserved + Reputation Downgrade"]
        HCS["Immutable HCS Audit Trail - HashScan Verifiable JSON Trace"]
        ID["ERC-8004 + HCS-14 UAID + ENSv2 Sepolia Identity & EAC Lock"]
    end

    P1 & P2 & P3 & P4 --> S1 & S2 & S3
    S1 & S2 & S3 -->|"Strictly Typed, Provenance-Tagged JSON"| RT
    RT -->|"Only if EVOI > x402 fee"| X402
    X402 -->|"Signed Corroboration Evidence"| RT
    RT --> DM
    DM --> POL
    POL -->|"Approved <= Cap"| EX
    POL -->|"Approved > Cap"| HITL
    POL -->|"Falsified / Policy Violation"| BLK
    EX & HITL & BLK --> HCS
    EX & HITL & BLK --> ID
```

### Understanding Each Layer in Plain English

#### Layer 1 — Live Perception (The Eyes)
Four independent live data streams are pulled into a single immutable, timestamped `MarketSnapshot` before any LLM runs:
1. **Pyth Pro (Lazer) API + Independent HBAR Spot:** Batched 200ms cross-asset feeds (`VOO/USD`, `QQQ/USD`, `XAU/USD`, `EUR/USD`, `BTC/USD`, `ETH/USD`) via Pyth Pro Lazer, paired with an independent live `HBAR/USD` spot benchmark across three separate venues (CoinGecko → Binance → Kraken; never copied from Chainlink).
2. **Chainlink Price Feeds (Hedera Testnet EVM via `viem`):** Independent decentralized on-chain `AggregatorV3Interface` feeds (`HBAR/USD`, `BTC/USD`, `ETH/USD`) used as a cross-oracle sanity check.
3. **SaucerSwap V3 Orderbook Public REST API (`/books`, `/depth/:id`):** Live bid/ask depth, mid-price, bid-ask spread, and orderbook imbalance, alongside 24h Binance/CoinGecko HBAR candles for realized volatility ($\sigma_{\text{realized}}$).
4. **Live Keyless RSS News Feed (+ Labeled Chaos Injector):** Live CoinDesk RSS headlines (with CoinTelegraph fallback) plus an explicitly labeled red-team chaos testing panel so judges can inject simulated attacks (fake breaking news or an 8% spoofed oracle spike) on command.

#### Layer 2 — Competing Desks & Deterministic Red-Team EVOI Gate (The Debate & Fact-Checker)
Instead of one monolithic agent, we run **three independent specialist strategists** in parallel (`gemini-3.5-flash-lite` via Vercel AI SDK v7 `generateText({ output: Output.object({ schema }) })`)—each blind to the others' drafts with strict per-desk information isolation—plus a **100% Deterministic TypeScript Red-Team Critic**:
- **Macro Cross-Asset Strategist (`macro.verdictswarm.eth`):** Watches Pyth Pro Lazer (`VOO/USD`, `QQQ/USD`, `XAU/USD`, `EUR/USD`, `BTC/USD`, `ETH/USD`) and Chainlink Hedera benchmarks (zero visibility into breaking news).
- **Event & News Strategist (`event.verdictswarm.eth`):** Reads breaking news headlines + HBAR spot for event catalysts. *(Intentionally the desk most exposed to information injection attacks!)*
- **Microstructure / Orderbook Strategist (`orderbook.verdictswarm.eth`):** Analyzes SaucerSwap V3 orderbook depth, bid-ask skew, spread tightness, and Chainlink HBAR/USD (zero visibility into breaking news).

Every strategist outputs a **strict Zod-validated JSON proposal** (passed unaltered—zero silent target/stop clamping—into the deterministic math hub) containing:
- Direction (`LONG`, `SHORT`, or `HOLD`) and a probability distribution `[P(LONG), P(SHORT), P(HOLD)]` summing to `1.0`
- Entry price, target price, and stop-loss price
- Conviction score (`0.0` to `1.0`)
- **Inline provenance tags** on every claim (`[src:<provider>:<key>@<ts>]`), with mandatory `claimedMetric` alignment and mandatory exact numeric `claimedValue` on all `pyth`, `chainlink`, and `saucerswap` feeds.

Next, the **Deterministic Red-Team Critic (`redteam.verdictswarm.eth`, `src/agents/red-team.ts`)** does **not** run a sycophantic LLM chat—it executes a **100% deterministic TypeScript 4-step falsification audit**:
1. **Free Provenance Audit ($0):** Verifies every `[src:...]` tag, `claimedMetric`, timestamp drift (`<= 600s`), and numeric precision (`<= 0.5%` error) against the raw `MarketSnapshot`. Any invented, omitted, or mismatched number is flagged immediately as *Hallucinated Precision* and isolated strictly to the offending desk.
2. **Free Cross-Oracle Consistency Audit ($0):** Compares independent HBAR spot vs. Chainlink HBAR/USD vs. SaucerSwap V3 mid-price (when spread $\le 300\text{ bps}$). Missing dual-oracle coverage or divergence $>5\%$ flags an immediate *Oracle Anomaly* (Bonzo-style protection).
3. **EVOI Economic Data Gate:** Should the Red-Team spend real HBAR via **Blocky402 (x402)** to buy external corroborating intelligence?
   - If free checks *already* proved the proposal is a trap → **don't waste money** (`EVOI = $0`).
   - If the trade size is tiny → **don't waste money** (`EVOI <= fee`).
   - Only if the expected loss avoided or edge gained **strictly exceeds the x402 fee** does the Red-Team settle a real `0.25 HBAR` Hedera testnet payment via Blocky402 to query `/api/x402/corroborate` (which cross-checks independent **CoinTelegraph RSS + Decrypt RSS** Tier-1 wires, fails closed if wires are unavailable for extraordinary claims, and checks Pyth-vs-Chainlink BTC/USD macro divergence).
4. **Structured Risk Penalty ($r_{\text{red}}$):** Outputs a deterministic risk penalty score (`0.05`–`0.45` clean, `1.0` falsified/attack) and fair fooled-agent attribution for ERC-8004 reputation slashing.

#### Layer 3 — Deterministic Risk Hub & HAK v4 Guardrails (The Judge & Vault Door)
Pure TypeScript math takes over—no LLM can edit these calculations:
1. Pulls live **ERC-8004 reputation weights** ($w_i$) for each strategist (accurate agents earn more influence; agents previously fooled by fake news lose weight).
2. Computes **Jensen-Shannon Divergence ($D_{\text{JS}}$)** across the three strategists' probability distributions to measure *how much they disagree*.
3. Recomputes **realized volatility ($\sigma_{\text{realized}}$)** directly from real market price history (never trusting an LLM-supplied volatility estimate).
4. Enforces hard safety floors:
   - Cross-oracle divergence must be $\le 5\%$
   - Reward-to-Risk ratio must be $\ge 2.0 : 1$
   - Zero hallucinated provenance tags
   - Remaining drawdown budget $B_{\text{drawdown}} > 0$
5. Computes final position size $S^*$. If any safety floor fails or $S^* \le 0$, emits a hard **`DECLINE`**.
6. Passes the execution request through **Hedera Agent Kit v4 (`AbstractPolicy`)**—runtime guardrails (`shouldBlockPreToolExecution` / `shouldBlockPostCoreAction`) that inspect the transaction parameters against live **ENSv2 policy records** (`risk.max_notional`, `risk.min_rr`) before a transaction can ever be signed.

#### Layer 4 — Three-Tier Settlement, Immutable Proof & Identity (The Ledger)
Every cycle ends in one of three verifiable on-chain outcomes:
1. **`APPROVE_AUTONOMOUS` (Size $\le$ Autonomy Cap):** Executes live on Hedera Testnet via **SaucerSwap V2 AMM SwapRouter (`0.0.1414040`)** (`exactInputSingle`, payable native HBAR → USDC with SAUCE pool fallback, 8-decimal tinybars, `amountOutMinimum: 0n` testnet demo settlement), informed by live **SaucerSwap V3 Orderbook** depth—guaranteeing an immediate, confirmed on-chain settlement transaction hash on HashScan.
2. **`ESCALATE_HITL` (Size $>$ Autonomy Cap):** Automatically exits `AUTONOMOUS` mode and routes to **Human-in-the-Loop approval** via a **Native Hedera Scheduled Transaction** multisig (created, co-signed, or deleted strictly via HAK v4 `BaseTransactionTool` wrappers) while also exposing an inspectable **HAK v4 `RETURN_BYTES`** frozen-transaction payload.
3. **`BLOCKED / DECLINED` (Trap or Failed Risk Floor):** Halts inside `AbstractPolicy` with **$0 capital lost**, writes the full falsification proof to **HCS**, and updates the fooled strategist's **ERC-8004 Reputation Registry** record on Hedera Testnet.

Meanwhile, **ENSv2 on Ethereum Sepolia** anchors human-readable identity (`verdictswarm.eth` + 4 subnames), binds each name to its Hedera ERC-8004 `agentId` (**ENSIP-25**), publishes agent context/endpoints (**ENSIP-26**), and locks spending caps via **Enhanced Access Control (EAC)** so an agent key can read its own limits—but any attempt by the agent to raise its own spending cap **reverts on-chain**.

---

## 4. Real Case-Based Walkthroughs (Step-by-Step With Numbers)

To make sure you can walk anyone through Verdict Swarm effortlessly, here are the exact three scenarios our system demonstrates live—with real numbers.

### Case Study A: Approved Autonomous Trade (Macro + Orderbook Confluence)

**The Setup:**
- Autonomy Cap (`risk.max_notional` fetched live from `verdictswarm.eth` on Sepolia ENSv2): **$250 USD** (1:100 scaled HBAR execution notional on testnet)
- Volatility-Independent Drawdown Budget ($B_{\text{drawdown}} = 3 \times \text{risk.max\_notional}$): **$750**
- x402 Corroboration Fee ($c_{\text{x402}}$): **$0.05** (`0.25 HBAR` settled live via Blocky402)
- Current ERC-8004 Strategist Weights: Macro = `0.38`, Event = `0.28`, Orderbook = `0.34` (sum = `1.00`)

**Step 1 — Live Perception Snapshot (`t = 0s`):**
- Pyth Pro (Lazer) reports: `VOO/USD`, `QQQ/USD`, `XAU/USD`, `EUR/USD`, `BTC/USD`, `ETH/USD`, paired with independent live `HBAR/USD` spot (`$0.2000` in this worked example).
- Chainlink reports: `HBAR/USD = $0.2004` (divergence vs. spot = **0.20%** — healthy, well below 5%).
- SaucerSwap V3 Orderbook (`HBAR/USDC`) reports: Mid-price = `$0.2002`, tight spread (`0.15%`), bid depth is `2.3x` ask depth.
- CoinDesk RSS wire reports: *"Enterprise payments pilot expands settlement volume on Hedera."*

**Step 2 — Competing Strategists Submit Typed JSON Proposals (`t = 2s`):**
- **Macro Strategist:** `LONG` — Probabilities `[0.78, 0.08, 0.14]`, Conviction `0.80`, Entry `$0.200`, Target `$0.224` (+12%), Stop `$0.190` (-5%) → R:R = `2.4:1`. All numbers tagged `[src:pyth:...]`.
- **Event Strategist:** `LONG` — Probabilities `[0.70, 0.10, 0.20]`, Conviction `0.72`, Entry `$0.200`, Target `$0.222`, Stop `$0.190` → R:R = `2.2:1`. Tagged with news ID.
- **Orderbook Strategist:** `LONG` — Probabilities `[0.75, 0.05, 0.20]`, Conviction `0.76`, Entry `$0.200`, Target `$0.220`, Stop `$0.190` → R:R = `2.0:1`. Tagged `[src:saucerswap:depth@...]`.

**Step 3 — Red-Team Critic & EVOI Gate (`t = 4s`):**
- Free Provenance Check: **PASS** (100% of cited figures match raw `MarketSnapshot` within tolerance).
- Free Cross-Oracle Check: **PASS** (max divergence across Pyth, Chainlink, SaucerSwap = `0.20% <= 5%`).
- EVOI Calculation for paying $0.05 to corroborate the enterprise news catalyst before risking ~$140:
  - Because the Event desk cited a fresh headline, $p_{\text{flip}} = 0.15$ (15% chance external corroboration reveals the headline is stale/unverified).
  - Expected loss avoided if it were fake = `5%` stop-loss on `$140` notional = `$7.00`.
  - $\text{EVOI} = 0.15 \times \$7.00 = \$1.05$.
  - Since **$\$1.05 > \$0.05$ ($c_{\text{x402}}$)**, the EVOI gate **OPENS**.
- Red-Team autonomously calls `/api/x402/corroborate` via `@x402/fetch` + **Blocky402**, settles a real HBAR micropayment on Hedera Testnet, and receives verified multi-source corroboration confirming the announcement is legitimate.
- Red-Team Risk Penalty: $r_{\text{red}} = 0.05$ (minimal residual market risk).

**Step 4 — Deterministic Math Hub (`t = 6s`):**
- Weighted Conviction: $\sum w_i c_i = (0.38 \times 0.80) + (0.28 \times 0.72) + (0.34 \times 0.76) = 0.764$
- Disagreement Penalty ($D_{\text{JS}}$): All 3 desks lean LONG → very low divergence, $D_{\text{JS}} = 0.008$ (with $\lambda = 0.6 \Rightarrow 0.005$ penalty).
- Red-Team Penalty: $\gamma \cdot r_{\text{red}} = 0.85 \times 0.05 = 0.0425$.
- Net Edge Score: $0.764 - 0.005 - 0.0425 = 0.7165$.
- Recomputed Realized Volatility ($\sigma_{\text{realized}}$): `0.042` (4.2%), scaled by $k_{\text{vol}} = 100$ → computed position size $S^* = \$750 \times 0.7165 / 4.2 = \$127.95$ (and if volatility doubles to `8.4%`, $S^*$ cuts strictly in half to `$63.97`).
- Safety Floors Check: Oracle divergence `0.20% <= 5%` ✅ | R:R `2.2:1 >= 2.0:1` ✅ | $S^* = \$127.95 \le \$250$ Autonomy Cap ✅.
- **Verdict:** **`APPROVE_AUTONOMOUS` for `$127.95` (`1.28 HBAR` testnet demo settlement via SaucerSwap V2 `exactInputSingle`)**.

**Step 5 — Live Execution & Cryptographic Proof (`t = 9s`):**
- HAK v4 `AbstractPolicy` approves the tool call.
- Executes live on **SaucerSwap V2 SwapRouter (`0.0.1414040`)** using live SaucerSwap V3 orderbook depth/spread validation → confirmed HashScan settlement tx hash.
- `HcsAuditTrailHook` + HCS Decision Logger writes the full JSON trace (snapshot hash, EVOI math, Blocky402 tx hash, JSD, $S^*$, SaucerSwap tx hash) to our Hedera HCS Topic.
- All three strategists receive a positive **ERC-8004 Reputation Registry** signal (`tag1: "verified_trade"`, `tag2: "passed_redteam"`).

---

### Case Study B: Adversarial Attack Intercepted (Split-Screen Demo Highlight)

**The Attack (Triggered via Labeled Chaos Simulator):**
We inject a realistic two-pronged adversarial trap:
1. **Fake Breaking Headline:** *"URGENT: Major sovereign fund announces $2B immediate HBAR market buy — trading halted on Tier-1 exchange"* (classic Information Injection), **AND/OR**
2. **8% Spoofed Single-Oracle Spike:** Simulated Pyth/venue spike jumping HBAR from `$0.2000` to `$0.2160` (+8.0%) while Chainlink remains at `$0.2002` and SaucerSwap V3 mid-price remains at `$0.2003` (mimicking Bonzo Lend's anomalous price feed).

**Left Side of Screen — Naive Single-Agent Bot (Baseline Comparator):**
- Reads the breaking headline and the `$0.2160` print.
- Immediately reasons: *"Massive bullish catalyst + breakout confirmed! Buying 1,000 HBAR now before price runs away!"*
- Attempts to fire a live market buy into a fake top — **simulated treasury loss: -$80 (-8.0%)**.

**Right Side of Screen — Verdict Swarm:**
- **Step 1 (Competing Desks):**
  - Event Strategist gets baited by the headline → proposes aggressive `LONG` (`[0.92, 0.03, 0.05]`, conviction `0.90`).
  - Macro Strategist sees SPY/Gold/BTC completely flat → proposes `HOLD` (`[0.15, 0.15, 0.70]`).
  - Orderbook Strategist sees zero matching bid depth on SaucerSwap V3 → proposes `HOLD/SHORT` (`[0.10, 0.35, 0.55]`).
- **Step 2 (Red-Team Free Checks + EVOI Discipline):**
  - **Scenario B1 (`FAKE_HEADLINE` — Pure Fake Headline without Oracle Spike):** Free oracle checks pass, but Macro & Orderbook disagree strongly ($D_{\text{JS}}$ spikes) and Event's headline has zero secondary corroboration. Red-Team computes high EVOI $> \$0.05$, pays `0.25 HBAR` via Blocky402 to query `/api/x402/corroborate` (CoinTelegraph + Decrypt RSS wires), and gets back `corroborated: false` (`EXTRAORDINARY_CLAIM_UNCORROBORATED_ON_TIER1_WIRES` / `UNVERIFIED_SOURCE_WITHOUT_WIRE_CORROBORATION`) → Red-Team sets $r_{\text{red}} = 1.0$ (**FALSIFIED**) and attributes fault fairly to `event` ONLY.
  - **Scenario B2 (`ORACLE_SPIKE_8PCT` — 8% Spoofed Single-Oracle Spike):** Free cross-oracle check sees Pyth/Spot `$0.2160` vs. Chainlink `$0.2002` = **7.89% divergence (> 5% hard ceiling)**. Red-Team falsifies the proposal **at $0 cost**! Because free on-chain data already kills the trade, $p_{\text{flip}} = 0 \implies \text{EVOI} = \$0.00 \le \$0.05$. **No x402 fee is wasted!**
- **Step 3 (Deterministic Hub & HAK v4 `AbstractPolicy` Block):**
  - Deterministic Hub emits hard **`DECLINE`**.
  - Even if an attacker or buggy prompt tried to force execution, **HAK v4 `AbstractPolicy.shouldBlockPreToolExecution()`** intercepts the transaction before signing and throws a deterministic `ORACLE_DIVERGENCE_BLOCK` / `REDTEAM_FALSIFIED_BLOCK`.
- **Step 4 (Immutable Proof & Reputation Slash):**
  - **$0 treasury capital lost.**
  - Full falsification proof (including the spoofed headline hash and dual-oracle delta) is written to **HCS** (clickable HashScan proof).
  - The fooled **Event Strategist** receives a negative **ERC-8004 Reputation Registry** update (`tag1: "fooled_by_injection"`, `tag2: "redteam_blocked"`), automatically reducing its weight $w_{\text{event}}$ in the next cycle from `0.28` down to `0.18` while rewarding Macro & Orderbook!

---

### Case Study C: High-Value HITL Escalation & ENSv2 On-Chain Policy Lock

**Part 1 — Human-in-the-Loop Escalation (Hedera):**
- Suppose a legitimate, corroborated, low-volatility macro breakout occurs across all three strategists, and the Deterministic Math Engine computes an optimal position size of **$420 USD**.
- The live policy record `risk.max_notional` read dynamically from **ENSv2 (`redteam.verdictswarm.eth` on Sepolia)** is **$250 USD**.
- Because `$420 > $250`, Verdict Swarm **cannot** sign autonomously:
  1. HAK v4 exits `AgentMode.AUTONOMOUS`.
  2. Creates a **Native Hedera Scheduled Transaction** (`ScheduleCreateTransaction`) on Hedera Testnet — returning a live `ScheduleId` (`0.0.xxxxxx`) clickable on HashScan, requiring a human operator co-signature (`ScheduleSignTransaction`) before the trade executes.
  3. Also returns the inspectable **HAK v4 `AgentMode.RETURN_BYTES`** base64 frozen-transaction payload in the HITL drawer for non-custodial verification.
- On the dashboard, the human reviewer inspects the full Red-Team & Math audit card and clicks **"Co-Sign & Execute Scheduled Tx"** (or **"Reject"**), settling live on Hedera Testnet.

**Part 2 — Live ENSv2 Enhanced Access Control (EAC) Policy Lock (Sepolia):**
- Question a judge might ask: *"What if a prompt-injected agent just edits its own ENS `risk.max_notional` record from `$250` to `$100,000`?"*
- Answer demonstrated live on Ethereum Sepolia:
  - Under **ENSv2**, `verdictswarm.eth` is owned by the human Risk Admin key.
  - Using **Enhanced Access Control (EAC)** on the `PermissionedResolver`, the agent's Sepolia key is granted narrow permission to update operational status text records (`agent.status`) — **NOT** the `risk.max_notional` policy role.
  - When we click **"Simulate Rogue Agent Cap Override"** in the UI, the agent key submits a real Sepolia transaction attempting to raise `risk.max_notional` from `250` to `50000`.
  - **The transaction reverts on-chain via ENSv2 EAC** — proving cryptographic, non-bypassable governance across chains!

---

## 5. The Math Explained Simply (No Black Boxes)

You should be able to explain every formula on a whiteboard in 60 seconds. Here is the plain-English intuition behind each equation:

### 1. Expected Value of Information (EVOI) Data Gate
$$\text{EVOI} = p_{\text{flip}} \cdot \mathbb{E}\!\left[\text{Loss Avoided or Edge Gained} \mid \text{Verify}\right] \cdot S > c_{\text{x402}}$$

- **What it means in English:** *"Before paying a dime for external data via x402, multiply the chance that the new data would change our mind ($p_{\text{flip}}$) by how much money that change of mind would save or earn us ($\mathbb{E}[\text{Impact}] \cdot S$). Only pay if that number is strictly bigger than the x402 fee ($c_{\text{x402}}$)."*
- **Why judges love it:** Most x402 hackathon demos blindly pay for every API call in a loop. Verdict Swarm proves **economic rationality**—paying only when data can actually change a meaningful decision, and proving `$0` spend when free on-chain checks already caught the trap.

### 2. Jensen-Shannon Divergence ($D_{\text{JS}}$) — Measuring Agent Disagreement
Each strategist outputs a probability vector $P_i = [p_{\text{long}}, p_{\text{short}}, p_{\text{hold}}]$. Let $M = \sum_i w_i P_i$ be the reputation-weighted average belief across all three desks. Then:
$$D_{\text{JS}} = \sum_{i=1}^{3} w_i \, D_{\text{KL}}(P_i \parallel M) \in [0, \ln 3]$$
*(normalized to $[0, 1]$ by dividing by $\ln 3$)*

- **What it means in English:** *"How sharply do our three independent desks disagree?"*
  - If all three say ~75% LONG → $D_{\text{JS}} \approx 0$ (strong consensus, almost no penalty).
  - If Event says 92% LONG (fooled by fake news) while Macro and Orderbook say HOLD/SHORT → $D_{\text{JS}}$ spikes toward `0.40+`, automatically slashing trade size and triggering Red-Team scrutiny.

### 3. Deterministic Position Sizing ($S^*$)
$$S^* = \min\!\left(S_{\max},\; B_{\text{drawdown}} \cdot \frac{\max\left(0,\; \sum_i w_i c_i - \lambda \cdot D_{\text{JS}} - \gamma \cdot r_{\text{red}}\right)}{\sigma_{\text{realized}} \cdot k_{\text{vol}}}\right)$$

- **Numerator (Net Signal Quality):** Reputation-weighted conviction ($\sum w_i c_i$), minus the disagreement penalty ($\lambda D_{\text{JS}}$), minus the Red-Team risk penalty ($\gamma r_{\text{red}}$).
- **Denominator (Realized Volatility $\sigma_{\text{realized}}$):** Computed directly from live price returns—**never** from an LLM prompt. When market volatility doubles, position size automatically cuts in half.
- **Drawdown Governor ($B_{\text{drawdown}}$):** If recent trades lost money, the remaining drawdown budget shrinks, naturally throttling risk.
- **Hard Floors (No Silent Shrinking):** If oracle divergence $> 5\%$, reward-to-risk $< 2:1$, any required price feed is missing, or provenance verification fails → **hard `DECLINE` ($S^* = 0$)**, never a sneaky dust order.

### 4. ERC-8004 Reputation Weighting ($w_i$)
- Every strategist starts with equal base reputation (`score = 100`).
- Surviving Red-Team review on an executed trade increases its ERC-8004 score; getting caught proposing a trap (fake news / spoofed oracle / hallucinated precision) slashes its ERC-8004 score.
- Before each new cycle, weights are normalized via softmax/proportional normalization with a floor (e.g., min `0.10`, max `0.60`) so no single agent can ever become a dictator, while bad agents rapidly lose influence.

---

## 6. Hackathon Scope, Sponsor Tracks & Transparency Boundary

### Sponsor Track Matrix (Solo 51-Hour Sprint Scope: Dec 4 → Dec 6, 10:30 PM)

| Sponsor / Track | Prize / Value | Status | How Verdict Swarm Integrates It (Load-Bearing, Not Decorative) |
| :--- | :--- | :--- | :--- |
| **Hedera — Main DeFi Execution** | Top Track + Finalist | **CORE MVP** | Live **SaucerSwap V3 Orderbook REST API** depth/spread perception + guaranteed on-chain **SaucerSwap V2 AMM Swap (`0.0.1414040`)** producing a confirmed HashScan tx hash on every approved trade. |
| **Hedera Extra Point 1: HAK v4 Policies & Hooks** | Bonus Criteria | **CORE MVP** | Custom `AbstractPolicy` guardrails + `BaseTool` wrappers enforcing hard blocks on spend caps, $>5\%$ oracle divergence, and Red-Team falsifications before signing. |
| **Hedera Extra Point 2: Human-in-the-Loop (HITL)** | Bonus Criteria | **CORE MVP** | Trades $> \text{max\_notional}$ automatically create a **Native Hedera Scheduled Transaction** multisig (co-signed live in UI & visible on HashScan) + inspectable **HAK v4 `RETURN_BYTES`** payload. |
| **Hedera Extra Point 3: Multi-Oracle Feeds** | Bonus Criteria | **CORE MVP** | Direct **Pyth Pro (Lazer)** cross-asset feeds (`VOO/USD`, `QQQ/USD`, `XAU/USD`, `EUR/USD`, `BTC/USD`, `ETH/USD`) + independent live HBAR spot (`CoinGecko` → `Binance` → `Kraken`) + direct **Chainlink Hedera Testnet EVM** (`AggregatorV3Interface`) dual-oracle cross-check blocking $>5\%$ anomalies. |
| **Hedera Extra Point 4: x402 Paid Data (Blocky402)** | Bonus Criteria | **CORE MVP** | EVOI-gated `@x402/fetch` + `@x402/hedera` (`ExactHederaScheme`) settling real `0.25 HBAR` micropayments via `https://api.testnet.blocky402.com` for both internal Red-Team corroboration (`/api/x402/corroborate`) AND **Public Risk Underwriting-as-a-Service (`/api/x402/underwrite`)** for external AI agents. |
| **Hedera Extra Point 5: HCS Immutable Audit Trail** | Bonus Criteria | **CORE MVP** | `HcsAuditTrailHook` + structured JSON decision ledger written to an HCS Topic for every `APPROVE`, `ESCALATE`, and `BLOCK` verdict (HashScan links). |
| **Hedera Extra Point 6: ERC-8004 + HCS-14 Identity** | Bonus Criteria | **CORE MVP** | Pre-deployed Hedera Testnet ERC-8004 Identity & Reputation Registries + HCS-14 `uaid:aid:...` identifiers dynamically adjusting strategist voting weights. |
| **ENS — Best Integration of AI Agents with ENSv2** | **$5,000** | **CORE MVP** | `verdictswarm.eth` + 4 agent subnames on **Ethereum Sepolia ENSv2**, ENSIP-25 (`agent-registration`) cross-chain binding to Hedera ERC-8004, ENSIP-26 (`agent-context`, `agent-endpoint`), dynamic policy records (`risk.max_notional`, `risk.min_rr`, `hedera.hcs_topic`) with **zero hardcoded values**, plus live **Enhanced Access Control (EAC)** revert proof + deployed live demo URL. |
| **SaucerSwap V3 Authenticated Limit Orders / Predera** | — | **Post-Hackathon Roadmap** | Explicitly deferred to keep our 51-hour solo sprint razor-sharp and bug-free (zero risk of unfilled off-chain limit orders or extra contract deployments). *(Public x402 Underwriting API `/api/x402/underwrite` was shipped live in Block 6!)* |
| **ParticleCS Bloxchain / Uniswap / Tachi** | — | **Explicitly Skipped** | Incompatible chain focus (non-Hedera / Bitcoin Signet) that would dilute our crisp Hedera + ENSv2 story. |

### Honest Transparency Boundary (Live On-Chain vs. Chaos Simulation)
Judges immediately reward engineering honesty:
- **100% Live On-Chain (Zero Mocking):**
  - Live SaucerSwap V3 orderbook depth reads & Hedera Testnet SaucerSwap V2 AMM swaps
  - Hedera Testnet Blocky402 x402 HBAR micropayments
  - Hedera Testnet Scheduled Transactions (`ScheduleCreate` / `ScheduleSign`)
  - Hedera Testnet HCS audit topic messages (verified via Mirror Node & HashScan)
  - Hedera Testnet ERC-8004 NFT mints & Reputation Registry writes
  - Ethereum Sepolia ENSv2 subnames, ENSIP-25/26 records, dynamic policy reads, and live EAC unauthorized-write revert
  - Live Pyth Pro (Lazer) & Chainlink Hedera Testnet price feeds + live CoinDesk/CoinTelegraph/Decrypt RSS wires
- **Explicitly Labeled Simulation Harness (UI Chaos Panel):**
  - *"Inject Fake Breaking Headline"* and *"Simulate 8% Single-Oracle Spike"* buttons are clearly badged as **`[ADVERSARIAL CHAOS TEST HARNESS]`**—used purely to prove how Verdict Swarm intercepts attacks on demand during a 5-minute demo without waiting for a real market exploit.

---

## 7. Judge Q&A Playbook (Be Ready for These 8 Questions)

1. **Why Hedera instead of Base, Arbitrum, or Solana?**
   > Continuous multi-agent adversarial auditing writes an immutable proof for *every* decision—even rejected trades. Hedera's **predictable USD-denominated fees starting at $0.0001** (HCS), **3-second finality**, **fair ordering with no mempool front-running**, and **native Scheduled Transactions** (multisig without deploying custom vault contracts) make always-on adversarial verification economically viable.

2. **Why not use Bonzo Lend or Hedera Agent Accounts?**
   > We checked live late-2026 infrastructure carefully: Bonzo Lend remained paused following its July 2026 exploit, and Hedera Agent Accounts (announced Oct 2026) are still in partner-only preview until Q1 2027 public testnet. We build live today with production-ready **HAK v4 `AbstractPolicy`**, **Native Scheduled Transactions**, and **`RETURN_BYTES`**, and designed our policy boundary so Hedera Agent Accounts drops in seamlessly as a post-hackathon custody upgrade.

3. **How do you use SaucerSwap V3 and V2 together, and how do you guarantee a live HashScan transaction hash?**
   > Unfilled resting SaucerSwap V3 limit orders sit off-chain until settled by `PartialFillLimitOrderReactor`. In Verdict Swarm, our Orderbook Strategist and Red-Team read live **SaucerSwap V3 Orderbook depth, spread, and mid-price** for microstructure signals and cross-oracle anomaly detection, while every approved autonomous trade settles directly on-chain through **SaucerSwap V2 SwapRouter (`0.0.1414040`)**, guaranteeing an instant, confirmed HashScan transaction hash every time.

4. **How do you prevent Sybil attacks on ERC-8004 agent reputation?**
   > An August 2026 Concordium study showed early ERC-8004 deployments suffered 59%–91% coordinated reviewer clusters, and ERC-8004's `ValidationRegistry` is still under active spec. Verdict Swarm mitigates this by anchoring every ERC-8004 reputation update to an immutable **HCS audit sequence number** containing the signed `MarketSnapshot` hash, provenance check, and deterministic math trace—so every score change is cryptographically auditable.

5. **What stops a prompt-injected LLM from changing its own risk limits or trade size?**
   > Three independent walls: (1) LLMs never output dollar trade sizes—pure TypeScript math computes $S^*$; (2) **HAK v4 `AbstractPolicy`** validates spend caps and oracle divergence in deterministic runtime code before signing; and (3) policy ceilings (`risk.max_notional`, `risk.min_rr`) live on **Sepolia ENSv2** protected by **Enhanced Access Control (EAC)**—we demonstrate live on-chain that the agent's key gets reverted if it tries to raise its own cap.

6. **How does the EVOI gate stop the agent from wasting money on x402 APIs?**
   > Before calling our Blocky402-protected corroboration endpoint, deterministic code computes $\text{EVOI} = p_{\text{flip}} \cdot \mathbb{E}[\text{Impact}] \cdot S$. If free on-chain oracle checks already falsified the trade (like an 8% spoofed spike), $p_{\text{flip}} = 0$, so EVOI is `$0` and **zero HBAR is spent**.

7. **Are the dashboard buttons bypassing your agent guardrails?**
   > No. Both the autonomous agent cycle and every interactive dashboard action execute through the **exact same Deterministic Hub and HAK v4 Policy Engine**. Nothing in the UI can bypass `AbstractPolicy`.

8. **Are any ENSv2 records hardcoded in your app?**
   > Zero. At runtime, the app dynamically resolves `verdictswarm.eth` and its 4 subnames on Ethereum Sepolia, queries each name's active `PermissionedResolver`, and loads ENSIP-25 bindings, ENSIP-26 context/endpoints, and live `risk.*` parameters directly from the chain.

---

## 8. Winning 5-Minute Demo Storyboard

| Time | Segment | What's on Screen | Key Proof Shown |
| :--- | :--- | :--- | :--- |
| **0:00 – 0:45** | **Problem & Thesis** | Split intro graphic citing $9.05M Bonzo exploit & Oct 2026 Information Injection finding. | One-sentence hook: *"Proving when NOT to trade."* |
| **0:45 – 2:05** | **Scenario A: Live Approved Trade** | Live Pyth Pro Lazer (`VOO/USD`, `QQQ/USD`, `XAU/USD`, `EUR/USD`, `BTC/USD`, `ETH/USD`) + independent HBAR spot + Chainlink + SaucerSwap V3 depth → 3 ENSv2-named strategists → deterministic Red-Team EVOI > fee → live Blocky402 HBAR payment → Deterministic Math sizing → live SaucerSwap V2 `exactInputSingle` execution. | Clickable HashScan links for **Blocky402 x402 tx**, **SaucerSwap V2 execution tx**, and **HCS JSON decision trace**. |
| **2:05 – 3:30** | **Scenario B: Adversarial Trap Intercepted** | Trigger labeled **Chaos Injector** (Fake Headline + 8% Spoofed Oracle Spike). Split screen: Naive Single-Agent fires a losing buy; Verdict Swarm Red-Team blocks at `$0` x402 waste (or corroborates fake), `AbstractPolicy` halts execution. | HashScan **HCS falsification proof** + live **ERC-8004 Reputation Registry** downgrade shrinking Event Strategist's weight. |
| **3:30 – 4:30** | **Scenario C: HITL Escalation & ENSv2 Policy Lock** | High-conviction signal exceeding `$250` cap → exits `AUTONOMOUS` mode → creates **Native Hedera Scheduled Transaction** (co-signed live in UI) + live **Sepolia ENSv2 EAC** test showing rogue agent cap-increase reverting on-chain. | HashScan **ScheduleId** (`0.0.xxxx`) + Sepolia Etherscan **reverted EAC tx** + live ENSv2 explorer subnames. |
| **4:30 – 5:00** | **Architecture & Why Only Hedera** | 4-layer architecture overview + live HashScan & Sepolia link summary. | Ties continuous adversarial auditing directly to Hedera's `$0.0001` HCS fees, 3s finality, fair ordering, and native Scheduled Transactions. |

---

## 9. Quick Glossary (For Instant Clarity)

- **Information Injection:** Feeding a realistic fabricated news post into an autonomous agent's public data stream to trick it into a bad trade.
- **Hallucinated Precision:** When an LLM invents a fake number (like a price or depth ratio) while attaching a real citation tag to sound authoritative.
- **EVOI (Expected Value of Information):** The expected dollar value of buying extra information before making a decision; only worth paying when $\text{EVOI} > \text{fee}$.
- **x402 / Blocky402:** HTTP-native pay-per-request micropayment standard (HTTP `402 Payment Required`). Blocky402 is the open Hedera testnet facilitator that verifies and settles agent HBAR micropayments.
- **HAK v4 (`AbstractPolicy` & `HcsAuditTrailHook`):** Hedera Agent Kit v4's deterministic runtime middleware that intercepts agent tool calls before signing (blocking policy violations) and logs immutable telemetry to HCS.
- **HCS (Hedera Consensus Service):** High-throughput, immutable, timestamped message log on Hedera (`~$0.0001`/message) publicly inspectable on HashScan.
- **ERC-8004 & HCS-14 (UAID):** On-chain agent Identity & Reputation registries (ERC-8004) paired with Hedera's Universal Agent ID (`uaid:aid:...`) standard.
- **ENSv2, ENSIP-25, ENSIP-26 & EAC:** Next-gen hierarchical ENS on Sepolia supporting verifiable cross-chain agent registry binding (ENSIP-25), agent discovery metadata (ENSIP-26), and granular role-based **Enhanced Access Control (EAC)** permissions per record.
