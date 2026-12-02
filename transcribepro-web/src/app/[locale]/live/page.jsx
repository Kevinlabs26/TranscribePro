import LivePageClient from './LivePageClient';
import JsonLd from '@/components/JsonLd';
import { buildPageMetadata, websiteLd, breadcrumbLd, faqLd } from '@/lib/seo';

const TITLE = {
  en: 'TranscribePro Live — Bilingual subtitles for any browser tab (coming soon)',
  zh: 'TranscribePro Live — 为任意浏览器标签页添加双语字幕（即将上线）',
  ja: 'TranscribePro Live — 任意のブラウザタブにバイリンガル字幕（近々公開）',
  ko: 'TranscribePro Live — 모든 브라우저 탭에 이중 언어 자막 (출시 예정)',
  fr: 'TranscribePro Live — Sous-titres bilingues pour tout onglet navigateur (bientôt)',
};
const DESC = {
  en: 'Chrome extension that overlays bilingual subtitles on YouTube, Meet, Teams, Zoom Web. Notify me at launch.',
  zh: 'Chrome 扩展，为 YouTube、Meet、Teams、Zoom Web 添加双语字幕。发布时通知您。',
  ja: 'YouTube、Meet、Teams、Zoom Web にバイリンガル字幕を表示する拡張機能。公開時にお知らせします。',
  ko: 'YouTube, Meet, Teams, Zoom Web에 이중 언어 자막을 표시하는 Chrome 확장. 출시 시 알려드립니다.',
  fr: 'Extension Chrome qui superpose des sous-titres bilingues sur YouTube, Meet, Teams, Zoom Web. Prévenez-moi au lancement.',
};

// FAQ schema for the Live page. We model only the browser-compatibility
// question here (the most-searched intent for browser-extension Q&A).
// The desktop-specific operational questions stay on /desktop where the
// users are downloading the app.
const LIVE_FAQ = {
  en: [
    { q: 'Which browsers will TranscribePro Live support?', a: 'Live is a Chrome MV3 extension and works in any Chromium-based browser that supports Manifest V3: Google Chrome 107+, Microsoft Edge 107+, Opera 93+, Brave 1.50+, Arc, Vivaldi. Firefox support depends on the MV3 rollout; Safari is not currently supported.' },
    { q: 'What websites does it work on?', a: 'Any browser tab with video or audio: YouTube, Zoom Web, Google Meet, Microsoft Teams Web, online classes, podcasts, news streams.' },
    { q: 'When will it launch?', a: 'Live is in private beta. Subscribe on the home page to get notified when it ships.' },
  ],
  fr: [
    { q: 'Quels navigateurs seront supportés par TranscribePro Live ?', a: 'Live est une extension Chrome MV3 qui fonctionne dans tout navigateur Chromium supportant Manifest V3 : Chrome 107+, Edge 107+, Opera 93+, Brave 1.50+, Arc, Vivaldi. Firefox dépend du déploiement MV3 ; Safari n\u2019est pas supporté.' },
    { q: 'Sur quels sites fonctionne-t-elle ?', a: 'Tout onglet avec vidéo ou audio : YouTube, Zoom Web, Google Meet, Microsoft Teams Web, cours en ligne, podcasts, streams d\u2019actualités.' },
    { q: 'Quand sera-t-elle disponible ?', a: 'Live est en bêta privée. Abonnez-vous sur la page d\u2019accueil pour être prévenu.' },
  ],
  zh: [
    { q: 'TranscribePro Live 支持哪些浏览器？', a: 'Live 是 Chrome MV3 扩展，可在任何支持 Manifest V3 的 Chromium 内核浏览器中运行：Chrome 107+、Edge 107+、Opera 93+、Brave 1.50+、Arc、Vivaldi。Firefox 支持取决于 MV3 推进；目前不支持 Safari。' },
    { q: '它支持哪些网站？', a: '任何带视频或音频的浏览器标签：YouTube、Zoom Web、Google Meet、Teams Web、网课、播客、新闻直播。' },
    { q: '什么时候发布？', a: 'Live 目前处于私密测试阶段。订阅首页即可在发布时收到通知。' },
  ],
  ja: [
    { q: 'TranscribePro Live はどのブラウザで動作しますか？', a: 'Live は Chrome MV3 拡張で、Manifest V3 をサポートするすべての Chromium 系ブラウザで動作します：Chrome 107+、Edge 107+、Opera 93+、Brave 1.50+、Arc、Vivaldi。Firefox は MV3 の展開に依存し、Safari は現在未サポートです。' },
    { q: 'どのサイトで動作しますか？', a: 'ビデオや音声を含むあらゆるブラウザタブ：YouTube、Zoom Web、Google Meet、Teams Web、オンライン講座、ポッドキャスト、ニュースストリーム。' },
    { q: 'いつ公開されますか？', a: 'Live は現在プライベートベータ中です。ホームページで通知を受け取るよう登録してください。' },
  ],
  ko: [
    { q: 'TranscribePro Live는 어떤 브라우저에서 작동하나요?', a: 'Live는 Chrome MV3 확장이며 Manifest V3를 지원하는 모든 Chromium 기반 브라우저에서 작동합니다: Chrome 107+, Edge 107+, Opera 93+, Brave 1.50+, Arc, Vivaldi. Firefox는 MV3 배포에 따르며 Safari는 현재 지원되지 않습니다.' },
    { q: '어떤 사이트에서 작동하나요?', a: '비디오나 오디오가 있는 모든 브라우저 탭: YouTube, Zoom Web, Google Meet, Teams Web, 온라인 강의, 팟캐스트, 뉴스 스트림.' },
    { q: '언제 출시되나요?', a: 'Live는 현재 비공개 베타 단계입니다. 홈페이지에서 출시 알림을 구독하세요.' },
  ],
};

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildPageMetadata({
    locale,
    path: '/live',
    title: TITLE[locale] || TITLE.en,
    description: DESC[locale] || DESC.en,
    keywords: ['TranscribePro Live', 'Chrome extension', 'live subtitles', 'bilingual', 'YouTube', 'Meet'],
  });
}

export default async function LivePage({ params }) {
  const { locale } = await params;
  const faqItems = (LIVE_FAQ[locale] || LIVE_FAQ.en).map((q) => ({
    question: q.q,
    answer: q.a,
  }));
  return (
    <>
      <JsonLd data={websiteLd({ locale, path: '/live' })} />
      <JsonLd data={breadcrumbLd(locale, [
        { name: 'TranscribePro', path: '' },
        { name: 'Live', path: '/live' },
      ])} />
      <JsonLd data={faqLd(faqItems)} />

      <LivePageClient />
    </>
  );
}
