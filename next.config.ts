import type { NextConfig } from 'next';
import path from 'node:path';

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.resolve(import.meta.dirname),
  serverExternalPackages: [
    '@hiero-ledger/sdk',
    '@hashgraph/hedera-agent-kit',
    '@hashgraph/hedera-agent-kit-ai-sdk',
    '@x402/hedera',
    '@hashgraphonline/standards-sdk',
  ],
};

export default nextConfig;
