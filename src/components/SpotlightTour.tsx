'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { SPOTLIGHT_STEPS } from '@/lib/guide-content';

interface SpotlightTourProps {
  open: boolean;
  onClose: () => void;
  onLaunchLiveCycle: () => void;
}

interface AnchorRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface TourGeometry {
  rect: AnchorRect | null;
  vw: number;
  vh: number;
}

function rectsEqual(a: AnchorRect | null, b: AnchorRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.height === b.height
  );
}

export function SpotlightTour({
  open,
  onClose,
  onLaunchLiveCycle,
}: SpotlightTourProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [geometry, setGeometry] = useState<TourGeometry>({
    rect: null,
    vw: 1280,
    vh: 800,
  });
  const rafIdRef = useRef<number | null>(null);

  const step = SPOTLIGHT_STEPS[stepIndex] ?? SPOTLIGHT_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === SPOTLIGHT_STEPS.length - 1;

  const measureAnchor = useCallback(() => {
    if (!open || !step) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const el = document.getElementById(step.anchorId);

    const nextRect: AnchorRect | null = el
      ? (() => {
          const box = el.getBoundingClientRect();
          return {
            top: Math.round(box.top),
            left: Math.round(box.left),
            width: Math.round(box.width),
            height: Math.round(box.height),
          };
        })()
      : null;

    setGeometry((prev) => {
      if (prev.vw === vw && prev.vh === vh && rectsEqual(prev.rect, nextRect)) {
        return prev;
      }
      return { rect: nextRect, vw, vh };
    });
  }, [open, step]);

  const scheduleMeasure = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      measureAnchor();
    });
  }, [measureAnchor]);

  // Scroll highlighted element smoothly into view & track layout shifts via rAF-throttled passive listeners
  useEffect(() => {
    if (!open || !step) return;
    const el = document.getElementById(step.anchorId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    scheduleMeasure();
    const settleTimer = setTimeout(scheduleMeasure, 280);

    let resizeObserver: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleMeasure);
      resizeObserver.observe(el);
    }

    window.addEventListener('resize', scheduleMeasure, { passive: true });
    window.addEventListener('scroll', scheduleMeasure, { capture: true, passive: true });
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      clearTimeout(settleTimer);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
    };
  }, [open, step, scheduleMeasure]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setStepIndex((prev) => Math.min(SPOTLIGHT_STEPS.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStepIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !step) return null;

  const { rect, vw, vh } = geometry;
  const pad = 6;

  const ring = rect
    ? {
        x: Math.max(8, rect.left - pad),
        y: Math.max(8, rect.top - pad),
        width: Math.max(40, rect.width + pad * 2),
        height: Math.max(40, rect.height + pad * 2),
      }
    : null;

  // Lightweight GPU-friendly cutout scrim using evenodd polygon (replaces 9999px spread box-shadow)
  const scrimClipPath = ring
    ? `polygon(evenodd, 0px 0px, ${vw}px 0px, ${vw}px ${vh}px, 0px ${vh}px, 0px 0px, ${ring.x}px ${ring.y}px, ${ring.x}px ${ring.y + ring.height}px, ${ring.x + ring.width}px ${ring.y + ring.height}px, ${ring.x + ring.width}px ${ring.y}px, ${ring.x}px ${ring.y}px)`
    : undefined;

  // Position floating card cleanly below or above spotlight without leaving viewport
  const cardWidth = Math.min(360, vw - 32);
  let cardTop = Math.round(vh * 0.25);
  let cardLeft = Math.max(16, Math.round((vw - cardWidth) / 2));

  if (rect) {
    const spaceBelow = vh - (rect.top + rect.height);
    if (spaceBelow >= 190) {
      cardTop = Math.min(vh - 185, rect.top + rect.height + 16);
    } else if (rect.top >= 190) {
      cardTop = Math.max(16, rect.top - 178);
    } else {
      cardTop = Math.max(16, Math.min(vh - 185, rect.top + 18));
    }
    cardLeft = Math.max(16, Math.min(vw - cardWidth - 16, rect.left));
  }

  return (
    <div
      className="spotlight-root"
      role="dialog"
      aria-modal="true"
      aria-label="Verdict Swarm 4-Step Cockpit Tour"
    >
      <div
        className="spotlight-scrim"
        style={scrimClipPath ? { clipPath: scrimClipPath } : undefined}
        onClick={onClose}
      />

      {ring ? (
        <div
          className="spotlight-ring"
          style={{
            transform: `translate3d(${ring.x}px, ${ring.y}px, 0)`,
            width: `${ring.width}px`,
            height: `${ring.height}px`,
          }}
          aria-hidden="true"
        />
      ) : null}

      <div
        className="spotlight-card"
        style={{
          transform: `translate3d(${cardLeft}px, ${cardTop}px, 0)`,
        }}
      >
        <div className="spotlight-head">
          <span className="spotlight-kicker">
            <span className="dot dot-brass" />
            <span>
              COCKPIT TOUR · {stepIndex + 1}/{SPOTLIGHT_STEPS.length}
            </span>
          </span>
          <button
            type="button"
            className="spotlight-skip"
            onClick={onClose}
            aria-label="Close tour"
          >
            Skip ✕
          </button>
        </div>

        <div className="spotlight-title">{step.title}</div>
        <div className="spotlight-body">{step.body}</div>

        <div className="spotlight-foot">
          <div className="spotlight-dots" aria-hidden="true">
            {SPOTLIGHT_STEPS.map((s, idx) => (
              <span
                key={s.id}
                className={`spotlight-dot ${idx === stepIndex ? 'active' : idx < stepIndex ? 'done' : ''}`}
              />
            ))}
          </div>

          <div className="spotlight-actions">
            {!isFirst ? (
              <button
                type="button"
                className="scenario-chip"
                onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
              >
                ← Back
              </button>
            ) : null}
            {!isLast ? (
              <button
                type="button"
                className="scenario-chip primary-cta"
                onClick={() =>
                  setStepIndex((prev) => Math.min(SPOTLIGHT_STEPS.length - 1, prev + 1))
                }
              >
                Next →
              </button>
            ) : (
              <button
                type="button"
                className="scenario-chip primary-cta"
                onClick={() => {
                  onClose();
                  onLaunchLiveCycle();
                }}
              >
                Run Live Cycle (A) →
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
