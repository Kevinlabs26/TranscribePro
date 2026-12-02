'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { routing } from '@/i18n/routing';
import { Globe } from 'lucide-react';

const LANG_LABELS = { en: 'English', zh: '中文', ja: '日本語', ko: '한국어', fr: 'Français' };

/**
 * Build a path under a target locale. `pathname` is the current Next.js
 * pathname (e.g. "/en/desktop/" or "/zh/"). We strip the current locale and
 * prepend the new one. Falls back to `/${locale}/` if the current path has
 * no locale prefix (shouldn't happen on this site, but safe).
 */
function localizePath(pathname, target) {
  if (!pathname) return `/${target}/`;
  const segs = pathname.split('/');
  if (segs[1] && routing.locales.includes(segs[1])) {
    segs[1] = target;
  } else {
    segs.splice(1, 0, target);
  }
  const out = segs.join('/') || `/${target}/`;
  return out;
}

/**
 * The dropdown is pure CSS hover (group-hover) — no state, no JS, no
 * `useRouter`/client-side navigation. Switching language navigates via
 * Next.js `<Link>` (which falls back to a plain <a> in static export),
 * so it works on file:// without any runtime. Keyboard users can tab
 * through the items; focus-within keeps the menu open while focused.
 */
export default function LanguageSwitcher() {
  const pathname = usePathname();
  const currentLocale = useLocale();
  const t = useTranslations('nav');

  return (
    <div className="group/lang relative">
      <button
        type="button"
        className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
        aria-haspopup="menu"
        aria-label={t('language')}
      >
        <Globe className="h-4 w-4" />
        <span className="text-xs font-semibold">{LANG_LABELS[currentLocale] || currentLocale}</span>
        <svg className="h-3 w-3 transition-transform duration-300 group-hover/lang:rotate-180" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <div
        className="absolute right-0 top-full mt-2 z-50 min-w-[140px] rounded-xl border border-gray-200/80 dark:border-gray-800/80 bg-white/95 dark:bg-gray-900/95 backdrop-blur-xl shadow-2xl shadow-black/5 p-1 transition-all origin-top-right opacity-0 -translate-y-1 pointer-events-none group-hover/lang:opacity-100 group-hover/lang:translate-y-0 group-hover/lang:pointer-events-auto focus-within:opacity-100 focus-within:translate-y-0 focus-within:pointer-events-auto"
        role="menu"
      >
        {routing.locales.map((l) => {
          const href = localizePath(pathname, l);
          const isCurrent = l === currentLocale;
          return (
            <Link
              key={l}
              href={href}
              role="menuitem"
              className={
                "w-full text-left px-3 py-2 rounded-lg text-sm transition-colors flex items-center justify-between cursor-pointer " +
                (isCurrent
                  ? 'bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 font-medium'
                  : 'hover:bg-gray-50 dark:hover:bg-gray-800/60 text-gray-700 dark:text-gray-200')
              }
            >
              <span>{LANG_LABELS[l]}</span>
              <span className="text-[10px] uppercase text-gray-400">{l}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
