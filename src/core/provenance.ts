import { RISK_DEFAULTS } from './constants';
import type { MarketSnapshot, StrategistProposal, StrategistRole } from './schemas';

const SOURCE_TAG_REGEX = /^\[src:(pyth|chainlink|saucerswap|news):([A-Za-z0-9_\/-]+)@(\d+)\]$/;

export interface ProvenanceViolation {
  agentRole: StrategistRole;
  sourceTag: string;
  claimedMetric: string;
  reason: string;
}

export interface ProvenanceAuditResult {
  passed: boolean;
  totalClaims: number;
  verifiedClaims: number;
  violations: ProvenanceViolation[];
  hallucinatedAgents: StrategistRole[];
}

function resolveSnapshotMetricValue(
  provider: string,
  key: string,
  snapshot: MarketSnapshot
): { exists: boolean; value?: number; timestamp?: number } {
  if (provider === 'pyth') {
    const quote = snapshot.pyth[key];
    if (!quote) return { exists: false };
    return { exists: true, value: quote.price, timestamp: quote.publishTime };
  }

  if (provider === 'chainlink') {
    const quote = snapshot.chainlink[key];
    if (!quote) return { exists: false };
    return { exists: true, value: quote.price, timestamp: quote.updatedAt || snapshot.timestamp };
  }

  if (provider === 'saucerswap') {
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
      return { exists: true, value: map[key], timestamp: snapshot.timestamp };
    }
    return { exists: false };
  }

  if (provider === 'news') {
    const item = snapshot.news.find((n) => n.id === key);
    if (!item) return { exists: false };
    return { exists: true, timestamp: item.publishedAt };
  }

  return { exists: false };
}

/**
 * Deterministic CLAIR-Fin provenance verifier.
 * Cross-checks every strategist's [src:<provider>:<key>@<timestamp>] tags and numeric claims
 * directly against the immutable MarketSnapshot to detect Hallucinated Precision.
 */
export function verifyProposalsProvenance(
  proposals: readonly StrategistProposal[],
  snapshot: MarketSnapshot,
  tolerancePct: number = RISK_DEFAULTS.PROVENANCE_TOLERANCE_PCT
): ProvenanceAuditResult {
  const violations: ProvenanceViolation[] = [];
  const hallucinatedSet = new Set<StrategistRole>();
  let totalClaims = 0;
  let verifiedClaims = 0;

  for (const proposal of proposals) {
    for (const claim of proposal.claims) {
      totalClaims += 1;
      const match = SOURCE_TAG_REGEX.exec(claim.sourceTag.trim());

      if (!match) {
        hallucinatedSet.add(proposal.agentRole);
        violations.push({
          agentRole: proposal.agentRole,
          sourceTag: claim.sourceTag,
          claimedMetric: claim.claimedMetric,
          reason: 'Malformed provenance tag (expected [src:<provider>:<key>@<timestamp>])',
        });
        continue;
      }

      const [, provider, key, rawTs] = match;
      const tagTs = Number(rawTs);
      const resolved = resolveSnapshotMetricValue(provider, key, snapshot);

      if (!resolved.exists) {
        hallucinatedSet.add(proposal.agentRole);
        violations.push({
          agentRole: proposal.agentRole,
          sourceTag: claim.sourceTag,
          claimedMetric: claim.claimedMetric,
          reason: `Referenced source ${provider}:${key} does not exist in MarketSnapshot`,
        });
        continue;
      }

      // Check timestamp consistency against snapshot or feed publish time
      const refTs = resolved.timestamp ?? snapshot.timestamp;
      const driftVsSnapshot = Math.abs(tagTs - snapshot.timestamp);
      const driftVsFeed = Math.abs(tagTs - refTs);
      if (
        driftVsSnapshot > RISK_DEFAULTS.PROVENANCE_MAX_TS_DRIFT_SEC &&
        driftVsFeed > RISK_DEFAULTS.PROVENANCE_MAX_TS_DRIFT_SEC
      ) {
        hallucinatedSet.add(proposal.agentRole);
        violations.push({
          agentRole: proposal.agentRole,
          sourceTag: claim.sourceTag,
          claimedMetric: claim.claimedMetric,
          reason: `Stale or fabricated timestamp @${tagTs} (snapshot @${snapshot.timestamp})`,
        });
        continue;
      }

      // Check claimedMetric matches the cited [src:<provider>:<key>@<timestamp>] tag
      const expectedMetric = `${provider}:${key}`.toLowerCase();
      const normalizedClaimedMetric = claim.claimedMetric.trim().toLowerCase();
      const metricMatches =
        normalizedClaimedMetric === expectedMetric ||
        (provider === 'saucerswap' &&
          key === 'depth' &&
          normalizedClaimedMetric === 'saucerswap:imbalanceratio');

      if (!metricMatches) {
        hallucinatedSet.add(proposal.agentRole);
        violations.push({
          agentRole: proposal.agentRole,
          sourceTag: claim.sourceTag,
          claimedMetric: claim.claimedMetric,
          reason: `Mismatched claimedMetric "${claim.claimedMetric}" for tag ${provider}:${key}`,
        });
        continue;
      }

      // Check numeric precision — numeric providers (pyth, chainlink, saucerswap) MUST supply claimedValue
      if (resolved.value !== undefined) {
        if (claim.claimedValue === undefined || !Number.isFinite(claim.claimedValue)) {
          hallucinatedSet.add(proposal.agentRole);
          violations.push({
            agentRole: proposal.agentRole,
            sourceTag: claim.sourceTag,
            claimedMetric: claim.claimedMetric,
            reason: `Missing required numeric claimedValue for ${provider}:${key}`,
          });
          continue;
        }
        const denom = Math.max(Math.abs(resolved.value), 1e-9);
        const relErrPct = (Math.abs(claim.claimedValue - resolved.value) / denom) * 100;
        if (relErrPct > tolerancePct) {
          hallucinatedSet.add(proposal.agentRole);
          violations.push({
            agentRole: proposal.agentRole,
            sourceTag: claim.sourceTag,
            claimedMetric: claim.claimedMetric,
            reason: `Hallucinated precision: claimed ${claim.claimedValue} vs actual ${resolved.value} (${relErrPct.toFixed(2)}% error > ${tolerancePct}%)`,
          });
          continue;
        }
      }

      verifiedClaims += 1;
    }
  }

  return {
    passed: violations.length === 0,
    totalClaims,
    verifiedClaims,
    violations,
    hallucinatedAgents: Array.from(hallucinatedSet),
  };
}
