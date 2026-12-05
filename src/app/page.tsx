export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col justify-center gap-6 px-6 py-12">
      <div className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
        <span className="h-2 w-2 rounded-full bg-emerald-400" />
        ETHGlobal Agentic Markets · Hedera + ENSv2
      </div>

      <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
        Verdict Swarm
      </h1>

      <p className="max-w-2xl text-lg text-slate-300">
        Adversarial DeFi Execution Harness — LLMs reason, the Red-Team falsifies via
        EVOI-gated x402 corroboration, deterministic math sizes the trade, and Hedera proves
        every verdict on-chain.
      </p>

      <div className="grid gap-4 pt-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Layer 1', title: 'Live Perception', desc: 'Pyth Hermes · Chainlink · SaucerSwap V3 REST' },
          { label: 'Layer 2', title: 'Swarm & Red-Team', desc: '3 Gemini Desks · EVOI Gate · Blocky402 x402' },
          { label: 'Layer 3', title: 'Deterministic Guardrails', desc: 'JSD · Realized Vol · HAK v4 AbstractPolicy' },
          { label: 'Layer 4', title: 'Settlement & Trust', desc: 'SaucerSwap V2 · Scheduled Tx · HCS · ERC-8004 · ENSv2' },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-slate-800 bg-slate-900/60 p-4"
          >
            <div className="text-xs font-semibold uppercase tracking-wider text-sky-400">
              {item.label}
            </div>
            <div className="mt-1 font-semibold text-white">{item.title}</div>
            <div className="mt-1 text-xs text-slate-400">{item.desc}</div>
          </div>
        ))}
      </div>
    </main>
  );
}
