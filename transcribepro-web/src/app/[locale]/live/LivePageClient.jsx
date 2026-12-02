'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import ScreenshotPlaceholder from '@/components/ScreenshotPlaceholder';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import { SCREENSHOTS } from '@/lib/screenshots';
import {
  ClosedCaption, Languages, Video, Sparkles, Settings2, MessageSquareText,
  Bell, Globe, Puzzle, Shield, Headphones, GraduationCap,
} from 'lucide-react';
import ShareButtons from '@/components/ShareButtons';

function LivePage() {
  const t = useTranslations('livePage');
  const locale = useLocale();
  const localized = (p) => `/${locale}${p}`;

  return (
    <div className="relative min-h-screen text-gray-900 dark:text-gray-50">
      <SiteHeader variant="solid" />

      <section className="relative overflow-hidden pt-28 pb-16 sm:pt-36 sm:pb-20">
        <div className="absolute inset-0 -z-10" aria-hidden="true">
          <div className="aurora">
            <div className="absolute top-[-10%] left-[-5%] w-[55%] h-[55%] rounded-full bg-emerald-400/30 dark:bg-emerald-600/20 drift-slow" />
            <div className="absolute top-[10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-teal-400/20 dark:bg-teal-600/15 drift-slower" />
          </div>
          <div className="absolute inset-0 grid-fade bg-[linear-gradient(to_right,rgba(0,0,0,0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgba(0,0,0,0.05)_1px,transparent_1px)] dark:bg-[linear-gradient(to_right,rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:56px_56px]" />
          <div className="grain" />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 text-center lg:text-left">
              <div data-reveal className="slide-in-left flex items-center gap-2 mb-5 flex-wrap justify-center lg:justify-start">
                <Badge className="bg-emerald-100/80 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 px-3 py-1 border border-emerald-200/60 dark:border-emerald-800/40">{t('badge')}</Badge>
                <Badge variant="outline" className="border-amber-300/60 text-amber-700 dark:text-amber-400 bg-amber-50/60 dark:bg-amber-950/40 inline-flex items-center gap-1.5">
                  <span className="relative inline-flex w-1.5 h-1.5 rounded-full bg-amber-500 ring-pulse text-amber-500" />
                  {t('comingSoon')}
                </Badge>
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-bold mb-4 leading-[1.05] tracking-tight">
                <span className="mask-up"><span className="bg-gradient-to-r from-emerald-600 via-teal-500 to-cyan-400 bg-clip-text text-transparent gradient-pan">{t('title1')}</span></span>
                <br />
                <span className="text-gray-900 dark:text-white text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight block mt-2">{t('title2')}</span>
              </h1>

              <p data-reveal className="slide-in-left text-base text-gray-500 dark:text-gray-400 mb-8 leading-relaxed max-w-xl mx-auto lg:mx-0" style={{ transitionDelay: '0.15s' }}>{t('desc')}</p>

              <div data-reveal className="slide-in-left" style={{ transitionDelay: '0.22s' }}>
                <Button asChild variant="brand-emerald" className="h-11 px-5 shadow-md shadow-emerald-500/20">
                  <a href="mailto:hi@transcribepro.com?subject=TranscribePro%20Live%20launch%20notification" aria-label={t('notifyCta')}>
                    <Bell className="h-4 w-4 mr-1.5" />
                    {t('notifyCta')}
                  </a>
                </Button>
                <p data-reveal className="slide-in-left text-xs text-gray-400 mt-3 inline-flex items-center gap-1.5" style={{ transitionDelay: '0.3s' }}>
                  <Shield className="h-3 w-3" />{t('notifyPrivacy')}
                </p>
              </div>
            </div>

            <div data-reveal className="lg:col-span-6 hidden lg:block scale-in" style={{ transitionDelay: '0.1s' }}>
              <div className="relative">
                <div className="absolute -inset-4 rounded-3xl bg-gradient-to-br from-emerald-500/15 via-teal-500/10 to-cyan-400/15 blur-2xl" aria-hidden="true" />
                <ScreenshotPlaceholder shot={SCREENSHOTS.liveBrowser} />
                <div className="absolute -bottom-4 -right-4 hidden xl:flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 shadow-xl ring-1 ring-gray-200/60 dark:ring-gray-800/60 tilt-card">
                  <Globe className="h-3.5 w-3.5 text-emerald-500" />
                  <span className="text-xs font-medium text-gray-700 dark:text-gray-200">{t('chromeMv3')}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="py-16 sm:py-20 bg-gray-50/50 dark:bg-gray-900/30 border-y border-gray-100 dark:border-gray-800/60">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left text-center mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">{t('featuresTitle')}</h2>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              { icon: ClosedCaption, title: t('f1'), desc: t('f1d') },
              { icon: Languages, title: t('f2'), desc: t('f2d') },
              { icon: Video, title: t('f3'), desc: t('f3d') },
              { icon: Sparkles, title: t('f4'), desc: t('f4d') },
              { icon: Settings2, title: t('f5'), desc: t('f5d') },
              { icon: MessageSquareText, title: t('f6'), desc: t('f6d') },
            ].map((f, i) => {
              const Icon = f.icon;
              return (
                <div key={i} data-reveal className="scale-in group rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-white dark:bg-gray-950/50 p-5 tilt-card hover:border-emerald-300 dark:hover:border-emerald-700 transition-colors" style={{ transitionDelay: `${i * 0.05}s` }}>
                  <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-emerald-500/15 to-teal-500/15 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                    <Icon className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <h3 className="font-semibold text-sm mb-1">{f.title}</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ============================================================
          Compatibility matrix — answers "will it work in my browser?"
          before the user invests time reading further. We deliberately
          keep this factual: the table is just Chromium-based browser
          support, not an aspirational marketing claim. */}
      <section className="py-16 sm:py-20 bg-gray-50/50 dark:bg-gray-900/30 border-y border-gray-100 dark:border-gray-800/60">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left text-center mb-10">
            <Badge variant="outline" className="mb-4 px-3 py-1 border-emerald-200/60 dark:border-emerald-800/40 text-emerald-700 dark:text-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/40">{t('compatBadge')}</Badge>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">{t('compatTitle')}</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-2 max-w-xl mx-auto">{t('compatDesc')}</p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 max-w-4xl mx-auto">
            {[
              { name: t('compatChrome'), version: '107+', status: 'full', icon: '🄎' },
              { name: t('compatEdge'), version: '107+', status: 'full', icon: '🄎' },
              { name: t('compatOpera'), version: '93+', status: 'full', icon: '🄎' },
              { name: t('compatBrave'), version: '1.50+', status: 'full', icon: '🄎' },
              { name: t('compatFirefox'), version: 'MV3 in progress', status: 'partial', icon: '⚠️' },
              { name: t('compatSafari'), version: 'Not supported', status: 'none', icon: '❌' },
              { name: t('compatArc'), version: 'Chromium-based', status: 'full', icon: '🄎' },
              { name: t('compatVivaldi'), version: 'Chromium-based', status: 'full', icon: '🄎' },
            ].map((b, i) => (
              <div key={i} data-reveal className="scale-in group flex items-center gap-3 p-3.5 rounded-xl border border-gray-200/80 dark:border-gray-800/80 bg-white dark:bg-gray-950/50 tilt-card" style={{ transitionDelay: `${i * 0.04}s` }}>
                <span className="text-base shrink-0" aria-hidden="true">{b.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-sm text-gray-900 dark:text-white truncate">{b.name}</span>
                  </div>
                  <div className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">{b.version}</div>
                </div>
                <span className={
                  "shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider " +
                  (b.status === 'full' ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/40' :
                   b.status === 'partial' ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800/40' :
                   'bg-gray-100 dark:bg-gray-900 text-gray-500 dark:text-gray-400 border border-gray-200/60 dark:border-gray-800/60')
                }>
                  {b.status === 'full' ? '✓' : b.status === 'partial' ? '\u00b7' : '—'}
                </span>
              </div>
            ))}
          </div>
          <p className="text-center text-xs text-gray-400 mt-6 max-w-md mx-auto">{t('compatNote')}</p>
        </div>
      </section>

      {/* ============================================================
          Use cases — concrete scenarios where Live shines. Each card
          pairs a specific user problem with the feature that addresses
          it, keeping the messaging practical rather than aspirational. */}
      <section className="py-16 sm:py-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left text-center mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">{t('useCasesTitle')}</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-2 max-w-xl mx-auto">{t('useCasesDesc')}</p>
          </div>
          <div className="grid md:grid-cols-3 gap-5">
            {[
              { icon: Video, scenario: t('useCase1Title'), desc: t('useCase1Desc') },
              { icon: Headphones, scenario: t('useCase2Title'), desc: t('useCase2Desc') },
              { icon: GraduationCap, scenario: t('useCase3Title'), desc: t('useCase3Desc') },
            ].map((u, i) => {
              const Icon = u.icon;
              return (
                <div key={i} data-reveal className="scale-in group p-5 rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-gradient-to-b from-white to-emerald-50/40 dark:from-gray-950 dark:to-emerald-950/20 tilt-card hover:border-emerald-300 dark:hover:border-emerald-700 transition-colors" style={{ transitionDelay: `${i * 0.08}s` }}>
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500/15 to-teal-500/15 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                    <Icon className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <h3 className="font-bold text-sm mb-2">{u.scenario}</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">{u.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="py-16 sm:py-20">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left text-center mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">{t('howTitle')}</h2>
          </div>
          <div className="space-y-5">
            {[
              { step: '1', title: t('s1'), desc: t('s1d') },
              { step: '2', title: t('s2'), desc: t('s2d') },
              { step: '3', title: t('s3'), desc: t('s3d') },
            ].map((item, i) => (
              <div key={item.step} data-reveal className="slide-in-left flex gap-4 p-4 rounded-2xl border border-gray-200/60 dark:border-gray-800/60 hover:border-emerald-300 dark:hover:border-emerald-700 hover:bg-emerald-50/30 dark:hover:bg-emerald-950/20 transition-colors tilt-card" style={{ transitionDelay: `${i * 0.08}s` }}>
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white text-sm font-bold flex items-center justify-center shrink-0 shadow-sm">{item.step}</div>
                <div>
                  <h3 className="font-bold text-sm mb-1">{item.title}</h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="relative py-20 sm:py-24 overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-gradient-to-br from-emerald-600 via-teal-500 to-cyan-500" />
        <div className="absolute inset-0 -z-10 opacity-40" aria-hidden="true">
          <div className="aurora">
            <div className="absolute top-[-20%] left-[-10%] w-[60%] h-[60%] rounded-full bg-emerald-300/40 drift-slow" />
            <div className="absolute bottom-[-20%] right-[-10%] w-[60%] h-[60%] rounded-full bg-cyan-300/40 drift-slower" />
          </div>
        </div>
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_50%_50%,rgba(255,255,255,0.15),transparent_60%)]" />
        <div className="max-w-2xl mx-auto px-4 text-center">
          <div data-reveal className="scale-in inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-white/15 backdrop-blur-sm mb-5">
            <Puzzle className="h-7 w-7 text-white" />
          </div>
          <h2 data-reveal className="blur-in text-3xl sm:text-4xl font-bold tracking-tight text-white mb-4">{t('ctaTitle')}</h2>
          <p data-reveal className="slide-in-left text-white/90 text-base sm:text-lg mb-7 leading-relaxed">{t('ctaDesc')}</p>
          <div data-reveal className="slide-in-left flex items-center justify-center gap-3 flex-wrap" style={{ transitionDelay: '0.15s' }}>
            <Button size="lg" className="h-12 px-6 bg-white text-emerald-600 hover:bg-emerald-50 shadow-2xl shadow-black/20 btn-magnetic" asChild>
              <Link href={localized('/desktop')}>
                <Headphones className="h-5 w-5 mr-2" />{t('ctaBtn')}
              </Link>
            </Button>
            <Button size="lg" variant="outline" className="h-12 px-6 bg-white/10 border-white/40 text-white hover:bg-white/20 backdrop-blur-sm btn-magnetic" asChild>
              <Link href={localized('/#pricing')}>{t('ctaPricing')}</Link>
            </Button>
          </div>
          <p data-reveal className="slide-in-left text-xs text-white/75 mt-4" style={{ transitionDelay: '0.25s' }}>{t('ctaNote')}</p>
          <div data-reveal className="slide-in-left mt-5" style={{ transitionDelay: '0.3s' }}>
            <ShareButtons
              inverted
              url={`https://transcribepro.com/${locale}/live/`}
              title="TranscribePro Live"
            />
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
export default LivePage;
