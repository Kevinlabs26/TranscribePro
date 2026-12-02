'use client';

import Link from 'next/link';
import { useLocale } from 'next-intl';

// Clicking the logo should keep the user on the same locale — otherwise a
// visitor on /fr/desktop/ who clicks the logo gets dumped onto /en/.
export default function SiteLogo({ inverted = false, className = '', href }) {
  const locale = useLocale();
  const target = href || `/${locale}`;
  return (
    <Link href={target} aria-label="TranscribePro home" className={"inline-flex items-center gap-2 group " + className}>
      <span className="relative inline-flex w-8 h-8 rounded-lg bg-gradient-to-br from-violet-500 via-blue-500 to-cyan-400 items-center justify-center shadow-sm transition-transform group-hover:scale-110">
        <span className="absolute inset-0 rounded-lg bg-white/20 opacity-0 group-hover:opacity-100 transition-opacity" />
        <svg viewBox="0 0 24 24" className="w-4 h-4 text-white relative" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 2v3" />
          <path d="M12 19v3" />
          <rect x="9" y="2" width="6" height="12" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0" />
        </svg>
      </span>
      <span className={
        "font-bold text-base tracking-tight transition-colors " +
        (inverted ? 'text-white' : 'text-gray-900 dark:text-white group-hover:text-violet-600 dark:group-hover:text-violet-400')
      }>
        TranscribePro
      </span>
    </Link>
  );
}
