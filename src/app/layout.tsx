import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'VERDICT SWARM — Autonomous DeFi Risk-Committee Command Center',
  description:
    'Four-stage adversarial DeFi execution harness on Hedera Testnet & Ethereum Sepolia ENSv2: LLMs reason, Red-Team falsifies via EVOI-gated Blocky402 x402, pure deterministic math decides, and Hedera proves every verdict on-chain.',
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
