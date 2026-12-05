export const RISK_DEFAULTS = {
  /** Dual-oracle divergence hard ceiling (Bonzo-style anomaly guard) */
  MAX_ORACLE_DIVERGENCE_PCT: 5.0,
  /** Jensen-Shannon disagreement penalty coefficient (lambda) */
  LAMBDA_DISAGREEMENT: 0.60,
  /** Red-Team adversarial risk penalty coefficient (gamma) */
  GAMMA_REDTEAM: 0.85,
  /** Volatility scaling factor normalizing decimal sigma (e.g., 0.042 -> 4.2 risk units) */
  VOLATILITY_SCALE_K: 100.0,
  /** Prevents division-by-zero / oversizing in ultra-flat markets */
  MIN_VOLATILITY_FLOOR: 0.015,
  /** Absolute hard ceiling in USD even for HITL-escalated trades (S_max) */
  HARD_POSITION_CAP_USD: 1000.0,
  /** Default autonomy ceiling fallback only if ENSv2 policy not yet provided in unit tests */
  DEFAULT_MAX_AUTONOMOUS_NOTIONAL_USD: 250.0,
  /** Default minimum reward-to-risk ratio floor (overridden dynamically by ENSv2 risk.min_rr) */
  DEFAULT_MIN_REWARD_TO_RISK: 2.0,
  /** Default x402 corroboration fee in USD (~0.25 HBAR via Blocky402) */
  X402_FEE_USD: 0.05,
  /** Minimum bounded weight for any strategist desk */
  MIN_AGENT_WEIGHT: 0.10,
  /** Maximum bounded weight for any single strategist desk */
  MAX_AGENT_WEIGHT: 0.60,
  /** Max allowed relative error (%) when verifying LLM provenance numbers against raw snapshot */
  PROVENANCE_TOLERANCE_PCT: 0.5,
  /** Allowed timestamp drift (seconds) when matching [src:...@ts] provenance tags */
  PROVENANCE_MAX_TS_DRIFT_SEC: 600,
} as const;
