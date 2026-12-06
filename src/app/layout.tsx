import type { Metadata } from 'next';
import { resolveAppBaseUrl } from '@/core/app-url';
import './globals.css';

const appBaseUrl = resolveAppBaseUrl();

export const metadata: Metadata = {
  metadataBase: new URL(appBaseUrl),
  title: 'VERDICT SWARM — Autonomous DeFi Risk-Committee Command Center',
  description:
    'Four-stage adversarial DeFi execution harness on Hedera Testnet & Ethereum Sepolia ENSv2: LLMs reason, Red-Team falsifies via EVOI-gated Blocky402 x402, pure deterministic math decides, and Hedera proves every verdict on-chain.',
  openGraph: {
    title: 'VERDICT SWARM — The Adversarial DeFi Execution Harness',
    description:
      'DeFi does not need agents that trade faster; it needs an adversarial harness that proves when not to trade. Live on Hedera Testnet + Ethereum Sepolia ENSv2.',
    type: 'website',
    siteName: 'Verdict Swarm',
    images: [
      {
        url: '/og-cover.png',
        width: 1600,
        height: 900,
        alt: 'Verdict Swarm — The Adversarial DeFi Execution Harness',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'VERDICT SWARM — The Adversarial DeFi Execution Harness',
    description:
      'LLMs Reason → Red-Team Falsifies (EVOI + Blocky402 x402) → Math Decides → Hedera & Sepolia ENSv2 Prove.',
    images: ['/og-cover.png'],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Newsreader:ital,opsz,wght@0,6..72,400;1,6..72,400&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
