'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import ShareButtons from '@/components/ShareButtons';
import FAQ from '@/components/FAQ';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import ScreenshotPlaceholder from '@/components/ScreenshotPlaceholder';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import { DESKTOP_DOWNLOAD } from '@/lib/download';
import { SCREENSHOTS } from '@/lib/screenshots';
import {
  Download, Mic, Globe, Monitor, Headphones, Languages, Zap, Shield,
  MessageSquareText, HardDrive, Cpu, Wifi, Info, Package, FolderOpen, Play, Check, Copy, CheckCheck,
} from 'lucide-react';

function DesktopPage() {
  const t = useTranslations('desktopPage');
  const tShot = useTranslations('screenshots');
  const locale = useLocale();
  const [copied, setCopied] = useState(false);
  const dl = DESKTOP_DOWNLOAD;
  const localized = (p) => `/${locale}${p}`;
  const downloadMeta = t('downloadMeta', { version: dl.version, size: dl.sizeLabel, platform: dl.platform });

  return (
    <div className="relative min-h-screen text-gray-900 dark:text-gray-50">
      <SiteHeader variant="solid" />

      <section className="relative overflow-hidden pt-28 pb-16 sm:pt-36 sm:pb-20">
        <div className="absolute inset-0 -z-10" aria-hidden="true">
          <div className="aurora">
            <div className="absolute top-[-10%] left-[-5%] w-[55%] h-[55%] rounded-full bg-blue-400/35 dark:bg-blue-600/25 drift-slow" />
            <div className="absolute top-[10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-cyan-400/25 dark:bg-cyan-600/15 drift-slower" />
          </div>
          <div className="absolute inset-0 grid-fade bg-[linear-gradient(to_right,rgba(0,0,0,0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgba(0,0,0,0.05)_1px,transparent_1px)] dark:bg-[linear-gradient(to_right,rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:56px_56px]" />
          <div className="grain" />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 text-center lg:text-left">
              <div data-reveal className="slide-in-left flex items-center gap-2 mb-5 flex-wrap justify-center lg:justify-start">
                <Badge className="bg-blue-100/80 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 px-3 py-1 border border-blue-200/60 dark:border-blue-800/40">{t('badge')}</Badge>
                <Badge variant="outline" className="font-mono text-xs border-gray-200/60 dark:border-gray-700/60">v{dl.version}</Badge>
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-bold mb-4 leading-[1.05] tracking-tight">
                <span className="mask-up"><span className="bg-gradient-to-r from-blue-600 via-cyan-500 to-teal-400 bg-clip-text text-transparent gradient-pan">{t('title1')}</span></span>
                <br />
                <span className="text-gray-900 dark:text-white text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight block mt-2">{t('title2')}</span>
              </h1>

              <p data-reveal className="slide-in-left text-base text-gray-500 dark:text-gray-400 mb-7 leading-relaxed max-w-xl mx-auto lg:mx-0" style={{ transitionDelay: '0.15s' }}>{t('desc')}</p>

              <div data-reveal className="slide-in-left flex items-center gap-3 flex-wrap justify-center lg:justify-start" style={{ transitionDelay: '0.22s' }}>
                <Button size="lg" variant="brand-blue" className="h-12 px-6 text-sm" asChild>
                  <a href={dl.href} target="_blank" rel="noopener noreferrer">
                    <Download className="h-5 w-5 mr-2" />
                    {t('download')}
                  </a>
                </Button>
                <Button size="lg" variant="outline" className="h-12 px-6 text-sm btn-magnetic backdrop-blur-sm bg-white/60 dark:bg-gray-900/40" asChild>
                  <a href="#download">{t('dlInfoTitle')}</a>
                </Button>
              </div>

              <p data-reveal className="slide-in-left text-xs text-gray-400 mt-3 inline-flex items-center gap-2" style={{ transitionDelay: '0.3s' }}>
                <span className="relative inline-flex w-1.5 h-1.5 rounded-full bg-emerald-500 ring-pulse text-emerald-500" />
                {downloadMeta}
              </p>
              <p data-reveal className="slide-in-left text-xs text-gray-400 mt-1" style={{ transitionDelay: '0.36s' }}>{t('note')}</p>
            </div>

            <div data-reveal className="lg:col-span-6 hidden lg:block scale-in" style={{ transitionDelay: '0.1s' }}>
              <div className="relative">
                <div className="absolute -inset-4 rounded-3xl bg-gradient-to-br from-blue-500/15 via-cyan-500/10 to-teal-400/15 blur-2xl" aria-hidden="true" />
                <ScreenshotPlaceholder shot={SCREENSHOTS.desktopMain} />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="py-14 sm:py-20 bg-gray-50/50 dark:bg-gray-900/30 border-y border-gray-100 dark:border-gray-800/60">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left text-center mb-10">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight mb-2">{tShot('galleryTitle')}</h2>
            <p className="text-sm text-gray-500">{tShot('galleryDesc')}</p>
          </div>
          <div className="grid md:grid-cols-2 gap-6">
            <div data-reveal className="scale-in tilt-card" style={{ transitionDelay: '0.05s' }}><ScreenshotPlaceholder shot={SCREENSHOTS.desktopMain} /></div>
            <div data-reveal className="scale-in tilt-card" style={{ transitionDelay: '0.15s' }}><ScreenshotPlaceholder shot={SCREENSHOTS.desktopOverlay} /></div>
            <div data-reveal className="scale-in tilt-card md:col-span-2 max-w-2xl mx-auto w-full" style={{ transitionDelay: '0.25s' }}><ScreenshotPlaceholder shot={SCREENSHOTS.desktopStats} /></div>
          </div>
        </div>
      </section>

      <section id="download" className="py-16 sm:py-20 border-y border-gray-100 dark:border-gray-800/60 bg-white dark:bg-gray-950">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-8">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mb-1.5">{t('dlInfoTitle')}</h2>
              <p className="text-sm text-gray-500 inline-flex items-center gap-2">
                <span className="relative inline-flex w-1.5 h-1.5 rounded-full bg-emerald-500 ring-pulse text-emerald-500" />
                {downloadMeta}
              </p>
            </div>
            <Button variant="brand-blue" className="shrink-0 shadow-md" asChild>
              <a href={dl.href} target="_blank" rel="noopener noreferrer">
                <Download className="h-4 w-4 mr-2" />{t('secondaryDownload')}
              </a>
            </Button>
          </div>

                    <div data-reveal className="slide-in-left grid sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
            {[
              { label: t('version'), value: 'v' + dl.version },
              { label: t('size'), value: dl.sizeLabel },
              { label: t('platform'), value: dl.platform },
              { label: t('format'), value: '.' + dl.format },
              { label: t('edition'), value: t('editionValue') },
            ].map((item, i) => (
              <div key={`${item.label}-${i}`} className="rounded-xl border border-gray-200/80 dark:border-gray-800/80 bg-gray-50/60 dark:bg-gray-900/50 px-4 py-3.5 tilt-card" style={{ transitionDelay: `${i * 0.04}s` }}>
                <div className="text-[11px] uppercase tracking-wider text-gray-400 mb-1">{item.label}</div>
                <div className="text-sm font-semibold text-gray-900 dark:text-white tabular-nums">{item.value}</div>
              </div>
            ))}
          </div>

          {/* SHA-256 & Portability Card */}
          <div data-reveal className="slide-in-left mb-12 p-3.5 rounded-xl border border-blue-200/70 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/20 flex items-center justify-between gap-4 flex-wrap text-xs">
            <div className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
              <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">SHA-256:</span>
              <span className="font-mono text-gray-500 dark:text-gray-400 text-[11px] truncate max-w-xs sm:max-w-md">
                {dl.sha256}
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(dl.sha256);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                } catch {
                  setCopied(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:text-blue-600 font-medium cursor-pointer transition-colors shadow-sm"
            >
              {copied ? <CheckCheck className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? t('copied') : t('copyCta')}</span>
            </button>
          </div>

          <div className="grid lg:grid-cols-2 gap-8">
            <div data-reveal className="slide-in-left">
              <h3 className="text-lg font-bold mb-5 flex items-center gap-2">
                <span className="w-1 h-5 rounded-full bg-gradient-to-b from-blue-500 to-cyan-500" />
                {t('installTitle')}
              </h3>
              <ol className="space-y-4">
                {[
                  { icon: Download, title: t('install1Title'), desc: t('install1Desc') },
                  { icon: FolderOpen, title: t('install2Title'), desc: t('install2Desc') },
                  { icon: Play, title: t('install3Title'), desc: t('install3Desc') },
                ].map((step, i) => {
                  const Icon = step.icon;
                  return (
                    <li key={i} className="group flex gap-3.5 p-3 rounded-xl border border-gray-200/60 dark:border-gray-800/60 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 transition-colors tilt-card">
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-500 text-white flex items-center justify-center shrink-0 shadow-sm group-hover:scale-110 transition-transform">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold flex items-center gap-2">
                          <span className="text-blue-600 dark:text-blue-400 text-xs font-bold tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                          {step.title}
                        </div>
                        <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{step.desc}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div data-reveal className="slide-in-right space-y-6" style={{ transitionDelay: '0.1s' }}>
              <div>
                <h3 className="text-lg font-bold mb-5 flex items-center gap-2">
                  <span className="w-1 h-5 rounded-full bg-gradient-to-b from-cyan-500 to-teal-500" />
                  {t('reqTitle')}
                </h3>
                <ul className="space-y-2.5">
                  {[
                    { icon: Monitor, text: t('reqOs') },
                    { icon: Cpu, text: t('reqRam') },
                    { icon: HardDrive, text: t('reqDisk') },
                    { icon: Wifi, text: t('reqNet') },
                    { icon: Mic, text: t('reqMic') },
                  ].map((item, i) => {
                    const Icon = item.icon;
                    return (
                      <li key={i} className="flex items-start gap-2.5 text-sm text-gray-600 dark:text-gray-300 p-2 rounded-lg hover:bg-gray-50/60 dark:hover:bg-gray-900/40 transition-colors">
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-cyan-100/60 dark:bg-cyan-900/30 shrink-0 mt-0.5">
                          <Icon className="h-3 w-3 text-cyan-600 dark:text-cyan-400" />
                        </span>
                        <span>{item.text}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="rounded-2xl border border-amber-200/60 dark:border-amber-800/40 bg-amber-50/40 dark:bg-amber-950/20 p-4 backdrop-blur-sm">
                <div className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300 mb-2">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-amber-200/60 dark:bg-amber-900/40">
                    <Info className="h-3.5 w-3.5" />
                  </span>
                  {t('tipsTitle')}
                </div>
                <ul className="space-y-2 text-xs text-amber-900/80 dark:text-amber-200/80 leading-relaxed">
                  <li className="flex gap-2.5"><Package className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" /><span>{t('tipAv')}</span></li>
                  <li className="flex gap-2.5"><Check className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" /><span>{t('tipByo')}</span></li>
                  <li className="flex gap-2.5"><Check className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" /><span>{t('tipPricing')} <Link href={localized('/#pricing')} className="underline underline-offset-2 font-medium link-underline">{t('viewPricing')}</Link></span></li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="py-16 sm:py-20 bg-gray-50/50 dark:bg-gray-900/30">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left text-center mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">{t('howTitle')}</h2>
          </div>
          <div className="grid md:grid-cols-2 gap-6">
            {[
              { icon: MessageSquareText, title: t('recvTitle'), desc: t('recvDesc'), color: 'from-blue-500 to-blue-600', items: [t('recv1'), t('recv2'), t('recv3')] },
              { icon: Globe, title: t('sendTitle'), desc: t('sendDesc'), color: 'from-cyan-500 to-cyan-600', items: [t('send1'), t('send2'), t('send3')] },
            ].map((card, i) => {
              const Icon = card.icon;
              return (
                <Card key={i} data-reveal className="border border-gray-200/80 dark:border-gray-800/80 bg-white/80 dark:bg-gray-950/60 backdrop-blur shadow-sm hover:shadow-xl tilt-card" style={{ transitionDelay: `${i * 0.08}s` }}>
                  <CardContent className="p-6">
                    <div className={`w-11 h-11 rounded-xl bg-gradient-to-br ${card.color} flex items-center justify-center mb-4 shadow-md`}>
                      <Icon className="h-5 w-5 text-white" />
                    </div>
                    <h3 className="font-bold text-lg mb-1.5">{card.title}</h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mb-3.5 leading-relaxed">{card.desc}</p>
                    <ul className="text-xs text-gray-500 dark:text-gray-400 space-y-1.5">
                      {card.items.map((item, j) => (
                        <li key={j} className="flex items-center gap-2"><Check className="h-3 w-3 text-emerald-500 shrink-0" />{item}</li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      <section className="py-16 sm:py-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left text-center mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">{t('featuresTitle')}</h2>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              { icon: Languages, title: t('fLang'), desc: t('fLangDesc') },
              { icon: Zap, title: t('fCascade'), desc: t('fCascadeDesc') },
              { icon: Monitor, title: t('fFloat'), desc: t('fFloatDesc') },
              { icon: Headphones, title: t('fTts'), desc: t('fTtsDesc') },
              { icon: Shield, title: t('fPrivate'), desc: t('fPrivateDesc') },
              { icon: Download, title: t('fExport'), desc: t('fExportDesc') },
            ].map((f, i) => {
              const Icon = f.icon;
              return (
                <div key={i} data-reveal className="scale-in group rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-white dark:bg-gray-950/50 p-5 tilt-card hover:border-blue-300 dark:hover:border-blue-700 transition-colors" style={{ transitionDelay: `${i * 0.05}s` }}>
                  <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-blue-500/15 to-cyan-500/15 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                    <Icon className="h-4 w-4 text-blue-600 dark:text-blue-400" />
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
          Use cases for the desktop product specifically (international
          meetings / content creation / language learning / accessibility).
          This is a counterpart to the scenarios section on the home page,
          but scoped to scenarios where the desktop app is the right tool.
          Layout mirrors the home scenario grid so users learn the pattern
          across pages. */}
      <section id="use-cases" className="py-20 sm:py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div data-reveal className="slide-in-left text-center mb-12">
            <Badge variant="outline" className="mb-4 px-3 py-1 border-blue-200/60 dark:border-blue-800/40 text-blue-700 dark:text-blue-300 bg-blue-50/60 dark:bg-blue-950/40">{t('scenariosBadge')}</Badge>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-3">{t('scenariosTitle')}</h2>
            <p className="text-gray-500 dark:text-gray-400 max-w-xl mx-auto">{t('scenariosDesc')}</p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 max-w-5xl mx-auto">
            {[
              { icon: Globe, title: t('sc1'), desc: t('sc1d') },
              { icon: Mic, title: t('sc2'), desc: t('sc2d') },
              { icon: Headphones, title: t('sc3'), desc: t('sc3d') },
              { icon: Monitor, title: t('sc4'), desc: t('sc4d') },
            ].map((s, i) => {
              const Icon = s.icon;
              return (
                <div key={i} data-reveal className="scale-in group p-5 rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-white dark:bg-gray-950/50 tilt-card hover:border-blue-300 dark:hover:border-blue-700 transition-colors" style={{ transitionDelay: `${i * 0.06}s` }}>
                  <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-blue-500/15 to-cyan-500/15 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                    <Icon className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  </div>
                  <h3 className="font-semibold text-sm mb-1.5">{s.title}</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">{s.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="relative py-20 sm:py-24 overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-gradient-to-br from-blue-600 via-blue-500 to-cyan-500" />
        <div className="absolute inset-0 -z-10 opacity-40" aria-hidden="true">
          <div className="aurora">
            <div className="absolute top-[-20%] left-[-10%] w-[60%] h-[60%] rounded-full bg-blue-300/40 drift-slow" />
            <div className="absolute bottom-[-20%] right-[-10%] w-[60%] h-[60%] rounded-full bg-cyan-300/40 drift-slower" />
          </div>
        </div>
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_50%_50%,rgba(255,255,255,0.15),transparent_60%)]" />
        <div className="max-w-2xl mx-auto px-4 text-center">
          <h2 data-reveal className="blur-in text-3xl sm:text-4xl font-bold tracking-tight text-white mb-4">{t('ctaTitle')}</h2>
          <p data-reveal className="slide-in-left text-white/90 text-base sm:text-lg mb-7 leading-relaxed">{t('ctaDesc')}</p>
          <div data-reveal className="slide-in-left flex items-center justify-center gap-3 flex-wrap" style={{ transitionDelay: '0.1s' }}>
            <Button size="lg" className="h-12 px-6 bg-white text-blue-600 hover:bg-blue-50 shadow-2xl shadow-black/20 btn-magnetic" asChild>
              <a href={dl.href} target="_blank" rel="noopener noreferrer">
                <Download className="h-5 w-5 mr-2" />{t('download')}
              </a>
            </Button>
            <Button size="lg" variant="outline" className="h-12 px-6 bg-white/10 border-white/40 text-white hover:bg-white/20 backdrop-blur-sm btn-magnetic" asChild>
              <Link href={localized('/live')}>{t('ctaLiveNotify')}</Link>
            </Button>
          </div>
          <p data-reveal className="slide-in-left text-xs text-white/75 mt-4" style={{ transitionDelay: '0.2s' }}>
            {downloadMeta}<br />{t('ctaNote')} <Link href={localized('/#pricing')} className="underline underline-offset-2 link-underline text-white">{t('viewPricing')}</Link>
          </p>
          <div data-reveal className="slide-in-left mt-5" style={{ transitionDelay: '0.25s' }}>
            <ShareButtons
              inverted
              url={`https://transcribepro.com/${locale}/desktop/`}
              title="TranscribePro"
            />
          </div>
        </div>
      </section>

      {/* Desktop-specific FAQ — addresses install / Windows SmartScreen /
          AV false positives / local-only operation. The global FAQ on the
          homepage covers business/pricing questions; this one is purely
          product-operational so they don't overlap. */}
      <FAQ namespace="desktopFaq" count={5} id="desktop-faq" />

      <SiteFooter />
    </div>
  );
}
export default DesktopPage;
