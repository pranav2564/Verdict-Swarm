/**
 * Centralized application base URL resolution preventing `http://localhost:3000`
 * fallbacks from leaking into production Vercel deployments or Sepolia ENSv2 ENSIP-26 records.
 */

function normalizeOrigin(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function isLocalhostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.localhost')
    );
  } catch {
    return true;
  }
}

export function assertPublicHttpsUrl(url: string, context = 'ENSIP-26 endpoint'): string {
  const normalized = normalizeOrigin(url);
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error(`Invalid ${context} URL "${url}". Expected a public https:// URL.`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(
      `Refused non-HTTPS ${context} URL "${normalized}". Set NEXT_PUBLIC_APP_URL to your live https://...vercel.app URL.`
    );
  }
  if (isLocalhostUrl(normalized)) {
    throw new Error(
      `Refused localhost ${context} URL "${normalized}". Set NEXT_PUBLIC_APP_URL to your live https://...vercel.app URL.`
    );
  }
  return normalized;
}

export function resolveAppBaseUrl(options?: {
  env?: NodeJS.ProcessEnv;
  requirePublicHttps?: boolean;
}): string {
  const env = options?.env ?? process.env;
  const candidates = [
    env.NEXT_PUBLIC_APP_URL,
    env.VERCEL_PROJECT_PRODUCTION_URL,
    env.VERCEL_URL,
  ];

  for (const raw of candidates) {
    if (!raw?.trim()) continue;
    const normalized = normalizeOrigin(raw);
    if (!normalized) continue;
    // In Vercel production runtime, skip accidental localhost NEXT_PUBLIC_APP_URL if a Vercel host exists
    if (env.VERCEL && isLocalhostUrl(normalized)) {
      continue;
    }
    if (options?.requirePublicHttps) {
      return assertPublicHttpsUrl(normalized);
    }
    return normalized;
  }

  if (options?.requirePublicHttps) {
    throw new Error(
      'Missing public NEXT_PUBLIC_APP_URL. Set NEXT_PUBLIC_APP_URL=https://<your-app>.vercel.app before updating production ENSIP-26 records.'
    );
  }

  return 'http://localhost:3000';
}
