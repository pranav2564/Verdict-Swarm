'use client';

import { useEffect, useRef, useState } from 'react';

const PROVENANCE_TOAST_MESSAGE =
  'Provenance [src: MarketSnapshot] — SHA-256 verified against Pyth Pro Lazer, Chainlink & SaucerSwap V3';

export function ProvenanceChipDemo() {
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = () => {
    setToastMsg(PROVENANCE_TOAST_MESSAGE);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2800);
  };

  return (
    <>
      <button type="button" className="hiw-mono-chip clickable" onClick={showToast}>
        [src:...]
      </button>
      <div className={`toast ${toastMsg ? 'show' : ''}`} role="status" aria-live="polite">
        {toastMsg ?? ''}
      </div>
    </>
  );
}
