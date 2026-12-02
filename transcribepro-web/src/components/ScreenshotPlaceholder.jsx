'use client';

import { useTranslations } from 'next-intl';
import { Layers, Sparkles, Plug } from 'lucide-react';

// Real screenshots captured from the current release. These render as
// <img> in a chrome frame instead of the CSS mockups, so the hero and the
// desktop gallery show the actual product.
const REAL_SHOTS = {
  homeDesktop: { src: '/screenshots/desktop-console.png', width: 1532, height: 1106, eager: true },
  desktopMain: { src: '/screenshots/desktop-console.png', width: 1532, height: 1106 },
  desktopStats: { src: '/screenshots/desktop-stats.png', width: 1532, height: 1106 },
};

export default function ScreenshotPlaceholder({ shot, className = '' }) {
  const t = useTranslations('screenshots');
  const tShots = useTranslations('shots');
  const alt = t('alts.' + shot.id);
  const caption = t('captions.' + shot.id);
  const label = t('labels.' + shot.id);

  const real = REAL_SHOTS[shot.id];
  if (real) {
    return (
      <figure className={"relative rounded-2xl border border-gray-200/80 dark:border-gray-800/80 overflow-hidden shadow-2xl shadow-violet-500/10 bg-gray-950 " + className}>
        {/* Plain <img>: static export, fixed 1532px assets, explicit width/height avoid CLS. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={real.src}
          width={real.width}
          height={real.height}
          alt={alt}
          loading={real.eager ? 'eager' : 'lazy'}
          decoding="async"
          className="block w-full h-auto"
        />
        <figcaption className="absolute bottom-0 inset-x-0 px-4 py-2 text-[11px] leading-snug text-gray-300 bg-gradient-to-t from-black/80 to-black/0">
          {caption}
        </figcaption>
      </figure>
    );
  }

  // Floating-overlay preview: localized chrome around a bilingual demo card.
  if (shot.id === 'desktopOverlay') {
    return (
      <div className={"relative rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-gradient-to-br from-violet-50/50 via-white to-blue-50/50 dark:from-violet-950/20 dark:via-gray-950 dark:to-blue-950/20 p-5 overflow-hidden shadow-xl " + className}>
        <div className="flex items-center justify-between mb-4 pb-2 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-violet-500" />
            <span className="text-xs font-bold text-gray-900 dark:text-white">{tShots('overlay.title')}</span>
          </div>
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded font-mono">{tShots('overlay.pinned')}</span>
        </div>

        {/* Floating Subtitle Card Preview */}
        <div className="rounded-xl border border-violet-200 dark:border-violet-800 bg-white/95 dark:bg-gray-900/95 backdrop-blur-xl p-4 shadow-xl shadow-violet-500/10 space-y-2">
          <div className="flex items-center justify-between text-[10px] text-gray-400">
            <span>{tShots('overlay.speakerLine')}</span>
            <span className="font-mono">EN ⇄ ZH</span>
          </div>
          <p className="text-xs text-gray-500 font-mono">&ldquo;{tShots('overlay.original')}&rdquo;</p>
          <div className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-white pt-1 border-t border-gray-100 dark:border-gray-800">
            <Sparkles className="w-3.5 h-3.5 text-violet-500 shrink-0" />
            <span>&ldquo;{tShots('overlay.translated')}&rdquo;</span>
          </div>
        </div>

        <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-4 text-center">
          {tShots('overlay.note')}
        </p>
      </div>
    );
  }

  // Live browser preview: localized chrome around a YouTube-style mockup.
  if (shot.id === 'liveBrowser') {
    return (
      <div className={"relative rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-gradient-to-br from-emerald-50/50 via-white to-cyan-50/50 dark:from-emerald-950/20 dark:via-gray-950 dark:to-cyan-950/20 p-5 overflow-hidden shadow-xl " + className}>
        <div className="flex items-center justify-between mb-4 pb-2 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-2">
            <Plug className="w-4 h-4 text-emerald-500" />
            <span className="text-xs font-bold text-gray-900 dark:text-white">{tShots('browser.title')}</span>
          </div>
          <span className="text-[10px] text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 px-2 py-0.5 rounded font-mono">{tShots('browser.soon')}</span>
        </div>

        {/* Video Mockup with live bilingual subtitles overlay */}
        <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/80 bg-gray-900 p-4 text-white space-y-3">
          <div className="aspect-video bg-gradient-to-br from-gray-800 to-gray-950 rounded-lg flex flex-col items-center justify-end p-3 relative overflow-hidden">
            <div className="absolute top-2 left-2 text-[10px] bg-red-600 px-1.5 py-0.5 rounded font-bold">{tShots('browser.youTubeLive')}</div>
            {/* Overlay Subtitle Pill */}
            <div className="w-full bg-black/80 backdrop-blur-md rounded-lg p-2.5 border border-white/10 text-center space-y-1">
              <p className="text-[11px] text-gray-300 font-mono">&ldquo;{tShots('browser.original')}&rdquo;</p>
              <p className="text-xs font-bold text-emerald-400">&ldquo;{tShots('browser.translated')}&rdquo;</p>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-3 text-center">
          {tShots('browser.note')}
        </p>
      </div>
    );
  }

  // Fallback: neutral frame for shots not yet captured (Live browser).
  return (
    <figure className={"relative rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-gradient-to-br from-gray-50 via-white to-gray-100 dark:from-gray-900 dark:via-gray-950 dark:to-gray-900 overflow-hidden shadow-2xl shadow-violet-500/10 " + className}>
      <div className="absolute top-3 left-3 right-3 flex items-center gap-1.5 z-10">
        <span className="w-2 h-2 rounded-full bg-red-400/70" />
        <span className="w-2 h-2 rounded-full bg-yellow-400/70" />
        <span className="w-2 h-2 rounded-full bg-green-400/70" />
        <span className="ml-3 text-[10px] uppercase tracking-wider text-gray-400 font-mono">{label}</span>
      </div>
      <div className="aspect-[16/10] flex items-center justify-center px-6 pt-10 pb-6">
        <div className="text-center max-w-xs">
          <p className="text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">{alt}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">{caption}</p>
        </div>
      </div>
    </figure>
  );
}
