'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Download, Menu, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import ThemeToggle from '@/components/ThemeToggle';
import SiteLogo from '@/components/SiteLogo';
import { routing } from '@/i18n/routing';
import { DESKTOP_DOWNLOAD } from '@/lib/download';

function stripLocale(pathname) {
  if (!pathname) return '/';
  const segs = pathname.split('/');
  if (segs[1] && routing.locales.includes(segs[1])) return '/' + segs.slice(2).join('/');
  return pathname;
}

const ACTIVE_SECTION_IDS = ['how-it-works', 'features', 'capabilities', 'pricing'];

function useActiveSection() {
  const [active, setActive] = useState(null);
  useEffect(() => {
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return;
    const elements = ACTIVE_SECTION_IDS.map((id) => document.getElementById(id)).filter(Boolean);
    if (elements.length === 0) return;
    const visible = new Map();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.set(e.target.id, e.intersectionRatio);
          else visible.delete(e.target.id);
        }
        let best = null, bestRatio = 0;
        for (const [id, ratio] of visible) {
          if (ratio > bestRatio) { best = id; bestRatio = ratio; }
        }
        setActive(best);
      },
      { rootMargin: '-30% 0px -50% 0px', threshold: [0, 0.25, 0.5, 0.75, 1] }
    );
    elements.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return active;
}

export default function SiteHeader({ variant = 'auto' }) {
  const t = useTranslations('nav');
  const tLive = useTranslations('livePage');
  const locale = useLocale();
  const pathname = usePathname();
  const path = stripLocale(pathname);
  const isHome = path === '/' || path === '';

  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const active = useActiveSection();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => { setMobileOpen(false); }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen]);

  const solid = variant === 'solid' || scrolled || !isHome || mobileOpen;
  const localized = (p) => `/${locale}${p}`;
  const featuresHref = isHome ? '#features' : localized('/#features');
  const pricingHref = isHome ? '#pricing' : localized('/#pricing');

  const linkClass = (isActive) =>
    'relative text-sm transition-colors ' +
    (isActive ? 'text-gray-900 dark:text-white font-medium' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white');

  const underlineClass = (isActive) =>
    'pointer-events-none absolute left-0 right-0 -bottom-1.5 h-px origin-left transform transition-transform duration-500 bg-gradient-to-r from-violet-500 via-blue-500 to-cyan-400 ' +
    (isActive ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-100');

  const isFeaturesActive = active === 'features';
  const isPricingActive = active === 'pricing';
  const isHowActive = active === 'how-it-works';
  const isDesktopActive = path.startsWith('/desktop');
  const isLiveActive = path.startsWith('/live');

  return (
    <header
      className={
        'fixed top-0 left-0 right-0 z-50 transition-all duration-500 ' +
        (solid
          ? 'bg-white/80 dark:bg-gray-950/80 backdrop-blur-xl border-b border-gray-200/60 dark:border-gray-800/60 shadow-[0_1px_0_rgba(0,0,0,0.04)]'
          : 'bg-transparent border-b border-transparent')
      }
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-3">
          <SiteLogo />

          <nav className="hidden md:flex items-center gap-7">
            <a href={featuresHref} className={'group ' + linkClass(isFeaturesActive)}>
              {t('features')}
              <span className={underlineClass(isFeaturesActive)} />
            </a>

            <Link href={localized('/desktop')} className={'group ' + linkClass(isDesktopActive)} aria-current={isDesktopActive ? 'page' : undefined}>
              {t('desktop')}
              <span className={underlineClass(isDesktopActive)} />
            </Link>

            <Link href={localized('/live')} className={'group inline-flex items-center gap-1.5 ' + linkClass(isLiveActive)} aria-current={isLiveActive ? 'page' : undefined}>
              {t('live')}
              <span className="text-[9px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-900/40 px-1.5 py-0.5 rounded-full">{tLive('comingSoon')}</span>
              <span className={underlineClass(isLiveActive)} />
            </Link>

            <a href={pricingHref} className={'group ' + linkClass(isPricingActive)}>
              {t('pricing')}
              <span className={underlineClass(isPricingActive)} />
            </a>

            {isHome && (
              <a href="#how-it-works" className={'group ' + linkClass(isHowActive)}>
                {t('howItWorks')}
                <span className={underlineClass(isHowActive)} />
              </a>
            )}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <LanguageSwitcher />
            <ThemeToggle />
            <Button variant="brand" className="hidden sm:inline-flex shadow-violet-500/25" asChild>
              <a href={DESKTOP_DOWNLOAD.href} target="_blank" rel="noopener noreferrer">
                <Download className="mr-1.5 h-4 w-4" />
                {t('download')}
              </a>
            </Button>
            <button
              type="button"
              className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              aria-label={mobileOpen ? t('menuClose') : t('menuOpen')}
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((v) => !v)}
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="md:hidden pb-4 border-t border-gray-100 dark:border-gray-800 pt-3 space-y-0.5">
            <a href={featuresHref} onClick={() => setMobileOpen(false)} className="block rounded-lg px-3 py-2.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-900">{t('features')}</a>
            <Link href={localized('/desktop')} onClick={() => setMobileOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-900">💻 {t('desktop')}</Link>
            <Link href={localized('/live')} onClick={() => setMobileOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-900">🔌 {t('live')}</Link>
            <a href={pricingHref} onClick={() => setMobileOpen(false)} className="block rounded-lg px-3 py-2.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-900">{t('pricing')}</a>
            <div className="pt-2 px-1">
              <Button className="w-full bg-gradient-to-r from-violet-600 to-blue-500 hover:from-violet-500 hover:to-blue-400 text-white btn-magnetic" asChild onClick={() => setMobileOpen(false)}>
                <a href={DESKTOP_DOWNLOAD.href} target="_blank" rel="noopener noreferrer">
                  <Download className="mr-1.5 h-4 w-4" />
                  {t('download')}
                </a>
              </Button>
            </div>

            {/* Mobile utility row: language + theme. Without these, mobile users
                had no way to switch language or theme without first going back
                to a desktop view. */}
            <div className="flex items-center justify-between gap-2 pt-3 border-t border-gray-100 dark:border-gray-800 mt-2">
              <div className="flex items-center gap-1">
                <LanguageSwitcher />
                <ThemeToggle />
              </div>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
