'use client';

import { Share2, Link as LinkIcon, Check } from 'lucide-react';
import { useState } from 'react';
import { useTranslations } from 'next-intl';

export default function ShareButtons({ url, title, className = '', inverted = false }) {
  const t = useTranslations('share');
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this URL', url);
    }
  };

  const onNativeShare = async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, url });
      } catch {}
    } else {
      onCopy();
    }
  };

  const tweetHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`;

  const btnClass = inverted
    ? 'inline-flex items-center justify-center w-9 h-9 rounded-xl border border-white/30 bg-white/15 hover:bg-white/25 text-white backdrop-blur-sm transition-all hover:scale-105 shadow-sm'
    : 'inline-flex items-center justify-center w-9 h-9 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-800 dark:text-gray-100 transition-all hover:scale-105 shadow-sm';

  const labelClass = inverted
    ? 'text-xs font-semibold text-white/90 uppercase tracking-wider'
    : 'text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wider';

  const iconClass = inverted
    ? 'w-4 h-4 text-white'
    : 'w-4 h-4 text-gray-700 dark:text-gray-200';

  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <span className={labelClass}>{t('label')}</span>
      <span className="sr-only" role="status" aria-live="polite">{copied ? t('copied') : ''}</span>
      <button
        type="button"
        onClick={onNativeShare}
        aria-label={`Share ${title}`}
        className={btnClass}
      >
        <Share2 className={iconClass} aria-hidden="true" />
      </button>
      <a
        href={tweetHref}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Share ${title} on X`}
        className={btnClass}
      >
        <svg className={`w-3.5 h-3.5 fill-current ${inverted ? 'text-white' : 'text-gray-700 dark:text-gray-200'}`} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
        </svg>
      </a>
      <button
        type="button"
        onClick={onCopy}
        aria-label={`Copy link to ${title}`}
        className={btnClass}
      >
        {copied
          ? <Check className="w-4 h-4 text-emerald-400 font-bold" aria-hidden="true" />
          : <LinkIcon className={iconClass} aria-hidden="true" />}
      </button>
    </div>
  );
}
