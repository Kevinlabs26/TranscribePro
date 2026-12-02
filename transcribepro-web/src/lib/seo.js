import { SITE_URL, SITE_NAME, REPOSITORY_URL } from './site';
import { locales } from '@/i18n/routing';

// Map our locale codes to BCP-47 tags next/OG recognizes.
const LOCALE_BCP47 = {
  en: 'en_US',
  zh: 'zh_CN',
  ja: 'ja_JP',
  ko: 'ko_KR',
  fr: 'fr_FR',
};

function ogLocale(locale) {
  return LOCALE_BCP47[locale] || locale;
}

/**
 * Map a site path to its dedicated OG image. Pages without a dedicated
 * image falls back to the locale-specific PNG generated at build time.
 */
// Per-locale, per-page OG image. We render 25 distinct PNGs at build
// time (scripts/render-og.mjs) so a Chinese user sharing /zh/ sees a
// Chinese preview card on X / WeChat / Discord — not the English one.
//
// Format: PNG (1200x630) for the broadest social-platform compatibility.
// SVGs render in some platforms but are stripped by Twitter / Slack.
function pickOgImage(locale, path) {
  const slug = (path === '' ? 'home' : path.replace(/^\//, ''));
  // Locale-scoped OG image so X / WeChat / Discord preview cards in the
  // user's own language. Path: /<locale>/og/<page>.png.
  return `/${locale}/og/${slug}.png`;
}

/**
 * Build a canonical absolute URL for a given locale + path.
 */
export function absoluteUrl(locale, path = '') {
  const cleanPath = path.startsWith('/') ? path : '/' + path;
  return `${SITE_URL}/${locale}${cleanPath}`;
}

/**
 * Page-level metadata factory. Returns ONLY the fields that should vary per
 * page (title, description, keywords, page-scoped canonical). Layout-level
 * openGraph / twitter / hreflang defaults are inherited from
 * app/[locale]/layout.jsx, which keeps social cards consistent across the
 * site while letting each page customize its preview text.
 *
 * Pass `image` to override the auto-selected per-page OG image.
 */
export function buildPageMetadata({
  locale,
  path = '',
  title,
  description,
  keywords,
  image,
  type = 'website',
  publishedTime,
  noindex = false,
}) {
  const cleanPath = path.startsWith('/') ? path : '/' + path;
  // For the home page, path is '' — we want '/en/' not '/en//'.
  const suffix = cleanPath && cleanPath !== '/' ? cleanPath + '/' : '/';
  const meta = {
    title,
    description,
    keywords: Array.isArray(keywords) ? keywords.join(', ') : keywords,
    alternates: {
      canonical: absoluteUrl(locale, path),
      // Per-locale hreflang alternates. Next.js will render these as
      // <link rel="alternate" hreflang="l" href="..."> tags in <head>.
      languages: Object.fromEntries(
        [
          ...locales.map((l) => [l, `${SITE_URL}/${l}${suffix}`]),
          ['x-default', `${SITE_URL}/en${suffix}`],
        ]
      ),
    },
  };

  // Page-level openGraph so each page has its own locale-specific PNG card.
  const pageUrl = absoluteUrl(locale, path);
  const ogImage = image || pickOgImage(locale, path);
  const ogImageUrl = ogImage.startsWith('http') ? ogImage : `${SITE_URL}${ogImage}`;
  meta.openGraph = {
    type,
    url: pageUrl,
    title,
    description,
    locale: ogLocale(locale),
    // og:locale:alternate — every OTHER locale this site supports, so
    // social platforms can pick the best variant for the viewer. We
    // exclude the current page's own locale to avoid a redundant tag.
    alternateLocale: locales.filter((l) => l !== locale).map((l) => ogLocale(l)),
    images: [
      {
        url: ogImageUrl,
        secureUrl: ogImageUrl, // some crawlers want both http & https, even on https
        type: 'image/png',
        width: 1200,
        height: 630,
        alt: title,
      },
    ],
  };
  if (publishedTime) meta.openGraph.publishedTime = publishedTime;
  meta.twitter = {
    card: 'summary_large_image',
    title,
    description,
    images: [ogImageUrl],
  };

  if (noindex) meta.robots = { index: false, follow: false };

  return meta;
}

/**
 * JSON-LD builders — return objects you can hand to <JsonLd data={...} />.
 */
export function softwareAppLd({ locale, path = '' }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE_NAME,
    applicationCategory: 'MultimediaApplication',
    applicationSubCategory: 'SpeechTranslation',
    operatingSystem: 'Windows 10, Windows 11',
    description: 'Real-time speech translation for Desktop and browser',
    url: absoluteUrl(locale, path),
    inLanguage: Object.keys(LOCALE_BCP47),
    offers: [
      { '@type': 'Offer', name: 'BYO (open-source)', price: '0', priceCurrency: 'USD' },
    ],
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: SITE_URL,
    },
  };
}

export function organizationLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: SITE_URL,
    logo: `${SITE_URL}/favicon.svg`,
    sameAs: [REPOSITORY_URL],
  };
}

export function websiteLd({ locale, path = '' }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: absoluteUrl(locale, path),
    inLanguage: Object.keys(LOCALE_BCP47),
    publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
  };
}

/**
 * FAQPage JSON-LD. Pass an array of { question, answer } objects.
 * Google will pick this up and may render as a rich-result FAQ
 * accordion under the page in search.
 */
export function faqLd(questions) {
  if (!questions || questions.length === 0) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: questions.map((q) => ({
      '@type': 'Question',
      name: q.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: q.answer,
      },
    })),
  };
}

/**
 * BreadcrumbList JSON-LD. Helps Google display breadcrumbs in search.
 * Pass an ordered array of { name, path } entries (path is locale-less,
 * e.g. '/desktop' — locale prefix is added automatically).
 */
export function breadcrumbLd(locale, items) {
  if (!items || items.length === 0) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      // Trailing slash is canonical for this site (Next.js export
      // configures trailingSlash: true). Google treats /privacy and
      // /privacy/ as different URLs so always include the slash.
      item: absoluteUrl(locale, item.path || '') + (item.path ? '/' : ''),
    })),
  };
}
/**
 * Product schema with Offer list. Use this on the home page so Google can
 * surface the price ladder (Free / Cloud hours) in rich results. Includes
 * AggregateRating only if you actually have ratings; we omit it to avoid
 * a manual action for misleading structured data.
 */
export function productLd({ locale }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: SITE_NAME + ' — Desktop',
    description: 'Real-time speech translation for Windows. Apache-2.0 BYO edition is free; cloud hours available by request.',
    brand: { '@type': 'Brand', name: SITE_NAME },
    url: absoluteUrl(locale, '/desktop'),
    offers: [
      {
        '@type': 'Offer',
        name: 'BYO (open-source)',
        price: '0',
        priceCurrency: 'USD',
        availability: 'https://schema.org/InStock',
        url: absoluteUrl(locale, '/desktop'),
      },
      {
        '@type': 'Offer',
        name: 'Cloud hours',
        price: '9',
        priceCurrency: 'USD',
        priceSpecification: {
          '@type': 'UnitPriceSpecification',
          price: '9',
          priceCurrency: 'USD',
          referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitText: 'MONTH' },
        },
        availability: 'https://schema.org/PreOrder',
        url: absoluteUrl(locale, '/#pricing'),
      },
    ],
  };
}