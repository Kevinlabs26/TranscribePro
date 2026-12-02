'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown } from 'lucide-react';

/**
 * Reusable FAQ accordion.
 *   - Defaults to the top-level `faq` namespace with up to 6 items (used by
 *     HomePage).
 *   - Pass `namespace` (and optional `count`) to reuse for product-specific
 *     FAQs (Desktop / Live). Items are read as `${ns}.q1..qN` / `${ns}.a1..aN`,
 *     and the title/desc come from `${ns}.title` / `${ns}.desc`.
 */
export default function FAQ({ namespace = 'faq', count = 6, id }) {
  const t = useTranslations(namespace);
  const items = [];
  for (let i = 1; i <= count; i++) {
    const q = t('q' + i);
    const a = t('a' + i);
    if (q && a) items.push({ q, a });
  }
  const [open, setOpen] = useState(0);
  return (
    <section id={id || "faq"} className="py-24 bg-gray-50/50 dark:bg-gray-900/30 border-y border-gray-100 dark:border-gray-800/60">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <div data-reveal className="slide-in-left text-center mb-12">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-3">{t('title')}</h2>
          <p className="text-gray-500 dark:text-gray-400">{t('desc')}</p>
        </div>
        <div className="space-y-3">
          {items.map((item, i) => {
            const isOpen = open === i;
            return (
              <div
                key={i}
                data-reveal
                className="slide-in-left rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-white dark:bg-gray-950/60 backdrop-blur overflow-hidden tilt-card"
                style={{ transitionDelay: `${i * 0.05}s` }}
              >
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? -1 : i)}
                  className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left"
                  aria-expanded={isOpen}
                >
                  <span className="font-medium text-sm sm:text-base text-gray-900 dark:text-white">{item.q}</span>
                  <ChevronDown className={"h-4 w-4 text-gray-500 shrink-0 transition-transform duration-300 " + (isOpen ? 'rotate-180 text-violet-500' : '')} />
                </button>
                <div
                  className={"grid transition-all duration-500 ease-out " + (isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}
                >
                  <div className="overflow-hidden">
                    <p className="px-5 pb-5 text-sm text-gray-600 dark:text-gray-300 leading-relaxed">{item.a}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
