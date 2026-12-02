import DesktopPageClient from './DesktopPageClient';
import JsonLd from '@/components/JsonLd';
import { buildPageMetadata, softwareAppLd, breadcrumbLd, faqLd } from '@/lib/seo';
import { DESKTOP_DOWNLOAD } from '@/lib/download';

const TITLE = {
  en: 'Download TranscribePro for Windows',
  zh: '下载 TranscribePro（Windows）',
  ja: 'TranscribePro（Windows）をダウンロード',
  ko: 'TranscribePro 다운로드 (Windows)',
  fr: 'Télécharger TranscribePro pour Windows',
};
const DESC = {
  en: 'Real-time meeting translation, floating subtitles, BYO or cloud. v' + DESKTOP_DOWNLOAD.version + ' · ' + DESKTOP_DOWNLOAD.sizeLabel + ' · ' + DESKTOP_DOWNLOAD.platform + '.',
  zh: '实时会议翻译、悬浮字幕、BYO 或云端。v' + DESKTOP_DOWNLOAD.version + ' · ' + DESKTOP_DOWNLOAD.sizeLabel + ' · ' + DESKTOP_DOWNLOAD.platform + '。',
  ja: 'リアルタイム会議翻訳、フローティング字幕、BYO またはクラウド。v' + DESKTOP_DOWNLOAD.version + ' · ' + DESKTOP_DOWNLOAD.sizeLabel + ' · ' + DESKTOP_DOWNLOAD.platform + '。',
  ko: '실시간 회의 번역, 플로팅 자막, BYO 또는 클라우드. v' + DESKTOP_DOWNLOAD.version + ' · ' + DESKTOP_DOWNLOAD.sizeLabel + ' · ' + DESKTOP_DOWNLOAD.platform + '.',
  fr: 'Traduction de réunion en temps réel, sous-titres flottants, BYO ou cloud. v' + DESKTOP_DOWNLOAD.version + ' · ' + DESKTOP_DOWNLOAD.sizeLabel + ' · ' + DESKTOP_DOWNLOAD.platform + '.',
};

// FAQ data must live here (server component) so it can be embedded as JSON-LD.
// Keep wording stable: this string is what Google indexes for rich snippets,
// and changing it later can drop your existing rich-result eligibility.
const DESKTOP_FAQ = {
  en: [
    { q: 'Why does Windows SmartScreen flag the installer?', a: 'TranscribePro is not yet code-signed with an EV certificate, so SmartScreen shows an unknown-publisher warning. Click More info → Run anyway.' },
    { q: 'Will my antivirus delete the .exe?', a: 'Some antivirus engines flag unsigned executables that capture audio. The build is clean; add an exception for the install folder if your AV quarantines it.' },
    { q: 'Can I run it without internet?', a: 'Yes. Switch the ASR provider to faster-whisper (local) and the translation provider to Ollama in Settings → Providers.' },
    { q: 'What audio sources are supported?', a: 'System audio (WASAPI loopback), microphone, and any audio file. You can run two streams at once for bidirectional translation.' },
    { q: 'Does it work on macOS or Linux?', a: 'Windows is the primary target. A community-built macOS port is on the roadmap; Linux is lower priority.' },
  ],
  fr: [
    { q: 'Pourquoi Windows SmartScreen signale-t-il l\u2019installeur ?', a: 'TranscribePro n\u2019est pas encore sign\u00e9 avec un certificat EV, donc SmartScreen affiche un avertissement d\u2019\u00e9diteur inconnu.' },
    { q: 'Mon antivirus va-t-il supprimer le .exe ?', a: 'Certains antivirus signalent les ex\u00e9cutables non sign\u00e9s qui capturent l\u2019audio. Le build est propre.' },
    { q: 'Puis-je l\u2019utiliser sans internet ?', a: 'Oui. Basculez l\u2019ASR sur faster-whisper (local) et la traduction sur Ollama dans Param\u00e8tres → Fournisseurs.' },
    { q: 'Quelles sources audio sont prises en charge ?', a: 'Audio syst\u00e8me (bouclage WASAPI), microphone et fichiers audio. Deux flux simultan\u00e9s pour la traduction bidirectionnelle.' },
    { q: 'Fonctionne sur macOS ou Linux ?', a: 'Windows est la cible principale. macOS communautaire est sur la feuille de route.' },
  ],
  zh: [
    { q: '为什么 Windows SmartScreen 会标记安装包？', a: 'TranscribePro 尚未使用 EV 证书签名，SmartScreen 会提示未知发行者。点击「更多信息」→ 仍然运行 即可。' },
    { q: '杀毒软件会删除 .exe 吗？', a: '部分杀毒会标记未签名的采音程序。构建本身干净，请在 VirusTotal 上验证。' },
    { q: '能脱机运行吗？', a: '可以。在设置 → 服务提供商中将 ASR 切到 faster-whisper（本地），翻译切到 Ollama 或本地 LLM。' },
    { q: '支持哪些音频源？', a: '系统音频（WASAPI 环回）、麦克风、任意加载的音频文件。可同时跑两路流以实现双向翻译。' },
    { q: '能在 macOS 或 Linux 上运行吗？', a: '主要面向 Windows。macOS 社区版本在路线图上。' },
  ],
  ja: [
    { q: 'なぜ Windows SmartScreen がインストーラーを表示するのですか？', a: 'TranscribePro はまだ EV 証明書で署名されていないため、SmartScreen は不明発行者の警告を表示します。' },
    { q: 'アンチウイルスが .exe を削除しますか？', a: '一部のアンチウイルスは、音声を収集する未署名実行ファイルを検出します。ビルド本体はクリーンです。' },
    { q: 'オフラインで動作しますか？', a: 'はい。設定 → プロバイダーで ASR を faster-whisper、ローカル LLM に切り替えてください。' },
    { q: 'どんなオーディオソースがサポートされますか？', a: 'システムオーディオ (WASAPI ループバック)、マイク、任意のオーディオファイル。双方向翻訳のために 2 つのストリームを同時に実行できます。' },
    { q: 'macOS や Linux でも動作しますか？', a: '主な対象は Windows です。macOS コミュニティ移植はロードマップにあります。' },
  ],
  ko: [
    { q: '왜 Windows SmartScreen이 설치 파일을 표시하나요?', a: 'TranscribePro는 아직 EV 인증서로 서명되지 않았으므로 SmartScreen이 알 수 없는 배포자 경고를 표시합니다.' },
    { q: '안티바이러스가 .exe를 삭제하나요?', a: '일부 안티바이러스는 오디오를 수집하는 무서명 실행 파일을 표시합니다. 빌드 자체는 깨끗합니다.' },
    { q: '인터넷 없이도 실행할 수 있나요?', a: '네. 설정 → 프로바이더에서 ASR을 faster-whisper(로컬)로, 번역은 Ollama 또는 로컬 LLM으로 변경하세요.' },
    { q: '어떤 오디오 소스를 지원하나요?', a: '시스템 오디오 (WASAPI 루프백), 마이크, 다운로드한 오디오 파일. 양방향 번역을 위해 두 개의 스트림을 동시에 실행할 수 있습니다.' },
    { q: 'macOS 또는 Linux에서도 실행되나요?', a: '주 대상은 Windows입니다. macOS 커뮤니티 포팅은 로드맵에 있습니다.' },
  ],
};

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildPageMetadata({
    locale,
    path: '/desktop',
    title: TITLE[locale] || TITLE.en,
    description: DESC[locale] || DESC.en,
    keywords: ['TranscribePro', 'download', 'Windows', 'real-time translation', 'meetings', 'floating subtitles'],
  });
}

export default async function DesktopPage({ params }) {
  const { locale } = await params;
  const faqItems = (DESKTOP_FAQ[locale] || DESKTOP_FAQ.en).map((q) => ({
    question: q.q,
    answer: q.a,
  }));
  return (
    <>
      <JsonLd data={softwareAppLd({ locale, path: '/desktop' })} />
      <JsonLd data={breadcrumbLd(locale, [
        { name: 'TranscribePro', path: '' },
        { name: 'Desktop', path: '/desktop' },
      ])} />
      <JsonLd data={faqLd(faqItems)} />

      <DesktopPageClient />
    </>
  );
}
