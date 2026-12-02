'use client';

import Link from 'next/link';
import { useState, useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Mail, Heart, Send, Check, Sparkles } from 'lucide-react';
import { REPOSITORY_URL } from '@/lib/site';
import SiteLogo from '@/components/SiteLogo';

export default function SiteFooter() {
  const t = useTranslations('footer');
  const locale = useLocale();
  const year = new Date().getFullYear();
  const localized = (p) => `/${locale}${p}`;

  // Open a pre-filled email request instead of pretending a backend exists.
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('idle'); // 'idle' | 'sending' | 'done' | 'error'
  const emailId = useId();
  const looksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  function handleSubscribe(e) {
    e.preventDefault();
    if (!looksValid) { setStatus('error'); return; }
    setStatus('sending');
    const subject = encodeURIComponent('TranscribePro Live early access');
    const body = encodeURIComponent('Please add this email to the TranscribePro Live early-access list: ' + email);
    window.location.href = 'mailto:hi@transcribepro.com?subject=' + subject + '&body=' + body;
    setStatus('done');
  }

  return (
    <footer className="relative overflow-hidden bg-gray-900 dark:bg-black text-gray-300 border-t border-gray-800">
      <div className="absolute inset-0 -z-10 opacity-40" aria-hidden="true">
        <div className="absolute -top-32 left-1/3 w-[500px] h-[300px] rounded-full bg-violet-600/15 blur-3xl" />
        <div className="absolute -bottom-32 right-1/4 w-[500px] h-[300px] rounded-full bg-blue-600/10 blur-3xl" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-12">

        {/* Newsletter card — sits above the link grid so it grabs attention */}
        <div className="relative mb-12 sm:mb-16 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-violet-600/20 via-gray-900/80 to-blue-600/15 p-6 sm:p-8 backdrop-blur-sm">
          <div className="absolute -top-20 -right-20 w-72 h-72 rounded-full bg-violet-500/20 blur-3xl" aria-hidden="true" />
          <div className="absolute -bottom-20 -left-20 w-72 h-72 rounded-full bg-blue-500/15 blur-3xl" aria-hidden="true" />
          <div className="relative grid sm:grid-cols-[1fr_auto] gap-6 items-center">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold uppercase tracking-wider text-violet-200 mb-3">
                <Sparkles className="h-3 w-3" />{t('newsletter.eyebrow')}
              </div>
              <h3 className="text-lg sm:text-xl font-bold text-white mb-1.5">{t('newsletter.title')}</h3>
              <p className="text-sm text-gray-300 max-w-md leading-relaxed">{t('newsletter.desc')}</p>
            </div>
            <form onSubmit={handleSubscribe} className="relative w-full sm:w-96" aria-describedby={emailId + '-status'}>
              <label htmlFor={emailId} className="sr-only">{t('newsletter.label')}</label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                  <input
                    id={emailId}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    required
                    placeholder={t('newsletter.placeholder')}
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); if (status === 'error') setStatus('idle'); }}
                    disabled={status === 'sending' || status === 'done'}
                    className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/15 text-sm text-white placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-violet-500/60 focus:border-violet-400 transition-all disabled:opacity-60"
                  />
                </div>
                <button
                  type="submit"
                  disabled={status === 'sending' || status === 'done' || !looksValid}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-500 hover:from-violet-500 hover:to-blue-400 text-white text-sm font-semibold shadow-lg shadow-violet-600/30 btn-magnetic transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:from-violet-600 disabled:hover:to-blue-500"
                >
                  {status === 'done' ? (
                    <><Check className="h-4 w-4" />{t('newsletter.done')}</>
                  ) : status === 'sending' ? (
                    <>{t('newsletter.sending')}</>
                  ) : (
                    <>{t('newsletter.cta')}<Send className="h-3.5 w-3.5" /></>
                  )}
                </button>
              </div>
              <div id={emailId + '-status'} className="mt-2 min-h-[1.25rem] text-xs" aria-live="polite">
                {status === 'error' && <span className="text-rose-400">{t('newsletter.error')}</span>}
                {status === 'done' && <span className="text-emerald-400">{t('newsletter.thanks')}</span>}
                {status === 'idle' && <span className="text-gray-500">{t('newsletter.hint')}</span>}
              </div>
            </form>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-5">
            <SiteLogo inverted className="mb-4" />
            <p className="text-sm text-gray-300 leading-relaxed mb-6 max-w-sm">{t('desc')}</p>
            <div className="flex items-center gap-3">
              <a href="mailto:hi@transcribepro.com" aria-label="Email" className="group inline-flex w-10 h-10 rounded-xl bg-white/10 hover:bg-violet-600 border border-white/15 items-center justify-center transition-all hover:-translate-y-0.5 shadow-sm">
                <Mail className="h-4 w-4 text-gray-200 group-hover:text-white transition-colors" />
              </a>
              <a href={REPOSITORY_URL} target="_blank" rel="noreferrer" aria-label="GitHub" className="group inline-flex w-10 h-10 rounded-xl bg-white/10 hover:bg-violet-600 border border-white/15 items-center justify-center transition-all hover:-translate-y-0.5 shadow-sm">
                <svg viewBox="0 0 24 24" className="h-4 w-4 text-gray-200 group-hover:text-white transition-colors fill-current" aria-hidden="true">
                  <path d="M12 .5C5.65.5.5 5.65.5 12.02c0 5.09 3.29 9.41 7.86 10.94.58.11.79-.25.79-.55 0-.27-.01-1.16-.02-2.1-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.27-1.68-1.27-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.02 1.75 2.68 1.24 3.34.95.1-.74.4-1.24.73-1.53-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.18-3.1-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.62 1.59.23 2.76.11 3.05.73.81 1.18 1.84 1.18 3.1 0 4.42-2.69 5.39-5.26 5.68.41.35.78 1.04.78 2.1 0 1.52-.01 2.74-.01 3.11 0 .3.21.66.8.55 4.57-1.53 7.85-5.85 7.85-10.94C23.5 5.65 18.35.5 12 .5Z" />
                </svg>
              </a>
            </div>
          </div>

          <div className="lg:col-span-2">
            <h4 className="text-white font-semibold mb-4 text-sm tracking-wider uppercase">{t('product')}</h4>
            <ul className="space-y-3 text-sm">
              <li><Link href={localized('/desktop')} className="text-gray-300 hover:text-white hover:underline transition-colors">{t('desktop')}</Link></li>
              <li><Link href={localized('/live')} className="text-gray-300 hover:text-white hover:underline transition-colors">{t('live')}</Link></li>
              <li><Link href={localized('/#features')} className="text-gray-300 hover:text-white hover:underline transition-colors">{t('features')}</Link></li>
              <li><Link href={localized('/#pricing')} className="text-gray-300 hover:text-white hover:underline transition-colors">{t('pricing')}</Link></li>
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h4 className="text-white font-semibold mb-4 text-sm tracking-wider uppercase">{t('support')}</h4>
            <ul className="space-y-3 text-sm">
              <li><a href="mailto:support@transcribepro.com" className="text-gray-300 hover:text-white hover:underline transition-colors">{t('contact')}</a></li>
              <li><Link href={localized('/privacy')} className="text-gray-300 hover:text-white hover:underline transition-colors">{t('privacy')}</Link></li>
              <li><Link href={localized('/terms')} className="text-gray-300 hover:text-white hover:underline transition-colors">{t('terms')}</Link></li>
            </ul>
          </div>

          <div className="lg:col-span-3">
            <h4 className="text-white font-semibold mb-4 text-sm tracking-wider uppercase">{t('legal')}</h4>
            <p className="text-xs text-gray-300 leading-relaxed bg-white/5 border border-white/10 p-3.5 rounded-xl">{t('copyright')}</p>
          </div>
        </div>

        <div className="h-px bg-gray-800 my-8" />

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-gray-400">
          <p>&copy; {year} TranscribePro. {t('copyright')}</p>
          <p className="inline-flex items-center gap-1.5 text-gray-300">{t('built')} <Heart className="h-3.5 w-3.5 text-rose-500 fill-rose-500 animate-pulse" aria-hidden="true" /></p>
        </div>
      </div>
    </footer>
  );
}
