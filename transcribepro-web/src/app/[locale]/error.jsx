'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Home, RefreshCw, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';

export default function Error({ reset }) {
  const t = useTranslations('error');
  const locale = useLocale();
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    setIsOffline(typeof navigator !== 'undefined' && !navigator.onLine);
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Show a more specific message if the user appears to be offline.
  const icon = isOffline ? WifiOff : AlertTriangle;
  const title = isOffline ? t('offlineTitle') : t('title');
  const desc = isOffline ? t('offlineDesc') : t('desc');

  return (
    <div className="min-h-screen bg-white dark:bg-gray-950 flex flex-col items-center justify-center px-4 py-20">
      <div className="text-center max-w-md">
        <div className="w-14 h-14 rounded-2xl bg-rose-100 dark:bg-rose-900/30 flex items-center justify-center mx-auto mb-4">
          {(() => { const Icon = icon; return <Icon className="h-7 w-7 text-rose-600 dark:text-rose-400" />; })()}
        </div>
        <h1 className="text-2xl font-bold mb-2 text-gray-900 dark:text-white">{title}</h1>
        <p className="text-gray-500 dark:text-gray-400 mb-6">{desc}</p>
        <div className="flex items-center justify-center gap-3 flex-wrap">
          <Button onClick={() => reset()} className="bg-gradient-to-r from-violet-600 to-blue-500 text-white btn-magnetic"><RefreshCw className="mr-1.5 h-4 w-4" />{t('retry')}</Button>
          <Button asChild variant="outline" className="btn-magnetic"><Link href={`/${locale}`}><Home className="mr-1.5 h-4 w-4" />{t('home')}</Link></Button>
        </div>
      </div>
    </div>
  );
}
