// scripts/render-og.mjs
//
// Generates locale-specific OG images (1200x630 PNG) from the copy table
// below. Writes them to public/<locale>/og/<page>.png so the static
// export can serve them at /<locale>/og/<page>.png.
//
// Why a script instead of static SVGs in /public/og/?
//   • Social platforms (X, WeChat, Discord) render PNGs reliably; SVGs
//     often fall back to blank or get stripped.
//   • We want 5 locales × 5 pages = 25 distinct preview cards, not
//     one shared image, so the same URL shared in different locales
//     previews in the user's own language.
//
// Run with:  node scripts/render-og.mjs

import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUB  = path.resolve(HERE, '..', 'public');

// ---------------------------------------------------------------------------
// Copy table. The page slug is the same as the URL path: home, desktop,
// live, privacy, terms. Each entry has: a single-line title, a subtitle
// (one or two short clauses), and 2 short badges that render as pill chips.
// ---------------------------------------------------------------------------
const OG = {
  en: {
    home:    { title: 'Real-time speech',         subtitle: 'translation for Desktop and browser',         badges: ['Open source', 'Apache-2.0'] },
    desktop: { title: 'Real-time translation',    subtitle: 'for Windows · v1.0.0 · ~258 MB', badges: ['Windows x64', 'BYO free'] },
    live:    { title: 'Bilingual subtitles',      subtitle: 'for any browser tab · Chrome MV3',     badges: ['Coming soon', 'Open source'] },
    privacy: { title: 'Privacy Policy',           subtitle: 'Local-first · No training · BYO',  badges: ['Your data', 'Your device'] },
    terms:   { title: 'Terms of Service',         subtitle: 'Desktop, Live, BYO, and cloud plans',         badges: ['Apache-2.0', 'Fair use'] },
  },
  zh: {
    home:    { title: '实时语音',                 subtitle: '翻译 · 桌面与浏览器',         badges: ['开源', 'Apache-2.0'] },
    desktop: { title: '实时翻译',                 subtitle: 'Windows 版 · v1.0.0 · 约 258 MB',                badges: ['Windows x64', 'BYO 免费'] },
    live:    { title: '双语字幕',                 subtitle: '任意浏览器标签 · Chrome MV3', badges: ['即将上线', '开源'] },
    privacy: { title: '隐私政策',                 subtitle: '本地优先 · 不训练 · BYO',     badges: ['你的数据', '你的设备'] },
    terms:   { title: '服务条款',                 subtitle: '桌面、Live、BYO、云计划',            badges: ['Apache-2.0', '公平使用'] },
  },
  ja: {
    home:    { title: 'リアルタイム',     subtitle: 'デスクトップとブラウザで音声翻訳', badges: ['オープンソース', 'Apache-2.0'] },
    desktop: { title: 'リアルタイム翻訳', subtitle: 'Windows 版 · v1.0.0 · 約 258 MB',                badges: ['Windows x64', 'BYO 無料'] },
    live:    { title: 'バイリンガル字幕', subtitle: '任意のブラウザタブ · Chrome MV3', badges: ['公開予定', 'オープンソース'] },
    privacy: { title: 'プライバシー政策', subtitle: 'ローカル優先 · 訓練不要 · BYO', badges: ['ユーザーのデータ', 'ユーザーの設備'] },
    terms:   { title: '利用規約',                 subtitle: 'Desktop、Live、BYO、クラウドプラン', badges: ['Apache-2.0', '公正な利用'] },
  },
  ko: {
    home:    { title: '실시간 음성',          subtitle: '번역 · 데스크톱과 브라우저',         badges: ['오픈소스', 'Apache-2.0'] },
    desktop: { title: '실시간 번역',          subtitle: 'Windows 버전 · v1.0.0 · 약 258 MB',                badges: ['Windows x64', 'BYO 무료'] },
    live:    { title: '이중 언어 자막',          subtitle: '모든 브라우저 탭 · Chrome MV3',                 badges: ['출시 예정', '오픈소스'] },
    privacy: { title: '개인정보 보호정책',      subtitle: '로컬 우선 · 학습 없음 · BYO',         badges: ['사용자 데이터', '사용자 기기'] },
    terms:   { title: '이용 약관',                 subtitle: 'Desktop, Live, BYO, 클라우드 플랜',                    badges: ['Apache-2.0', '공정한 사용'] },
  },
  fr: {
    home:    { title: 'Traduction vocale',                        subtitle: 'en temps réel · Bureau et navigateur',                          badges: ['Open source', 'Apache-2.0'] },
    desktop: { title: 'Traduction en temps réel',           subtitle: 'pour Windows · v1.0.0 · ~258 MB',                                badges: ['Windows x64', 'BYO gratuit'] },
    live:    { title: 'Sous-titres bilingues',                    subtitle: 'toute page web · Chrome MV3',                                          badges: ['Bientôt', 'Open source'] },
    privacy: { title: 'Politique de confidentialité',       subtitle: 'Local d’abord · Pas d’entraînement · BYO',     badges: ['Vos données', 'Votre appareil'] },
    terms:   { title: 'Conditions d’utilisation',            subtitle: 'Bureau, Live, BYO et offres cloud',                                        badges: ['Apache-2.0', 'Usage équitable'] },
  },
};

const PAGES = ['home', 'desktop', 'live', 'privacy', 'terms'];
const LOCALES = ['en', 'zh', 'ja', 'ko', 'fr'];

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function renderSvg({ title, subtitle, badges }) {
  title = escapeXml(title);
  subtitle = escapeXml(subtitle);
  badges = badges.map(escapeXml);
  // Pill widths scale with the text. We add 40px padding so the text
  // doesn't touch the edge of the pill.
  const widths = badges.map((b) => Math.max(180, b.length * 22 + 40));
  let xOffset = 80;
  const badgeSvg = badges.map((b, i) => {
    const w = widths[i];
    const g = `<g transform="translate(${xOffset}, 510)"><rect x="0" y="0" width="${w}" height="48" rx="24" fill="white" fill-opacity="0.18"/><text x="${w / 2}" y="32" font-family="system-ui, sans-serif" font-size="20" font-weight="600" fill="white" text-anchor="middle">${b}</text></g>`;
    xOffset += w + 20;
    return g;
  }).join('\n  ');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#7c3aed"/>
      <stop offset="50%" stop-color="#3b82f6"/>
      <stop offset="100%" stop-color="#06b6d4"/>
    </linearGradient>
    <filter id="blur" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="40"/>
    </filter>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <circle cx="200" cy="120" r="180" fill="#a78bfa" opacity="0.4" filter="url(#blur)"/>
  <circle cx="1050" cy="540" r="220" fill="#22d3ee" opacity="0.4" filter="url(#blur)"/>
  <g transform="translate(80, 80)">
    <rect x="0" y="0" width="80" height="80" rx="20" fill="white" fill-opacity="0.95"/>
    <g transform="translate(40, 40)" stroke="#7c3aed" stroke-width="4" stroke-linecap="round" fill="none">
      <line x1="0" y1="-18" x2="0" y2="-8"/>
      <line x1="0" y1="18" x2="0" y2="8"/>
      <rect x="-9" y="-18" width="18" height="26" rx="9" fill="#7c3aed" stroke="none"/>
      <path d="M -22 -4 a 22 22 0 0 0 44 0"/>
    </g>
  </g>
  <text x="180" y="135" font-family="system-ui, -apple-system, sans-serif" font-size="36" font-weight="700" fill="white" letter-spacing="-0.5">TranscribePro</text>
  <text x="80" y="320" font-family="system-ui, -apple-system, sans-serif" font-size="76" font-weight="800" fill="white" letter-spacing="-1.5">${title}</text>
  <text x="80" y="470" font-family="system-ui, -apple-system, sans-serif" font-size="28" font-weight="400" fill="white" fill-opacity="0.9">${subtitle}</text>
  ${badgeSvg}
  <text x="80" y="585" font-family="system-ui, sans-serif" font-size="20" font-weight="500" fill="white" fill-opacity="0.7">transcribepro.com</text>
</svg>`;
}

async function main() {
  let totalBytes = 0;
  for (const loc of LOCALES) {
    for (const page of PAGES) {
      const data = OG[loc][page];
      if (!data) {
        console.warn(`  skip ${loc}/${page}: no copy`);
        continue;
      }
      const svg = renderSvg(data);
      const dir = path.join(PUB, loc, 'og');
      fs.mkdirSync(dir, { recursive: true });
      const out = path.join(dir, `${page}.png`);
      await sharp(Buffer.from(svg)).png({ compressionLevel: 9, quality: 100 }).toFile(out);
      const size = fs.statSync(out).size;
      totalBytes += size;
      console.log(`  ${loc}/${page}.png  ${(size / 1024).toFixed(1)} KB`);
    }
  }
  console.log(`\n[render-og] generated ${PAGES.length * LOCALES.length} images, ${(totalBytes / 1024 / 1024).toFixed(2)} MB total`);
}

main().catch((e) => { console.error(e); process.exit(1); });
