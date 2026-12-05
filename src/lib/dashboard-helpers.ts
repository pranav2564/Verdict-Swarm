import { RISK_DEFAULTS } from '@/core/constants';
import type {
  ChaosMode,
  CycleExecutionResultView,
  DecodedReturnBytesSummary,
  HitlReturnBytesPayloadView,
  MarketSnapshot,
  ProvenanceClaim,
  ProvenanceInspectionResult,
  SessionScoreboard,
} from './dashboard-types';

const SOURCE_TAG_REGEX = /^\[src:(pyth|chainlink|saucerswap|news):([A-Za-z0-9_\/-]+)@(\d+)\]$/;

export function formatUsd(value: number | null | undefined, options?: { signed?: boolean; decimals?: number }): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const decimals = options?.decimals ?? 2;
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (value < 0) return `-$${formatted}`;
  if (options?.signed && value > 0) return `+$${formatted}`;
  return `$${formatted}`;
}

export function formatPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value >= 1000) {
    return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (value >= 1) {
    return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  }
  return `$${value.toFixed(4)}`;
}

export function formatPct(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)}%`;
}

export function formatSignedDeltaPct(beforeWeight: number, afterWeight: number): {
  label: string;
  direction: 'up' | 'down' | 'flat';
} {
  const diffPct = (afterWeight - beforeWeight) * 100;
  if (Math.abs(diffPct) < 0.05) {
    return { label: '0.0%', direction: 'flat' };
  }
  const arrow = diffPct > 0 ? '↑' : '↓';
  return {
    label: `${(beforeWeight * 100).toFixed(1)}→${(afterWeight * 100).toFixed(1)}% (${arrow}${Math.abs(diffPct).toFixed(1)}%)`,
    direction: diffPct > 0 ? 'up' : 'down',
  };
}

export function truncateHash(value: string | null | undefined, head = 6, tail = 4): string {
  if (!value) return '—';
  const trimmed = value.trim();
  if (trimmed.length <= head + tail + 3) return trimmed;
  return `${trimmed.slice(0, head)}…${trimmed.slice(-tail)}`;
}

/**
 * Deterministic UTC timestamp formatter (`YYYY-MM-DD HH:MM:SSZ`) — immune to
 * browser locale/timezone drift so SSR and client hydration never disagree.
 */
export function formatUtcTimestamp(unixSecondsOrIso: number | string | null | undefined): string {
  if (unixSecondsOrIso === null || unixSecondsOrIso === undefined || unixSecondsOrIso === '') {
    return '—';
  }
  let ms: number;
  if (typeof unixSecondsOrIso === 'number') {
    ms = unixSecondsOrIso > 1e12 ? unixSecondsOrIso : unixSecondsOrIso * 1000;
  } else if (/^\d+(\.\d+)?$/.test(unixSecondsOrIso.trim())) {
    const num = Number(unixSecondsOrIso.trim());
    ms = num > 1e12 ? num : Math.floor(num * 1000);
  } else {
    ms = Date.parse(unixSecondsOrIso);
  }
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(
    d.getUTCHours()
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}Z`;
}

export function buildHashScanTxUrl(txIdOrHash: string): string {
  const trimmed = txIdOrHash.trim();
  if (trimmed.startsWith('0x')) {
    return `https://hashscan.io/testnet/transaction/${trimmed}`;
  }
  const normalized = trimmed.includes('@')
    ? trimmed.replace('@', '-').replace(/\.(\d+)$/, '-$1')
    : trimmed;
  return `https://hashscan.io/testnet/transaction/${encodeURIComponent(normalized)}`;
}

export function buildHashScanScheduleUrl(scheduleId: string): string {
  return `https://hashscan.io/testnet/schedule/${encodeURIComponent(scheduleId.trim())}`;
}

export function buildHashScanTopicUrl(topicId: string): string {
  return `https://hashscan.io/testnet/topic/${encodeURIComponent(topicId.trim())}`;
}

export function buildSepoliaAddressUrl(address: string): string {
  return `https://sepolia.etherscan.io/address/${encodeURIComponent(address.trim())}`;
}

export function buildSepoliaTxUrl(txHash: string): string {
  return `https://sepolia.etherscan.io/tx/${encodeURIComponent(txHash.trim())}`;
}

/**
 * Client-side mirror of `src/core/provenance.ts` so clicking any strategist's
 * `[src:...]` provenance chip displays exact raw `MarketSnapshot` proof, numeric
 * error %, and timestamp drift.
 */
export function inspectClaimProvenance(
  claim: ProvenanceClaim,
  snapshot: MarketSnapshot,
  tolerancePct: number = RISK_DEFAULTS.PROVENANCE_TOLERANCE_PCT
): ProvenanceInspectionResult {
  const trimmedTag = claim.sourceTag.trim();
  const match = SOURCE_TAG_REGEX.exec(trimmedTag);

  if (!match) {
    return {
      verified: false,
      sourceTag: claim.sourceTag,
      statement: claim.statement,
      claimedMetric: claim.claimedMetric,
      provider: null,
      key: null,
      tagTimestamp: null,
      snapshotTimestamp: snapshot.timestamp,
      timestampDriftSec: null,
      claimedValue: claim.claimedValue ?? null,
      snapshotValue: null,
      relativeErrorPct: null,
      reason: 'Malformed provenance tag (expected [src:<provider>:<key>@<timestamp>])',
      rawContext: 'Unable to parse tag against MarketSnapshot schema.',
    };
  }

  const provider = match[1] as 'pyth' | 'chainlink' | 'saucerswap' | 'news';
  const key = match[2];
  const tagTs = Number(match[3]);

  let exists = false;
  let snapshotValue: number | null = null;
  let refTs = snapshot.timestamp;
  let rawContext = '';

  if (provider === 'pyth') {
    const quote = snapshot.pyth[key];
    if (quote) {
      exists = true;
      snapshotValue = quote.price;
      refTs = quote.publishTime;
      rawContext = `Pyth ${quote.symbol}: $${quote.price} (±$${quote.conf}, source=${quote.feedSource}, publishTime=${quote.publishTime})`;
    }
  } else if (provider === 'chainlink') {
    const quote = snapshot.chainlink[key];
    if (quote) {
      exists = true;
      snapshotValue = quote.price;
      refTs = quote.updatedAt || snapshot.timestamp;
      rawContext = `Chainlink ${quote.symbol}: $${quote.price} (contract=${quote.contractAddress}, round=${quote.roundId})`;
    }
  } else if (provider === 'saucerswap') {
    const ob = snapshot.saucerswapV3;
    const map: Record<string, number> = {
      midPrice: ob.midPrice,
      bestBid: ob.bestBid,
      bestAsk: ob.bestAsk,
      spreadBps: ob.spreadBps,
      bidDepthUsd: ob.bidDepthUsd,
      askDepthUsd: ob.askDepthUsd,
      imbalanceRatio: ob.imbalanceRatio,
      depth: ob.imbalanceRatio,
    };
    if (key in map) {
      exists = true;
      snapshotValue = map[key];
      refTs = snapshot.timestamp;
      rawContext = `SaucerSwap V3 ${ob.pair} (book #${ob.orderbookId}): ${key}=${map[key]} (bid=$${ob.bestBid}, ask=$${ob.bestAsk}, spread=${ob.spreadBps}bps)`;
    }
  } else if (provider === 'news') {
    const item = snapshot.news.find((n) => n.id === key);
    if (item) {
      exists = true;
      refTs = item.publishedAt;
      rawContext = `News [${item.id}] (${item.source}${item.isChaosInjected ? ' · CHAOS INJECTED' : ''}): "${item.headline}"`;
    }
  }

  if (!exists) {
    return {
      verified: false,
      sourceTag: claim.sourceTag,
      statement: claim.statement,
      claimedMetric: claim.claimedMetric,
      provider,
      key,
      tagTimestamp: tagTs,
      snapshotTimestamp: snapshot.timestamp,
      timestampDriftSec: Math.abs(tagTs - snapshot.timestamp),
      claimedValue: claim.claimedValue ?? null,
      snapshotValue: null,
      relativeErrorPct: null,
      reason: `Referenced source ${provider}:${key} does not exist in MarketSnapshot`,
      rawContext: `Key "${key}" not found under snapshot.${provider}.`,
    };
  }

  const driftVsSnapshot = Math.abs(tagTs - snapshot.timestamp);
  const driftVsFeed = Math.abs(tagTs - refTs);
  const minDrift = Math.min(driftVsSnapshot, driftVsFeed);

  if (
    driftVsSnapshot > RISK_DEFAULTS.PROVENANCE_MAX_TS_DRIFT_SEC &&
    driftVsFeed > RISK_DEFAULTS.PROVENANCE_MAX_TS_DRIFT_SEC
  ) {
    return {
      verified: false,
      sourceTag: claim.sourceTag,
      statement: claim.statement,
      claimedMetric: claim.claimedMetric,
      provider,
      key,
      tagTimestamp: tagTs,
      snapshotTimestamp: snapshot.timestamp,
      timestampDriftSec: minDrift,
      claimedValue: claim.claimedValue ?? null,
      snapshotValue,
      relativeErrorPct: null,
      reason: `Stale or fabricated timestamp @${tagTs} (snapshot @${snapshot.timestamp}, drift ${minDrift}s > ${RISK_DEFAULTS.PROVENANCE_MAX_TS_DRIFT_SEC}s)`,
      rawContext,
    };
  }

  const expectedMetric = `${provider}:${key}`.toLowerCase();
  const normalizedClaimedMetric = claim.claimedMetric.trim().toLowerCase();
  const metricMatches =
    normalizedClaimedMetric === expectedMetric ||
    (provider === 'saucerswap' &&
      key === 'depth' &&
      normalizedClaimedMetric === 'saucerswap:imbalanceratio');

  if (!metricMatches) {
    return {
      verified: false,
      sourceTag: claim.sourceTag,
      statement: claim.statement,
      claimedMetric: claim.claimedMetric,
      provider,
      key,
      tagTimestamp: tagTs,
      snapshotTimestamp: snapshot.timestamp,
      timestampDriftSec: minDrift,
      claimedValue: claim.claimedValue ?? null,
      snapshotValue,
      relativeErrorPct: null,
      reason: `Mismatched claimedMetric "${claim.claimedMetric}" for tag ${provider}:${key}`,
      rawContext,
    };
  }

  let relativeErrorPct: number | null = null;
  if (snapshotValue !== null) {
    if (claim.claimedValue === undefined || !Number.isFinite(claim.claimedValue)) {
      return {
        verified: false,
        sourceTag: claim.sourceTag,
        statement: claim.statement,
        claimedMetric: claim.claimedMetric,
        provider,
        key,
        tagTimestamp: tagTs,
        snapshotTimestamp: snapshot.timestamp,
        timestampDriftSec: minDrift,
        claimedValue: null,
        snapshotValue,
        relativeErrorPct: null,
        reason: `Missing required numeric claimedValue for ${provider}:${key}`,
        rawContext,
      };
    }
    const denom = Math.max(Math.abs(snapshotValue), 1e-9);
    relativeErrorPct = Number(((Math.abs(claim.claimedValue - snapshotValue) / denom) * 100).toFixed(4));
    if (relativeErrorPct > tolerancePct) {
      return {
        verified: false,
        sourceTag: claim.sourceTag,
        statement: claim.statement,
        claimedMetric: claim.claimedMetric,
        provider,
        key,
        tagTimestamp: tagTs,
        snapshotTimestamp: snapshot.timestamp,
        timestampDriftSec: minDrift,
        claimedValue: claim.claimedValue,
        snapshotValue,
        relativeErrorPct,
        reason: `Hallucinated precision: claimed ${claim.claimedValue} vs actual ${snapshotValue} (${relativeErrorPct.toFixed(2)}% error > ${tolerancePct}%)`,
        rawContext,
      };
    }
  }

  return {
    verified: true,
    sourceTag: claim.sourceTag,
    statement: claim.statement,
    claimedMetric: claim.claimedMetric,
    provider,
    key,
    tagTimestamp: tagTs,
    snapshotTimestamp: snapshot.timestamp,
    timestampDriftSec: minDrift,
    claimedValue: claim.claimedValue ?? null,
    snapshotValue,
    relativeErrorPct,
    reason:
      relativeErrorPct !== null
        ? `Verified against MarketSnapshot (${relativeErrorPct.toFixed(3)}% error <= ${tolerancePct}% tolerance)`
        : 'Verified source key and timestamp against MarketSnapshot',
    rawContext,
  };
}

/**
 * Aggregates cumulative Naive Single-Agent Bot simulated losses vs Verdict Swarm
 * capital preserved across executed session cycles.
 */
export function computeSessionScoreboard(
  cycles: readonly Pick<
    CycleExecutionResultView,
    'naiveComparator' | 'verdict' | 'redTeam' | 'policyStatus'
  >[]
): SessionScoreboard {
  let naiveCumulativePnlUsd = 0;
  let verdictCapitalPreservedUsd = 0;
  let trapsIntercepted = 0;
  let freeOracleBlocks = 0;
  let x402FeesSavedUsd = 0;

  for (const cycle of cycles) {
    naiveCumulativePnlUsd += cycle.naiveComparator.simulatedPnlImpactUsd;

    const blockedBySwarm =
      cycle.verdict.verdict === 'DECLINE' || cycle.policyStatus === 'BLOCKED_BY_POLICY';

    if (cycle.naiveComparator.fellForTrap && blockedBySwarm) {
      trapsIntercepted += 1;
      verdictCapitalPreservedUsd += cycle.naiveComparator.notionalUsd;
    }

    if (!cycle.redTeam.oracleCheckPassed && !cycle.redTeam.x402Executed) {
      freeOracleBlocks += 1;
      x402FeesSavedUsd += cycle.redTeam.evoiGate.x402FeeUsd;
    }
  }

  return {
    cyclesRun: cycles.length,
    naiveCumulativePnlUsd: Number(naiveCumulativePnlUsd.toFixed(2)),
    verdictCapitalPreservedUsd: Number(verdictCapitalPreservedUsd.toFixed(2)),
    trapsIntercepted,
    freeOracleBlocks,
    x402FeesSavedUsd: Number(x402FeesSavedUsd.toFixed(2)),
  };
}

function base64ToBytes(b64: string): Uint8Array | null {
  const cleaned = b64.trim();
  if (!cleaned || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned) || cleaned.length % 4 !== 0) {
    return null;
  }
  try {
    if (typeof atob === 'function') {
      const bin = atob(cleaned);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    }
    const buf = Buffer.from(cleaned, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  } catch {
    return null;
  }
}

/**
 * Browser-safe decoder for HAK v4 `AgentMode.RETURN_BYTES` frozen transaction payloads.
 */
export function decodeReturnBytesSummary(
  payload: HitlReturnBytesPayloadView | null | undefined
): DecodedReturnBytesSummary | null {
  if (!payload) return null;
  const bytes = base64ToBytes(payload.bytesBase64);
  if (!bytes || bytes.length === 0) {
    return {
      valid: false,
      byteLength: 0,
      hexPreview: 'Invalid base64 payload',
      base64Preview: truncateHash(payload.bytesBase64, 24, 12),
      transactionId: payload.transactionId,
      payerAccountId: payload.payerAccountId,
      type: payload.type,
      expiresAt: payload.expiresAt,
      memo: payload.memo,
    };
  }

  const sliceLen = Math.min(bytes.length, 32);
  let hex = '0x';
  for (let i = 0; i < sliceLen; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  if (bytes.length > sliceLen) {
    hex += '…';
  }

  return {
    valid: true,
    byteLength: bytes.length,
    hexPreview: hex,
    base64Preview: truncateHash(payload.bytesBase64, 36, 16),
    transactionId: payload.transactionId,
    payerAccountId: payload.payerAccountId,
    type: payload.type,
    expiresAt: payload.expiresAt,
    memo: payload.memo,
  };
}

export type CustomChaosValidationResult =
  | {
      ok: true;
      payload: {
        chaosMode: ChaosMode;
        injectedHeadline?: string;
        oracleSpikePercent?: number;
      };
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Validates and normalizes Custom Chaos UI inputs before submitting to
 * `/api/cycle/stream`, preventing accidental empty runs or out-of-range spikes.
 */
export function parseCustomChaosInput(
  headlineInput: string,
  spikeInput: string
): CustomChaosValidationResult {
  const headline = headlineInput.trim();
  const rawSpike = spikeInput.trim();

  if (headline.length > 300) {
    return { ok: false, error: 'Custom headline must be 300 characters or fewer.' };
  }

  let parsedSpike: number | undefined;
  if (rawSpike.length > 0) {
    const n = Number(rawSpike);
    if (!Number.isFinite(n) || n <= 0 || n > 100) {
      return {
        ok: false,
        error: 'Oracle spike % must be a number greater than 0 and at most 100.',
      };
    }
    parsedSpike = Number(n.toFixed(2));
  }

  if (!headline && parsedSpike === undefined) {
    return {
      ok: false,
      error: 'Enter a custom fake headline, an oracle spike %, or both.',
    };
  }

  const chaosMode: ChaosMode =
    headline && parsedSpike !== undefined
      ? 'COMBINED_ATTACK'
      : parsedSpike !== undefined
        ? 'ORACLE_SPIKE_8PCT'
        : 'FAKE_HEADLINE';

  return {
    ok: true,
    payload: {
      chaosMode,
      ...(headline ? { injectedHeadline: headline } : {}),
      ...(parsedSpike !== undefined ? { oracleSpikePercent: parsedSpike } : {}),
    },
  };
}
