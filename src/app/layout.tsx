import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Verdict Swarm — Adversarial DeFi Execution Harness',
  description:
    'Four-stage adversarial DeFi execution harness on Hedera with EVOI-gated Blocky402 x402 corroboration, deterministic risk math, HAK v4 policies, HCS audit trail, ERC-8004 reputation, and ENSv2 governance.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
