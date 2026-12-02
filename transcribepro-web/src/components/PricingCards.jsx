'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Check, KeyRound, Cloud, ArrowRight, Download, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DESKTOP_DOWNLOAD } from '@/lib/download';

export default function PricingCards({ yearly }) {
  const t = useTranslations('pricing');
  const locale = useLocale();
  const dl = DESKTOP_DOWNLOAD;

  return (
    <div className="space-y-8">
      {/* Headline Free card — first thing the visitor sees in this section.
          Skips the bullet-list matrix and answers the single most common
          question: "is it free?" with a direct download CTA, version + size
          metadata, and a short trust line (open source, no account). */}
      <div className="relative overflow-hidden rounded-3xl border border-gray-200/80 dark:border-gray-800/80 bg-gradient-to-br from-white via-white to-violet-50/60 dark:from-gray-950 dark:via-gray-950 dark:to-violet-950/20 p-7 sm:p-9 shadow-sm">
        <div className="absolute -top-16 -right-16 w-64 h-64 rounded-full bg-violet-400/15 dark:bg-violet-600/10 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="absolute -bottom-20 -left-12 w-72 h-72 rounded-full bg-cyan-300/15 dark:bg-cyan-700/10 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="relative grid md:grid-cols-[1fr_auto] gap-6 items-center">
          <div>
            <div className="flex items-center gap-2 mb-3 flex-wrap">
              <Badge className="bg-emerald-100/80 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 border border-emerald-200/60 dark:border-emerald-800/40 text-[10px]">
                {t('freeBadge')}
              </Badge>
              <span className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">v{dl.version} · {dl.sizeLabel} · {dl.platform}</span>
            </div>
            <h3 className="text-2xl sm:text-3xl font-bold tracking-tight mb-2">
              <span className="bg-gradient-to-r from-violet-600 via-blue-500 to-cyan-400 bg-clip-text text-transparent gradient-pan">{t('freeHeadline')}</span>
            </h3>
            <p className="text-sm text-gray-600 dark:text-gray-300 max-w-xl leading-relaxed">
              {t('freeDesc')}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button asChild variant="brand" size="lg" className="h-11 px-5 text-sm">
                <a href={dl.href} target="_blank" rel="noopener noreferrer">
                  <Download className="mr-2 h-4 w-4" />
                  {t('freeCta')}
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </a>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-11 px-5 text-sm btn-magnetic">
                <Link href={`/${locale}/desktop`}>
                  <Sparkles className="mr-1.5 h-4 w-4 text-violet-500" />
                  {t('freeSecondary')}
                </Link>
              </Button>
            </div>
          </div>
          <ul className="grid grid-cols-1 gap-2 text-sm text-gray-600 dark:text-gray-300 md:max-w-xs">
            <li className="flex items-start gap-2"><Check className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />{t('freeBullet1')}</li>
            <li className="flex items-start gap-2"><Check className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />{t('freeBullet2')}</li>
            <li className="flex items-start gap-2"><Check className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />{t('freeBullet3')}</li>
            <li className="flex items-start gap-2"><Check className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />{t('freeBullet4')}</li>
          </ul>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4 max-w-4xl mx-auto">
        <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-6">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
              <KeyRound className="h-4 w-4 text-emerald-600" />
            </div>
            <div>
              <h3 className="font-bold text-sm">{t('trackByoTitle')}</h3>
              <p className="text-xs text-gray-500">{t('trackByoTag')}</p>
            </div>
          </div>
          <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-300">
            <li className="flex gap-2"><Check className="h-4 w-4 text-green-500 shrink-0 mt-0.5" />{t('trackByo1')}</li>
            <li className="flex gap-2"><Check className="h-4 w-4 text-green-500 shrink-0 mt-0.5" />{t('trackByo2')}</li>
            <li className="flex gap-2"><Check className="h-4 w-4 text-green-500 shrink-0 mt-0.5" />{t('trackByo3')}</li>
            <li className="flex gap-2"><Check className="h-4 w-4 text-green-500 shrink-0 mt-0.5" />{t('trackByo4')}</li>
          </ul>
          <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between">
            <span className="text-xs text-gray-500">{t('trackByoPrice')}</span>
            <Button asChild size="sm" variant="outline" className="btn-magnetic bg-white dark:bg-gray-900 border-gray-300 dark:border-gray-700 text-foreground hover:bg-gray-100 dark:hover:bg-gray-800">
              <Link href={`/${locale}/desktop`}>{t('trackByoCta')}<ArrowRight className="ml-1 h-3 w-3" /></Link>
            </Button>
          </div>
        </div>

        <div className="relative rounded-2xl border border-violet-300 dark:border-violet-700 bg-gradient-to-br from-violet-50/80 via-white to-blue-50/80 dark:from-violet-950/30 dark:via-gray-900 dark:to-blue-950/30 p-6 shadow-lg">
          <Badge className="absolute -top-2.5 left-6 bg-gradient-to-r from-violet-600 to-blue-500 text-white border-0 text-[10px] px-2 py-0.5">
            {t('badgeRecommended')}
          </Badge>
          <div className="flex items-center gap-2 mb-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-blue-500 flex items-center justify-center shadow-sm">
              <Cloud className="h-4 w-4 text-white" />
            </div>
            <div>
              <h3 className="font-bold text-sm">{t('trackCloudTitle')}</h3>
              <p className="text-xs text-gray-500">{t('trackCloudTag')}</p>
            </div>
          </div>
          <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-300">
            <li className="flex gap-2"><Check className="h-4 w-4 text-green-500 shrink-0 mt-0.5" />{t('trackCloud1')}</li>
            <li className="flex gap-2"><Check className="h-4 w-4 text-green-500 shrink-0 mt-0.5" />{t('trackCloud2')}</li>
            <li className="flex gap-2"><Check className="h-4 w-4 text-green-500 shrink-0 mt-0.5" />{t('trackCloud3')}</li>
            <li className="flex gap-2"><Check className="h-4 w-4 text-green-500 shrink-0 mt-0.5" />{t('trackCloud4')}</li>
          </ul>
          <div className="mt-4 pt-4 border-t border-violet-200/60 dark:border-violet-800/60 flex items-center justify-between">
            <span className="text-xs text-gray-500">{t(yearly ? 'trackCloudPriceYearly' : 'trackCloudPriceMonthly')}</span>
            <Button asChild size="sm" variant="brand" className="shadow-md">
              <a href="mailto:hi@transcribepro.com?subject=TranscribePro%20Cloud%20plan">{t('trackCloudCta')}<ArrowRight className="ml-1 h-3 w-3" /></a>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
