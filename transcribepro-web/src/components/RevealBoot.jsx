'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * RevealBoot wires up the IntersectionObserver that powers scroll-in
 * animations. It runs after hydration and whenever the route changes, so:
 *
 *   • Without JS, the page is fully visible in its final state — no
 *     element is ever hidden by us. The CSS default is `opacity: 1`.
 *   • With JS, above-the-fold content paints with the final styles on
 *     the first frame; the rest is observed and revealed as the user
 *     scrolls.
 *   • prefers-reduced-motion short-circuits the whole system (CSS).
 *   • A MutationObserver keeps scanning for [data-reveal] nodes that
 *     appear AFTER the initial pass (late hydration re-render, streamed
 *     content, client-side navigation). Without it, any node React
 *     recreates would be left permanently at opacity:0 behind the
 *     `js-reveals` CSS rule — content silently "disappearing".
 */
export default function RevealBoot() {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const root = document.documentElement;
    const mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    const hasIO = 'IntersectionObserver' in window;

    if ((mq && mq.matches) || !hasIO) {
      // Reduced-motion / ancient browsers: reveal everything, no animation.
      document.querySelectorAll('[data-reveal]').forEach((el) => el.classList.add('in-view'));
      return;
    }

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('in-view');
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.01 }
    );

    // Single source of truth for what to reveal. Idempotent: safe to call
    // on every DOM mutation.
    const scan = () => {
      const vh = window.innerHeight || root.clientHeight;
      document.querySelectorAll('[data-reveal]:not(.in-view)').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.top < vh && r.bottom > 0) {
          // Already visible (or re-created in view) — show instantly.
          el.classList.add('in-view');
        } else {
          io.observe(el);
        }
      });
    };

    // Adding js-reveals + scanning happens in one synchronous task, so the
    // browser never paints a frame with in-view content hidden.
    root.classList.add('js-reveals');
    scan();

    let moTimer = 0;
    const mo = new MutationObserver(() => {
      // Coalesce bursts of mutations (React commits many small ones).
      cancelAnimationFrame(moTimer);
      moTimer = requestAnimationFrame(scan);
    });
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      cancelAnimationFrame(moTimer);
      mo.disconnect();
      io.disconnect();
    };
  }, [pathname]);

  return null;
}
