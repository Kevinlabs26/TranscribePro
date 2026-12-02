'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import FAQ from '@/components/FAQ';
import PricingCards from '@/components/PricingCards';
import ScreenshotPlaceholder from '@/components/ScreenshotPlaceholder';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import { SCREENSHOTS } from '@/lib/screenshots';
import { DESKTOP_DOWNLOAD } from '@/lib/download';
import { REPOSITORY_URL } from '@/lib/site';
import {
  Download, Sparkles, Check, ChevronRight, ArrowRight, Languages, Zap, Mic,
  Shield, Cpu, Globe, Settings2, Code2,
} from 'lucide-react';
import SectionSideNav from '@/components/SectionSideNav';


export default function HomePage() {
  const t = useTranslations();
  const locale = useLocale();
  const [yearly, setYearly] = useState(false);
  const localized = (p) => `/${locale}${p}`;

  const products = [
    {
      icon: '💻', title: t('features.desktopTitle'), desc: t('features.desktopDesc'),
      useCase: t('features.desktopUseCase'),
      features: [t('features.desktopF1'), t('features.desktopF2'), t('features.desktopF3'),
                 t('features.desktopF4'), t('features.desktopF5'), t('features.desktopF6')],
      href: localized('/desktop'), cta: t('features.desktopCta'),
      color: 'from-blue-500 to-cyan-500',
      gradient: 'from-blue-50 to-cyan-50 dark:from-blue-950/30 dark:to-cyan-950/30',
      ring: 'ring-blue-500/20', available: true,
    },
    {
      icon: '🔌', title: t('features.liveTitle'), desc: t('features.liveDesc'),
      useCase: t('features.liveUseCase'),
      features: [t('features.liveF1'), t('features.liveF2'), t('features.liveF3'),
                 t('features.liveF4'), t('features.liveF5'), t('features.liveF6')],
      href: localized('/live'), cta: t('features.liveCta'),
      color: 'from-emerald-500 to-teal-500',
      gradient: 'from-emerald-50 to-teal-50 dark:from-emerald-950/30 dark:to-teal-950/30',
      ring: 'ring-emerald-500/20', available: false,
      comingSoon: t('features.comingSoon'),
    },
  ];

  const comparison = [
    { name: t('features.cmp1'), desktop: true, live: true },
    { name: t('features.cmp2'), desktop: true, live: false },
    { name: t('features.cmp3'), desktop: true, live: true },
    { name: t('features.cmp4'), desktop: true, live: false },
    { name: t('features.cmp5'), desktop: false, live: true },
    { name: t('features.cmp6'), desktop: true, live: false },
    { name: t('features.cmp7'), desktop: true, live: true },
    { name: t('features.cmp8'), desktop: true, live: false },
    { name: t('features.cmp9'), desktop: true, live: true },
    { name: t('features.cmp10'), desktop: true, live: true },
  ];

  const steps = [
    { icon: Mic, title: t('steps.step1Title'), desc: t('steps.step1Desc'), color: 'from-violet-500 to-violet-600' },
    { icon: Languages, title: t('steps.step2Title'), desc: t('steps.step2Desc'), color: 'from-blue-500 to-blue-600' },
    { icon: Sparkles, title: t('steps.step3Title'), desc: t('steps.step3Desc'), color: 'from-emerald-500 to-emerald-600' },
  ];

  return (
    <div className="relative min-h-screen text-gray-900 dark:text-gray-50">
      <SiteHeader />
      <SectionSideNav
        sections={[
          { id: 'how-it-works', labelKey: 'how' },
          { id: 'features', labelKey: 'features' },
          { id: 'capabilities', labelKey: 'capabilities' },
          { id: 'pricing', labelKey: 'pricing' }
        ]}
      />


      {/* HERO */}
      <section className="relative overflow-hidden pt-28 sm:pt-36 pb-16 sm:pb-24">
        <div className="absolute inset-0 -z-10" aria-hidden="true">
          <div className="aurora">
            <div className="absolute top-[-10%] left-[-10%] w-[60%] h-[60%] rounded-full bg-violet-400/25 dark:bg-violet-600/20" />
            <div className="absolute top-[10%] right-[-15%] w-[55%] h-[55%] rounded-full bg-blue-400/20 dark:bg-blue-600/15" />
            <div className="absolute bottom-[-20%] left-1/3 w-[40%] h-[40%] rounded-full bg-cyan-300/15 dark:bg-cyan-600/10" />
          </div>
          <div className="absolute inset-0 grid-fade bg-[linear-gradient(to_right,rgba(0,0,0,0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgba(0,0,0,0.05)_1px,transparent_1px)] dark:bg-[linear-gradient(to_right,rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:56px_56px]" />
          <div className="grain" />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 text-center lg:text-left">
              {/* Announcement pill — high-contrast outline that Vercel /
                  Linear use for product launches. Brand-gradient border
                  + subtle inner glow pulls the eye before the H1. */}
              <div data-reveal className="slide-in-left flex justify-center lg:justify-start mb-5">
                <a href={localized('/#pricing')} className="group relative inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full text-xs font-medium text-gray-700 dark:text-gray-200 bg-white/70 dark:bg-gray-900/60 backdrop-blur-md border border-violet-200/60 dark:border-violet-800/40 hover:border-violet-300 dark:hover:border-violet-700 transition-all shadow-sm hover:shadow-md">
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-gradient-to-r from-violet-600 via-blue-500 to-cyan-400 text-white text-[10px] font-bold tracking-wide shadow-sm">
                    <Sparkles className="h-3 w-3" />NEW
                  </span>
                  <span className="hidden sm:inline">{t('hero.announcement')}</span>
                  <ChevronRight className="h-3 w-3 opacity-60 group-hover:translate-x-0.5 transition-transform" />
                </a>
              </div>

              <div data-reveal className="slide-in-left">
                <Badge variant="secondary" className="mb-5 px-3 py-1 text-xs inline-flex items-center gap-1.5 border border-violet-200/60 dark:border-violet-800/40 bg-violet-50/80 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300">
                  <span className="relative inline-flex w-1.5 h-1.5 rounded-full bg-violet-500 ring-pulse text-violet-500" />
                  {t('hero.badge')}
                </Badge>
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight mb-5 leading-[1.05]">
                <span className="mask-up"><span className="bg-gradient-to-r from-violet-600 via-blue-500 to-cyan-400 bg-clip-text text-transparent gradient-pan">{t('hero.title')}</span></span>
              </h1>

              <p data-reveal className="slide-in-left text-base sm:text-lg text-gray-800 dark:text-gray-200 font-medium mb-3" style={{ transitionDelay: '0.1s' }}>{t('hero.subtitle')}</p>
              <p data-reveal className="slide-in-left text-sm sm:text-base text-gray-500 dark:text-gray-400 max-w-lg mx-auto lg:mx-0 mb-7 leading-relaxed" style={{ transitionDelay: '0.18s' }}>{t('hero.desc')}</p>

              <div data-reveal className="slide-in-left flex items-center justify-center lg:justify-start gap-3 flex-wrap" style={{ transitionDelay: '0.26s' }}>
                <Button size="lg" variant="brand" className="h-12 px-6 text-sm" asChild>
                  <a href={DESKTOP_DOWNLOAD.href} target="_blank" rel="noopener noreferrer">
                    <Download className="mr-2 h-4 w-4" />
                    {t('hero.cta')}
                    <ChevronRight className="ml-1 h-4 w-4" />
                  </a>
                </Button>
                <Button size="lg" variant="outline" className="h-12 px-6 text-sm btn-magnetic backdrop-blur-sm bg-white/60 dark:bg-gray-900/40 border-gray-200/80 dark:border-gray-700/60 hover:bg-white dark:hover:bg-gray-900" asChild>
                  <Link href={localized('/live')}>{t('hero.ctaLive')}</Link>
                </Button>
              </div>

              {/* Meta row: combine the "free" dot, format list, and product
                  chips into ONE compact row on mobile. On desktop they expand
                  to two visual rows. Each item hides below `sm:` and is
                  non-essential context — the CTAs above carry the conversion. */}
              <div data-reveal className="slide-in-left mt-5 flex items-center justify-center lg:justify-start gap-2 flex-wrap text-[11px]" style={{ transitionDelay: '0.38s' }}>
                <span className="hidden sm:inline-flex items-center gap-1.5 text-gray-500 dark:text-gray-400">
                  <span className="relative inline-flex w-2 h-2 rounded-full bg-emerald-500 ring-pulse text-emerald-500" />
                  {t('hero.freeTag')}
                </span>
                <span className="hidden md:inline-flex items-center gap-1.5 text-gray-400">
                  <span className="text-gray-300 dark:text-gray-600">·</span>
                  {t('hero.formats')}
                </span>
                <Link href={localized('/desktop')} className="group inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-100/70 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-xs font-medium hover:bg-blue-200 dark:hover:bg-blue-900/50 transition-all hover:-translate-y-0.5">
                  💻 {t('hero.chipDesktop')}
                </Link>
                <Link href={localized('/live')} className="group inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-100/70 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-200 dark:hover:bg-emerald-900/50 transition-all hover:-translate-y-0.5">
                  🔌 {t('hero.chipLive')}
                </Link>
              </div>
            </div>

            <div data-reveal className="lg:col-span-6 hidden lg:block scale-in" style={{ transitionDelay: '0.1s' }}>
              <div className="relative">
                <div className="absolute -inset-4 rounded-3xl bg-gradient-to-br from-violet-500/10 via-blue-500/5 to-cyan-400/10 blur-2xl" aria-hidden="true" />
                <ScreenshotPlaceholder shot={SCREENSHOTS.homeDesktop} />

              </div>
            </div>
          </div>

          <div data-reveal className="slide-in-left mt-16 sm:mt-20 grid grid-cols-2 sm:grid-cols-4 gap-px rounded-2xl overflow-hidden bg-gray-200/60 dark:bg-gray-800/60 ring-1 ring-gray-200/60 dark:ring-gray-800/60" style={{ transitionDelay: '0.5s' }}>
            {[
              { value: '14+', label: t('stats.languages') },
              { value: '100%', label: t('stats.localOption') },
              { value: '0', suffix: ' accounts', label: t('stats.noAccount') },
              { value: '4', suffix: ' formats', label: t('stats.exportFormats') },
            ].map((s, i) => (
              <div key={i} className="bg-white/80 dark:bg-gray-950/80 backdrop-blur p-5 sm:p-6 text-center">
                <div className="text-2xl sm:text-3xl font-bold tabular-nums text-gray-900 dark:text-white">{s.value}{s.suffix || ''}</div>
                <div className="text-[11px] uppercase tracking-wider text-gray-500 dark:text-gray-400 mt-1.5">{s.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* TRUSTED — partner wall. Two rows on desktop (different speeds
          for parallax), single row on mobile. Muted brand text + tiny
          abstract mark to feel like a real logo wall, not a tag cloud. */}
      <section className="py-16 sm:py-20 border-y border-gray-200/60 dark:border-gray-800/60 overflow-hidden bg-white/40 dark:bg-gray-950/40 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-8">
            <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-gray-500 dark:text-gray-400">
              <span className="h-px w-8 bg-gradient-to-r from-transparent to-gray-300 dark:to-gray-700" />
              {t('trusted.by')}
              <span className="h-px w-8 bg-gradient-to-l from-transparent to-gray-300 dark:to-gray-700" />
            </p>
          </div>
          <div className="relative overflow-hidden">
            <div className="absolute inset-y-0 left-0 w-24 sm:w-40 bg-gradient-to-r from-white/95 dark:from-gray-950/95 to-transparent z-10 pointer-events-none" />
            <div className="absolute inset-y-0 right-0 w-24 sm:w-40 bg-gradient-to-l from-white/95 dark:from-gray-950/95 to-transparent z-10 pointer-events-none" />
            <div className="animate-scroll flex gap-3 items-center">
              {[...t.raw('trusted.brands'), ...t.raw('trusted.brands')]
                .map((name, i) => (
                  <span key={'row1-' + name + '-' + i} className="group inline-flex items-center gap-2.5 px-5 py-2.5 rounded-xl bg-white/80 dark:bg-gray-900/60 text-gray-700 dark:text-gray-200 text-sm font-semibold whitespace-nowrap border border-gray-200/60 dark:border-gray-800/60 hover:border-gray-300 dark:hover:border-gray-700 hover:shadow-sm transition-all">
                    <span className="inline-flex w-5 h-5 rounded-md bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-800 dark:to-gray-700 items-center justify-center text-[10px] font-bold text-gray-500 dark:text-gray-400 group-hover:from-violet-100 group-hover:to-blue-100 dark:group-hover:from-violet-900/40 dark:group-hover:to-blue-900/40 group-hover:text-violet-600 dark:group-hover:text-violet-300 transition-all">{name.charAt(0)}</span>
                    {name}
                  </span>
                ))}
            </div>
            <div className="animate-scroll flex gap-3 items-center mt-3" style={{ animationDirection: 'reverse', animationDuration: '55s' }}>
              {[...t.raw('trusted.brands').reverse(), ...t.raw('trusted.brands').reverse()]
                .map((name, i) => (
                  <span key={'row2-' + name + '-' + i} className="group inline-flex items-center gap-2.5 px-5 py-2.5 rounded-xl bg-white/80 dark:bg-gray-900/60 text-gray-700 dark:text-gray-200 text-sm font-semibold whitespace-nowrap border border-gray-200/60 dark:border-gray-800/60 hover:border-gray-300 dark:hover:border-gray-700 hover:shadow-sm transition-all">
                    <span className="inline-flex w-5 h-5 rounded-md bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-800 dark:to-gray-700 items-center justify-center text-[10px] font-bold text-gray-500 dark:text-gray-400 group-hover:from-violet-100 group-hover:to-blue-100 dark:group-hover:from-violet-900/40 dark:group-hover:to-blue-900/40 group-hover:text-violet-600 dark:group-hover:text-violet-300 transition-all">{name.charAt(0)}</span>
                    {name}
                  </span>
                ))}
            </div>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="how-it-works" className="relative py-24 sm:py-32 overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-transparent via-gray-50/40 to-transparent dark:via-gray-900/20" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left text-center mb-16">
            <Badge variant="outline" className="mb-4 px-3 py-1 border-violet-200/60 dark:border-violet-800/40 text-violet-700 dark:text-violet-300 bg-violet-50/60 dark:bg-violet-950/40">{t('steps.badge')}</Badge>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4">{t('steps.title')}</h2>
            <p className="text-gray-500 dark:text-gray-400 max-w-lg mx-auto">{t('steps.desc')}</p>
          </div>
          <div className="relative">
            <div className="hidden md:block absolute top-9 left-0 right-0 h-px bg-gradient-to-r from-transparent via-gray-300 dark:via-gray-700 to-transparent" aria-hidden="true" />
            <div className="grid md:grid-cols-3 gap-10 md:gap-8 relative">
              {steps.map((step, i) => {
                const Icon = step.icon;
                return (
                  <div key={i} data-reveal className="slide-in-left flex flex-col items-center text-center" style={{ transitionDelay: `${i * 0.12}s` }}>
                    <div className="relative z-10 mb-6">
                      <div className={`w-[72px] h-[72px] rounded-2xl bg-gradient-to-br ${step.color} flex items-center justify-center shadow-lg shadow-violet-500/20 tilt-card`}>
                        <Icon className="h-7 w-7 text-white" />
                      </div>
                      <div className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-white dark:bg-gray-950 border-2 border-violet-200 dark:border-violet-800 flex items-center justify-center text-xs font-bold text-violet-600 dark:text-violet-400 shadow-sm">
                        {i + 1}
                      </div>
                    </div>
                    <h3 className="text-lg font-bold mb-2">{step.title}</h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400 max-w-xs leading-relaxed">{step.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* FEATURES (PRODUCTS) */}
      <section id="features" className="relative py-24 sm:py-32">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left text-center mb-14">
            <Badge variant="outline" className="mb-4 px-3 py-1 border-blue-200/60 dark:border-blue-800/40 text-blue-700 dark:text-blue-300 bg-blue-50/60 dark:bg-blue-950/40">{t('features.badge')}</Badge>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4">{t('features.title')}</h2>
            <p className="text-gray-500 dark:text-gray-400 max-w-xl mx-auto">{t('features.desc')}</p>
          </div>

          <div className="grid md:grid-cols-2 gap-6 mb-20 max-w-4xl mx-auto">
            {products.map((p, i) => (
              <div key={i} data-reveal className={`slide-in-left relative rounded-2xl border border-gray-200 dark:border-gray-800 bg-gradient-to-b ${p.gradient} p-7 flex flex-col tilt-card hover:ring-1 ${p.ring} hover:shadow-2xl`} style={{ transitionDelay: `${i * 0.1}s` }}>
                {p.comingSoon && (
                  <div className="absolute top-4 right-4">
                    <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 rounded-full border border-amber-200/60 dark:border-amber-800/60">{p.comingSoon}</span>
                  </div>
                )}
                <div className="text-4xl mb-4">{p.icon}</div>
                <h3 className="font-bold text-xl mb-1.5">{p.title}</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-4 font-medium uppercase tracking-wider">{p.useCase}</p>
                <p className="text-sm text-gray-600 dark:text-gray-300 mb-5 flex-1 leading-relaxed">{p.desc}</p>
                <ul className="space-y-2.5 mb-6 border-t border-gray-200/60 dark:border-gray-700/60 pt-4">
                  {p.features.map((f, j) => (
                    <li key={j} className="flex items-center gap-2.5 text-sm text-gray-700 dark:text-gray-200">
                      <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-900/40 shrink-0">
                        <Check className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400" strokeWidth={3} />
                      </span>
                      {f}
                    </li>
                  ))}
                </ul>
                {p.available ? (
                  <Button asChild className={`bg-gradient-to-r ${p.color} text-white shadow-md btn-magnetic`}>
                    <Link href={p.href}>{p.cta}<ArrowRight className="ml-1.5 h-4 w-4" /></Link>
                  </Button>
                ) : (
                  <Button asChild variant="outline" className="border-dashed border-gray-300 dark:border-gray-700">
                    <Link href={p.href}>{p.cta}</Link>
                  </Button>
                )}
              </div>
            ))}
          </div>

          <div data-reveal className="slide-in-left max-w-3xl mx-auto">
            <h3 className="text-center text-lg font-bold mb-8">{t('features.comparisonTitle')}</h3>
            <div className="overflow-x-auto rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-white/80 dark:bg-gray-900/60 backdrop-blur shadow-sm">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200/80 dark:border-gray-800/80">
                    <th className="text-left py-4 px-6 font-semibold text-gray-900 dark:text-white w-48">{t('features.colFeature')}</th>
                    <th className="text-center py-4 px-4 font-semibold text-blue-600">💻 {t('features.colDesktop')}</th>
                    <th className="text-center py-4 px-4 font-semibold text-emerald-600">🔌 {t('features.colLive')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100/80 dark:divide-gray-800/80">
                  {comparison.map((row, i) => (
                    <tr key={i} data-reveal className="slide-in-left hover:bg-gray-50/60 dark:hover:bg-gray-900/40 transition-colors" style={{ transitionDelay: `${i * 0.04}s` }}>
                      <td className="py-3.5 px-6 text-gray-700 dark:text-gray-300 font-medium">{row.name}</td>
                      {['desktop', 'live'].map((col) => (
                        <td key={col} className="text-center py-3.5 px-4">
                          {row[col] ? (
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-900/40 scale-in">
                              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={3} />
                            </span>
                          ) : (
                            <span className="text-gray-300 dark:text-gray-600 text-xs">—</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-16">
              <h3 className="text-center text-lg font-bold mb-8">{t('features.chooseTitle')}</h3>
              <div className="grid sm:grid-cols-2 gap-4 max-w-2xl mx-auto">
                {[
                  { icon: '🌍', title: t('features.scenarioTeams'), desc: t('features.scenarioTeamsDesc'), bg: 'bg-blue-50/60 dark:bg-blue-950/20 border-blue-200/60 dark:border-blue-800/40' },
                  { icon: '🎬', title: t('features.scenarioContent'), desc: t('features.scenarioContentDesc'), bg: 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200/60 dark:border-emerald-800/40' },
                ].map((item, i) => (
                  <div key={i} data-reveal className={`${item.bg} rounded-2xl p-6 border tilt-card`} style={{ transitionDelay: `${i * 0.08}s` }}>
                    <div className="text-2xl mb-3">{item.icon}</div>
                    <h4 className="font-bold text-sm mb-2">{item.title}</h4>
                    <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">{item.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CAPABILITY BENTO — one feature card per cell with varied size /
          accent / media type. Pattern matches Vercel / Linear home pages:
          the first card is double-width with a gradient halo + floating
          preview; the others are standard tiles in a 12-col layout. */}
      <section id="capabilities" className="py-24 sm:py-32 border-y border-gray-200/60 dark:border-gray-800/60 bg-gradient-to-b from-gray-50/40 via-white/0 to-gray-50/40 dark:from-gray-900/20 dark:via-gray-950/0 dark:to-gray-900/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left text-center mb-14">
            <Badge variant="outline" className="mb-4 px-3 py-1 border-violet-200/60 dark:border-violet-800/40 text-violet-700 dark:text-violet-300 bg-violet-50/60 dark:bg-violet-950/40">{t('capabilities.badge')}</Badge>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-3">{t('capabilities.title')}</h2>
            <p className="text-gray-500 dark:text-gray-400 max-w-xl mx-auto">{t('capabilities.subtitle')}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-6 lg:grid-cols-12 gap-3 sm:gap-4">
            {/* Hero card — 8-col, gradient halo + floating subtitle preview */}
            <div data-reveal className="scale-in md:col-span-3 lg:col-span-8 relative overflow-hidden rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-gradient-to-br from-violet-50 via-white to-blue-50 dark:from-violet-950/40 dark:via-gray-950 dark:to-blue-950/40 p-6 sm:p-8 group hover:shadow-xl hover:border-violet-300 dark:hover:border-violet-700 transition-all">
              <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-violet-400/20 dark:bg-violet-600/20 blur-3xl" aria-hidden="true" />
              <div className="absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-blue-400/15 dark:bg-blue-600/15 blur-3xl" aria-hidden="true" />
              <div className="relative grid sm:grid-cols-[1fr_auto] gap-4 sm:gap-6 items-start">
                <div>
                  <div className="inline-flex w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-blue-500 items-center justify-center shadow-lg shadow-violet-500/30 mb-4">
                    <Languages className="h-5 w-5 text-white" />
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold tracking-tight mb-2">{t('capabilities.heroTitle')}</h3>
                  <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed max-w-md mb-5">{t('capabilities.heroDesc')}</p>
                  <div className="flex flex-wrap gap-2">
                    {['EN', '中文', '日本語', '한국어', 'Français', '+9'].map((lang, i) => (
                      <span key={i} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/70 dark:bg-gray-900/60 border border-violet-200/60 dark:border-violet-800/40 text-xs font-semibold text-gray-700 dark:text-gray-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-violet-500" />
                        {lang}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="hidden sm:block relative shrink-0">
                  <div className="rounded-xl bg-white/95 dark:bg-gray-950/90 border border-gray-200 dark:border-gray-800 p-3 shadow-lg backdrop-blur-md w-44">
                    <div className="text-[10px] font-mono text-gray-400 mb-1">SUBTITLE</div>
                    <div className="text-xs font-semibold text-gray-900 dark:text-white mb-1">Local · offline</div>
                    <div className="text-[10px] text-gray-500 leading-snug">{t('capabilities.heroBadge1')}</div>
                    <div className="mt-2 h-1.5 rounded-full bg-gradient-to-r from-violet-500 via-blue-500 to-cyan-400" />
                  </div>
                </div>
              </div>
            </div>

            {/* Stat card — 4-col, blue, big number */}
            <div data-reveal className="scale-in md:col-span-3 lg:col-span-4 relative overflow-hidden rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-gradient-to-br from-blue-50 to-cyan-50 dark:from-blue-950/40 dark:to-cyan-950/40 p-6 group hover:shadow-xl hover:border-blue-300 dark:hover:border-blue-700 transition-all">
              <div className="absolute -top-12 -right-12 w-40 h-40 rounded-full bg-blue-400/20 blur-2xl" aria-hidden="true" />
              <div className="relative">
                <div className="inline-flex w-9 h-9 rounded-lg bg-blue-500/10 items-center justify-center mb-3">
                  <Zap className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                </div>
                <h3 className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums mb-1">42<small className="text-base font-semibold text-gray-500">ms</small></h3>
                <p className="text-xs text-gray-600 dark:text-gray-400 mb-3 leading-relaxed">{t('capabilities.statDesc')}</p>
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  <span className="relative inline-flex w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {t('capabilities.statLive')}
                </div>
              </div>
            </div>

            {/* Local-first card — 6-col, with EQ waveform preview */}
            <div data-reveal className="scale-in md:col-span-3 lg:col-span-6 relative overflow-hidden rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-white dark:bg-gray-950/60 p-6 group hover:shadow-xl hover:border-emerald-300 dark:hover:border-emerald-700 transition-all">
              <div className="relative grid sm:grid-cols-[1fr_140px] gap-4 items-center">
                <div>
                  <div className="inline-flex w-9 h-9 rounded-lg bg-gradient-to-br from-emerald-500/15 to-teal-500/15 items-center justify-center mb-3">
                    <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <h3 className="font-bold text-base mb-1.5">{t('capabilities.localTitle')}</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">{t('capabilities.localDesc')}</p>
                </div>
                <div className="hidden sm:flex items-end justify-center gap-0.5 h-16 px-2 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/40 dark:border-emerald-900/40">
                  {[8, 14, 22, 16, 28, 12, 18, 24, 14, 10, 20, 16].map((h, i) => (
                    <span key={i} className="w-1 bg-gradient-to-t from-emerald-500 to-teal-400 rounded-full wave-bar" style={{ height: h + 'px', animationDelay: `${i * 0.08}s` }} />
                  ))}
                </div>
              </div>
            </div>

            {/* BYO card — 6-col, dark code preview */}
            <div data-reveal className="scale-in md:col-span-3 lg:col-span-6 relative overflow-hidden rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-gray-900 dark:bg-black p-6 group hover:shadow-xl transition-all">
              <div className="relative">
                <div className="inline-flex w-9 h-9 rounded-lg bg-white/10 items-center justify-center mb-3">
                  <Cpu className="h-4 w-4 text-violet-300" />
                </div>
                <h3 className="font-bold text-base text-white mb-1.5">{t('capabilities.byoTitle')}</h3>
                <p className="text-xs text-gray-400 leading-relaxed mb-3">{t('capabilities.byoDesc')}</p>
                <div className="rounded-lg bg-black/60 border border-white/10 p-2.5 font-mono text-[10px] sm:text-[11px] leading-relaxed">
                  <div><span className="text-violet-400">const</span> <span className="text-blue-300">translator</span> = <span className="text-emerald-400">new</span> <span className="text-yellow-300">TranscribePro</span><span className="text-orange-300">&#123;</span></div>
                  <div className="pl-3"><span className="text-violet-400">provider</span>: <span className="text-emerald-300">{"'"}ollama{"'"}</span>,</div>
                  <div className="pl-3"><span className="text-violet-400">asr</span>: <span className="text-emerald-300">{"'"}faster-whisper{"'"}</span>,</div>
                  <div className="pl-3"><span className="text-violet-400">local</span>: <span className="text-orange-400">true</span>,</div>
                  <div><span className="text-orange-300">&#125;</span>);</div>
                </div>
              </div>
            </div>

            {/* Microphone card — 6-col */}
            <div data-reveal className="scale-in md:col-span-3 lg:col-span-6 relative overflow-hidden rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/30 p-6 group hover:shadow-xl hover:border-amber-300 dark:hover:border-amber-700 transition-all">
              <div className="relative">
                <div className="inline-flex w-9 h-9 rounded-lg bg-gradient-to-br from-amber-500/15 to-orange-500/15 items-center justify-center mb-3">
                  <Mic className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                </div>
                <h3 className="font-bold text-base mb-1.5">{t('capabilities.micTitle')}</h3>
                <p className="text-xs text-gray-700 dark:text-gray-300 leading-relaxed">{t('capabilities.micDesc')}</p>
              </div>
            </div>

            {/* World card — 6-col */}
            <div data-reveal className="scale-in md:col-span-3 lg:col-span-6 relative overflow-hidden rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-gradient-to-br from-pink-50 to-rose-50 dark:from-pink-950/30 dark:to-rose-950/30 p-6 group hover:shadow-xl hover:border-pink-300 dark:hover:border-pink-700 transition-all">
              <div className="relative">
                <div className="inline-flex w-9 h-9 rounded-lg bg-gradient-to-br from-pink-500/15 to-rose-500/15 items-center justify-center mb-3">
                  <Globe className="h-4 w-4 text-pink-600 dark:text-pink-400" />
                </div>
                <h3 className="font-bold text-base mb-1.5">{t('capabilities.worldTitle')}</h3>
                <p className="text-xs text-gray-700 dark:text-gray-300 leading-relaxed">{t('capabilities.worldDesc')}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* OPEN-SOURCE PROMISE — verifiable claims only, no invented
          testimonials. Every bullet can be checked against the repo. */}
      <section className="py-24">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="scale-in relative rounded-3xl border border-gray-200/80 dark:border-gray-800/80 bg-gradient-to-br from-violet-50/40 via-white to-blue-50/40 dark:from-violet-950/20 dark:via-gray-950 dark:to-blue-950/20 p-8 sm:p-10 shadow-sm">
            <Shield className="h-8 w-8 text-violet-400 mb-3" />
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight mb-6 leading-snug">
              {t('promise.title')}
            </h2>
            <ul className="grid sm:grid-cols-2 gap-3 text-sm text-gray-700 dark:text-gray-200">
              {[t('pricing.freeBullet1'), t('pricing.freeBullet2'), t('pricing.freeBullet3'), t('pricing.freeBullet4')].map((b, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 shrink-0 mt-0.5">
                    <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" strokeWidth={3} />
                  </span>
                  {b}
                </li>
              ))}
            </ul>
            <div className="mt-7">
              <a href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer" className="link-underline inline-flex items-center gap-1.5 text-sm font-semibold text-violet-600 dark:text-violet-400">
                <Code2 className="h-4 w-4" />
                {t('promise.cta')}
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* PRICING */}
      <section id="pricing" className="relative py-24 sm:py-32 overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-gray-50/40 via-white/60 to-gray-50/40 dark:from-gray-900/20 dark:via-gray-950/60 dark:to-gray-900/20" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left text-center mb-12">
            <Badge variant="outline" className="mb-4 px-3 py-1 border-emerald-200/60 dark:border-emerald-800/40 text-emerald-700 dark:text-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/40">{t('pricing.badge')}</Badge>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4">{t('pricing.title')}</h2>
            <p className="text-gray-500 dark:text-gray-400 max-w-lg mx-auto">{t('pricing.desc')}</p>
            <div className="inline-flex items-center gap-3 mt-6 p-1 rounded-full border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900">
              <button onClick={() => setYearly(false)} className={'px-4 py-1.5 text-sm rounded-full transition-all ' + (!yearly ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300')} aria-pressed={!yearly}>{t('pricing.monthly')}</button>
              <button onClick={() => setYearly(true)} className={'px-4 py-1.5 text-sm rounded-full transition-all inline-flex items-center gap-1.5 ' + (yearly ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300')} aria-pressed={yearly}>
                {t('pricing.yearly')}<span className="text-[10px] font-bold text-emerald-500">{t('pricing.save')}</span>
              </button>
            </div>
          </div>
          <PricingCards yearly={yearly} />
          <p data-reveal className="slide-in-left text-center text-xs text-gray-400 mt-4">{t('pricing.subscribeNote')}</p>
          <p data-reveal className="slide-in-left text-center text-xs text-gray-400 mt-2" style={{ transitionDelay: '0.1s' }}>{t('pricing.guarantee')}</p>
        </div>
      </section>

      {/* TRUST BADGES */}
      <section className="py-14 border-y border-gray-100 dark:border-gray-800/60 bg-white/70 dark:bg-gray-950/70 backdrop-blur-sm">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-center gap-6 sm:gap-10 flex-wrap">
            {[
              { icon: Shield, label: t('trust.private') },
              { icon: Shield, label: t('trust.noTrain') },
              { icon: Shield, label: t('trust.refund') },
              { icon: Zap, label: t('trust.realtime') },
              { icon: Settings2, label: t('trust.byo') },
            ].map((badge, i) => {
              const Icon = badge.icon;
              return (
                <div key={i} data-reveal className="scale-in flex items-center gap-2.5 text-sm text-gray-500 dark:text-gray-400 group" style={{ transitionDelay: `${i * 0.05}s` }}>
                  <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-gray-100 dark:bg-gray-900 group-hover:bg-violet-100 dark:group-hover:bg-violet-900/30 transition-colors">
                    <Icon className="h-4 w-4 text-gray-500 group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors" />
                  </span>
                  <span className="font-medium text-gray-600 dark:text-gray-300">{badge.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <FAQ />

      {/* CTA */}
      <section className="relative isolate py-24 sm:py-32 overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-gradient-to-br from-violet-600 via-violet-500 to-blue-500" />
        <div className="absolute inset-0 -z-10 opacity-40" aria-hidden="true">
          <div className="aurora">
            <div className="absolute top-[-20%] left-[-10%] w-[60%] h-[60%] rounded-full bg-violet-300/40 drift-slow" />
            <div className="absolute bottom-[-20%] right-[-10%] w-[60%] h-[60%] rounded-full bg-cyan-300/40 drift-slower" />
          </div>
        </div>
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_50%_50%,rgba(255,255,255,0.15),transparent_60%)]" />
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 data-reveal className="blur-in text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white mb-5">{t('cta.title')}</h2>
          <p data-reveal className="slide-in-left text-white/85 text-base sm:text-lg mb-8 max-w-lg mx-auto leading-relaxed">{t('cta.desc')}</p>
          <div data-reveal className="slide-in-left flex items-center justify-center gap-3 flex-wrap" style={{ transitionDelay: '0.15s' }}>
            <Button size="lg" className="h-12 px-8 text-base bg-white text-violet-600 hover:bg-violet-50 shadow-2xl shadow-black/20 btn-magnetic" asChild>
              <a href={DESKTOP_DOWNLOAD.href} target="_blank" rel="noopener noreferrer">{t('cta.button')}<ArrowRight className="ml-2 h-5 w-5" /></a>
            </Button>
            <Button size="lg" variant="outline" className="h-12 px-8 text-base bg-white/10 border-white/40 text-white hover:bg-white/20 backdrop-blur-sm btn-magnetic" asChild>
              <Link href={localized('/live')}>{t('cta.buttonLive')}</Link>
            </Button>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}