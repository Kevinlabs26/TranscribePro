'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowUpRight, FileText } from 'lucide-react';

export default function LegalPage({ updated, note, pageTitle, sections, noteVisible = true }) {
  const tLegal = useTranslations('legal');
  return (
    <div className="relative min-h-screen bg-gray-50/50 dark:bg-gray-950 text-gray-800 dark:text-gray-200">
      <div className="absolute inset-0 -z-10 grid-fade bg-[linear-gradient(to_right,rgba(0,0,0,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(0,0,0,0.04)_1px,transparent_1px)] dark:bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.04)_1px,transparent_1px)] [background-size:48px_48px]" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-white via-white to-gray-50 dark:from-gray-950 dark:via-gray-950 dark:to-gray-900" />

      <section className="relative pt-28 pb-12 sm:pt-36 sm:pb-16">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left inline-flex items-center gap-2 mb-5 text-xs font-medium text-violet-700 dark:text-violet-300 px-3 py-1 rounded-full bg-violet-100/60 dark:bg-violet-900/30 border border-violet-200/60 dark:border-violet-800/40">
            <FileText className="h-3.5 w-3.5" /> {tLegal('badge')}
          </div>
          <h1 data-reveal className="slide-in-left text-4xl sm:text-5xl font-bold tracking-tight mb-4 text-gray-900 dark:text-white" style={{ transitionDelay: '0.05s' }}>{pageTitle}</h1>
          <p data-reveal className="slide-in-left text-sm text-gray-500" style={{ transitionDelay: '0.1s' }}>{updated}</p>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pb-24">
        <div className="grid lg:grid-cols-12 gap-10">
          <aside className="hidden lg:block lg:col-span-3">
            <div className="sticky top-28">
              <h4 className="text-[11px] uppercase tracking-[0.18em] text-gray-400 mb-3.5 font-semibold">{tLegal('onThisPage')}</h4>
              <ul className="space-y-1.5 border-l border-gray-200 dark:border-gray-800">
                {sections.map((s, i) => (
                  <li key={i} className="relative pl-3.5">
                    <span className="absolute left-0 top-2.5 w-1.5 h-1.5 rounded-full bg-gray-200 dark:bg-gray-800" />
                    <a href={'#' + s.id} className="text-xs text-gray-500 dark:text-gray-400 hover:text-violet-600 dark:hover:text-violet-400 transition-colors link-underline">{s.title}</a>
                  </li>
                ))}
              </ul>
            </div>
          </aside>

          <article className="lg:col-span-9">
            {noteVisible && note && (
              <div data-reveal className="slide-in-left mb-8 rounded-xl border border-amber-200/60 dark:border-amber-800/40 bg-amber-50/40 dark:bg-amber-950/20 backdrop-blur-sm p-4 text-xs text-amber-800 dark:text-amber-300" style={{ transitionDelay: '0.05s' }}>
                {note}
              </div>
            )}

            <div className="space-y-12 text-sm leading-[1.8] text-gray-700 dark:text-gray-300">
              {sections.map((s, i) => (
                <section key={s.id} id={s.id} data-reveal className="slide-in-left scroll-mt-28" style={{ transitionDelay: `${Math.min(i * 0.04, 0.4)}s` }}>
                  <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white mb-3 flex items-center gap-2.5">
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-gradient-to-br from-violet-500/15 to-blue-500/15 text-violet-600 dark:text-violet-400 text-[11px] font-bold tabular-nums">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    {s.title}
                  </h2>
                  <div className="text-[15px] leading-[1.85] text-gray-700 dark:text-gray-300 space-y-3">{s.body}</div>
                </section>
              ))}

              <div data-reveal className="slide-in-left pt-8 border-t border-gray-200/60 dark:border-gray-800/60 text-xs text-gray-400 inline-flex items-center gap-1.5">
                {tLegal('questions')}{' '}
                <Link href="mailto:support@transcribepro.com" className="text-violet-600 dark:text-violet-400 hover:underline inline-flex items-center gap-0.5">
                  support@transcribepro.com <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}
