import { NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import LangSetter from '@/components/LangSetter';
import RevealBoot from '@/components/RevealBoot';
import ThemeScript from '@/components/ThemeScript';
import { SITE_URL, SITE_NAME, SITE_TAGLINE } from '@/lib/site';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} — Real-time speech translation`,
  },
  description: SITE_TAGLINE,
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  generator: 'Next.js',
  keywords: ['speech translation', 'real-time', 'desktop', 'bilingual subtitles', 'open source', 'BYO', 'meetings', 'TranscribePro'],
  referrer: 'origin-when-cross-origin',
  // Encourage rich previews + full image search previews. We also emit
  // page-specific openGraph in buildPageMetadata, which Next.js will merge
  // with these layout defaults.
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 } },
  icons: {
    // SVG is the master icon — modern browsers render it. We also ship
    // classic PNG sizes (16, 32, 180, 192, 512) so the page still gets
    // a tab-icon on legacy clients and a proper PWA install icon.
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
    ],
    shortcut: '/favicon.svg',
    apple: '/apple-touch-icon.png',
  },
  manifest: '/site.webmanifest',
};

export const viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0a0a' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  colorScheme: 'light dark',
};

function SiteHeadTags() {
  return (
    <>
      <meta property="og:site_name" content={SITE_NAME} />
      <meta name="format-detection" content="telephone=no" />
      <meta name="color-scheme" content="light dark" />
    </>
  );
}


export default async function LocaleLayout({ children, params }) {
  const { locale } = await params;
  if (!routing.locales.includes(locale)) notFound();
  setRequestLocale(locale);
  const messages = await getMessages();
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        {/* Self-preconnect so the browser can warm the connection to our
            OG image host ahead of social cards / link previews. */}
        <link rel="preconnect" href={SITE_URL} crossOrigin="" />
        <SiteHeadTags />
        <ThemeScript />
      </head>
      <body className="font-sans">
        <NextIntlClientProvider messages={messages} locale={locale}>
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-lg focus:bg-violet-600 focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-white focus:shadow-lg"
          >
            Skip to main content
          </a>
          <LangSetter locale={locale} />
          <RevealBoot />
          <main id="main">{children}</main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
