import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import { Home, Download, MonitorPlay, Sparkles, ArrowRight, Search } from 'lucide-react';

export async function generateMetadata() {
  return {
    robots: { index: false, follow: true },
  };
}

export default async function NotFound() {
  const t = await getTranslations('notFound');
  const locale = await getLocale();
  return (
    <div className="min-h-screen bg-white dark:bg-gray-950 flex flex-col">
      <SiteHeader variant="solid" />
      <main className="flex-1 relative overflow-hidden">
        {/* Vivid gradient hero background */}
        <div className="absolute inset-0 -z-10" aria-hidden="true">
          <div className="aurora" />
          <div className="absolute inset-0 bg-gradient-to-br from-violet-50/60 via-white/0 to-blue-50/60 dark:from-violet-950/30 dark:via-gray-950/0 dark:to-blue-950/30" />
          <div className="grid-fade absolute inset-0 opacity-40 dark:opacity-30" style={{ backgroundImage: 'radial-gradient(circle, rgba(0,0,0,0.07) 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
        </div>

        <section className="relative max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-28 sm:pt-36 pb-20 text-center">
          {/* Eyebrow badge */}
          <div className="inline-flex items-center gap-1.5 mb-6">
            <Badge variant="outline" className="px-3 py-1 border-violet-200/60 dark:border-violet-800/40 text-violet-700 dark:text-violet-300 bg-violet-50/60 dark:bg-violet-950/40">
              <Sparkles className="h-3 w-3 mr-1" />{t('eyebrow')}
            </Badge>
          </div>

          {/* Big 404 with gradient */}
          <div className="relative inline-block">
            <div className="absolute inset-0 blur-3xl opacity-30 dark:opacity-40" aria-hidden="true">
              <div className="text-[8rem] sm:text-[10rem] font-extrabold tracking-tighter leading-none bg-gradient-to-br from-violet-500 via-blue-500 to-cyan-400 bg-clip-text text-transparent select-none">404</div>
            </div>
            <h1 aria-hidden="true" className="relative text-[8rem] sm:text-[10rem] font-extrabold tracking-tighter leading-none bg-gradient-to-br from-violet-600 via-blue-500 to-cyan-400 bg-clip-text text-transparent">
              404
            </h1>
          </div>

          {/* Headline + description */}
          <h2 className="mt-4 text-2xl sm:text-3xl font-bold tracking-tight text-gray-900 dark:text-white">{t('headline')}</h2>
          <p className="mt-3 text-base sm:text-lg text-gray-600 dark:text-gray-400 max-w-xl mx-auto leading-relaxed">{t('desc')}</p>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-500 max-w-lg mx-auto">{t('tip')}</p>

          {/* CTA row */}
          <div className="mt-8 flex items-center justify-center gap-3 flex-wrap">
            <Button asChild variant="brand" size="lg" className="btn-magnetic">
              <Link href={`/${locale}`}>
                <Home className="mr-1.5 h-4 w-4" />{t('home')}<ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
            <Button asChild variant="brand-blue" size="lg" className="btn-magnetic">
              <Link href={`/${locale}/desktop`}>
                <Download className="mr-1.5 h-4 w-4" />{t('popularDesktop')}
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="btn-magnetic">
              <Link href={`/${locale}/live`}>
                <MonitorPlay className="mr-1.5 h-4 w-4" />{t('popularLive')}
              </Link>
            </Button>
          </div>
        </section>

        {/* Popular pages shortcuts */}
        <section className="relative max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 pb-20">
          <div className="rounded-2xl border border-gray-200/80 dark:border-gray-800/80 bg-white/80 dark:bg-gray-950/60 backdrop-blur-md p-6 shadow-sm">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-4 flex items-center gap-2">
              <Search className="h-3.5 w-3.5" />{t('popularTitle')}
            </h3>
            <ul className="grid sm:grid-cols-2 gap-2">
              <li>
                <Link href={`/${locale}`} className="flex items-center justify-between px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-800 hover:border-violet-300 dark:hover:border-violet-700 hover:bg-violet-50/50 dark:hover:bg-violet-950/30 transition-all group">
                  <span className="text-sm font-medium text-gray-900 dark:text-white">{t('popularHome')}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-gray-400 group-hover:text-violet-600 group-hover:translate-x-0.5 transition-all" />
                </Link>
              </li>
              <li>
                <Link href={`/${locale}/desktop`} className="flex items-center justify-between px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-800 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-blue-50/50 dark:hover:bg-blue-950/30 transition-all group">
                  <span className="text-sm font-medium text-gray-900 dark:text-white">{t('popularDesktop')}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-gray-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all" />
                </Link>
              </li>
              <li>
                <Link href={`/${locale}/live`} className="flex items-center justify-between px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-800 hover:border-emerald-300 dark:hover:border-emerald-700 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/30 transition-all group">
                  <span className="text-sm font-medium text-gray-900 dark:text-white">{t('popularLive')}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-gray-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all" />
                </Link>
              </li>
              <li>
                <Link href={`/${locale}/#pricing`} className="flex items-center justify-between px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-800 hover:border-amber-300 dark:hover:border-amber-700 hover:bg-amber-50/50 dark:hover:bg-amber-950/30 transition-all group">
                  <span className="text-sm font-medium text-gray-900 dark:text-white">{t('popularPricing')}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-gray-400 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all" />
                </Link>
              </li>
            </ul>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
