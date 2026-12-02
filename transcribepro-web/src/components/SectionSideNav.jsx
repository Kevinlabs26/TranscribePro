'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useTranslations } from 'next-intl';

/**
 * Floating right-rail section navigator. Renders a vertical list of dots /
 * labels that highlight as the user scrolls past each section, and smoothly
 * scrolls to the target on click. Inspired by Vercel / Linear / Stripe
 * docs pages that show a small in-page TOC on desktop.
 *
 * Sections are defined as {id, labelKey} pairs. The component uses
 * IntersectionObserver to detect which section is currently in view and
 * applies a colored "active" dot accordingly.
 */
export default function SectionSideNav({ sections, className = '' }) {
  const t = useTranslations('sideNav');
  const [active, setActive] = useState(sections[0]?.id ?? null);
  const observerRef = useRef(null);
  // (kept for future visible-ratios-driven highlight)
  // const visibleRef = useRef(new Map());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Reduce-motion: still scroll, just no smooth animation
    const _reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const visibility = new Map();

    observerRef.current = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visibility.set(entry.target.id, entry.intersectionRatio);
          else visibility.delete(entry.target.id);
        }
        if (visibility.size > 0) {
          // Pick the section with the highest ratio
          let best = null, bestRatio = 0;
          for (const [id, ratio] of visibility) {
            if (ratio > bestRatio) { best = id; bestRatio = ratio; }
          }
          if (best) setActive(best);
        } else {
          // No section in view: fall back to closest above
          let best = sections[0]?.id, bestDist = Infinity;
          for (const s of sections) {
            const el = document.getElementById(s.id);
            if (!el) continue;
            const rect = el.getBoundingClientRect();
            const dist = Math.abs(rect.top);
            if (rect.top < window.innerHeight && dist < bestDist) { best = s.id; bestDist = dist; }
          }
          if (best) setActive(best);
        }
      },
      { rootMargin: '-30% 0px -50% 0px', threshold: [0, 0.25, 0.5, 0.75, 1] }
    );

    for (const s of sections) {
      const el = document.getElementById(s.id);
      if (el) observerRef.current.observe(el);
    }

    return () => observerRef.current && observerRef.current.disconnect();
  }, [sections]);

  const handleClick = useCallback((e, id) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    // Update URL hash without re-scrolling
    if (typeof history !== 'undefined' && history.replaceState) {
      history.replaceState(null, '', '#' + id);
    }
    setActive(id);
  }, []);

  if (!sections || sections.length === 0) return null;

  return (
    <nav
      aria-label={t('ariaLabel')}
      className={`hidden xl:flex flex-col gap-1 fixed right-6 top-1/2 -translate-y-1/2 z-30 ${className}`}
    >
      {sections.map((s) => {
        const isActive = active === s.id;
        return (
          <a
            key={s.id}
            href={`#${s.id}`}
            onClick={(e) => handleClick(e, s.id)}
            className="group relative flex items-center gap-3 py-1.5 pr-1 pl-3"
          >
            <span
              className={`text-[11px] font-medium uppercase tracking-wider whitespace-nowrap transition-all duration-300 ${isActive ? 'opacity-100 translate-x-0 text-gray-900 dark:text-white' : 'opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 text-gray-500 dark:text-gray-400'}`}
            >
              {t(s.labelKey)}
            </span>
            <span
              className={`ml-auto block w-2 h-2 rounded-full transition-all duration-300 ${isActive ? 'bg-gradient-to-br from-violet-500 to-blue-500 scale-125 ring-4 ring-violet-500/15' : 'bg-gray-300 dark:bg-gray-700 group-hover:bg-gray-400 dark:group-hover:bg-gray-600'}`}
              aria-hidden="true"
            />
          </a>
        );
      })}
    </nav>
  );
}
