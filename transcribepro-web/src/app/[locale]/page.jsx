import { getMessages } from 'next-intl/server';
import HomePage from './HomePage';
import JsonLd from '@/components/JsonLd';
import { buildPageMetadata, softwareAppLd, websiteLd, organizationLd, faqLd, breadcrumbLd, productLd } from '@/lib/seo';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  // Per-locale title/description come from the seo.<page>.* namespace in
  // each locale's messages file, but we fall back to English at build time
  // because next-intl messages are not loaded in this static export.
  const titles = {
    en: 'TranscribePro — Real-time speech translation',
    zh: 'TranscribePro — 实时语音翻译',
    ja: 'TranscribePro — リアルタイム音声翻訳',
    ko: 'TranscribePro — 실시간 음성 번역',
    fr: 'TranscribePro — Traduction vocale en temps réel',
  };
  const descs = {
    en: 'Open-source desktop + browser-extension for real-time bilingual subtitles. BYO free, or cloud with included API hours.',
    zh: '桌面 + 浏览器扩展的实时双语字幕。BYO 免费，或订阅云端额度。',
    ja: 'デスクトップ + ブラウザ拡張でリアルタイムバイリンガル字幕。BYO 無料、またはクラウド時間付き。',
    ko: '데스크톱 + 브라우저 확장의 실시간 이중 언어 자막. BYO 무료 또는 클라우드 시간 포함.',
    fr: 'Bureau + extension navigateur pour sous-titres bilingues en temps réel. BYO gratuit ou cloud avec heures incluses.',
  };
  return buildPageMetadata({
    locale,
    path: '',
    title: titles[locale] || titles.en,
    description: descs[locale] || descs.en,
    keywords: ['speech translation', 'real-time', 'desktop', 'bilingual subtitles', 'open source', 'BYO', 'meetings'],
  });
}

export default async function Page({ params }) {
  // Use the real locale so JSON-LD url/description match the page canonical,
  // not /en/. Hardcoding locale: en here would mis-signal search engines
  // about which locale each page targets.
  const { locale } = await params;
  // Pull the FAQ strings at build time so we can emit FAQPage JSON-LD.
  // next-intl server helpers load the right locale's messages.
  const messages = await getMessages({ locale });
  const faq = messages.faq || {};
  const faqItems = [
    { question: faq.q1, answer: faq.a1 },
    { question: faq.q2, answer: faq.a2 },
    { question: faq.q3, answer: faq.a3 },
    { question: faq.q4, answer: faq.a4 },
    { question: faq.q5, answer: faq.a5 },
    { question: faq.q6, answer: faq.a6 },
  ].filter((q) => q.question && q.answer);

  return (
    <>
      <JsonLd data={softwareAppLd({ locale })} />
      <JsonLd data={websiteLd({ locale })} />
      <JsonLd data={organizationLd()} />
      <JsonLd data={faqLd(faqItems)} />
      <JsonLd data={breadcrumbLd(locale, [{ name: 'TranscribePro', path: '' }])} />
      <JsonLd data={productLd({ locale })} />
      <HomePage />
    </>
  );
}
