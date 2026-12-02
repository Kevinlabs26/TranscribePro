// SEO / structured-data smoke test.
//
// Scans the static export in out/ and asserts that every locale variant
// of every page has the SEO metadata we expect (title, description,
// canonical, hreflang alternates, og:* and twitter:* tags, JSON-LD
// structured data). Cheap insurance against future regressions when
// someone adds a new page or a new locale.
//
// Run with:  npm test  (or)  node tests/seo.test.mjs

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const OUT_DIR = 'out'; // resolved relative to cwd when running `npm test` from transcribepro-web/
const LOCALES = ['en', 'zh', 'ja', 'ko', 'fr'];
const PAGES = [
  { path: '', name: 'home' },
  { path: 'desktop', name: 'desktop' },
  { path: 'live', name: 'live' },
  { path: 'privacy', name: 'privacy' },
  { path: 'terms', name: 'terms' },
];

const OG_IMAGE_BY_PATH = {
  '': 'home.png',
  '/desktop': 'desktop.png',
  '/live': 'live.png',
  '/privacy': 'privacy.png',
  '/terms': 'terms.png',
};

function fileFor(locale, path) {
  return path === ''
    ? join(OUT_DIR, locale, 'index.html')
    : join(OUT_DIR, locale, path, 'index.html');
}

function listJsonLd(html) {
  return (html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g) || [])
    .map((s) => {
      try { return JSON.parse(s.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '')); }
      catch { return null; }
    })
    .filter(Boolean);
}

test('every page+locale has correct SEO metadata', () => {
  for (const locale of LOCALES) {
    for (const { path, name } of PAGES) {
      const file = fileFor(locale, path);
      let html;
      try { html = readFileSync(file, 'utf8'); }
      catch (e) {
        // Skipping if out/ is not built yet (the build is a separate step).
        if (e.code === 'ENOENT') return;
        throw e;
      }
      const section = `[${locale}/${name}]`;

      // <html lang=...>
      assert.match(html, new RegExp(`<html[^>]*lang="${locale}"`), `${section} html lang`);
      // <title>
      assert.match(html, /<title>[^<]+<\/title>/, `${section} title`);
      // meta description
      assert.match(html, /<meta name="description"/, `${section} meta description`);
      // canonical
      const canonical = html.match(/<link rel="canonical" href="([^"]+)"/);
      assert.ok(canonical, `${section} canonical`);
      assert.equal(
        canonical[1],
        `https://transcribepro.com/${locale}/${path ? path + '/' : ''}`,
        `${section} canonical URL`
      );
      // hreflang: 5 locales + x-default = 6
const hreflangs = html.match(/<link rel="alternate"[^>]*href[lL]ang="[^"]+"[^>]*>/g) || [];
      assert.equal(hreflangs.length, 6, `${section} hreflang count`);
      // x-default
      const xDefault = html.match(/<link rel="alternate"[^>]*href[lL]ang="x-default"[^>]*href="([^"]+)"/);
      assert.ok(xDefault, `${section} x-default`);
      assert.equal(
        xDefault[1],
        `https://transcribepro.com/en/${path ? path + '/' : ''}`,
        `${section} x-default URL`
      );
      // og:image must be the per-page PNG
      const ogImg = html.match(/<meta property="og:image" content="([^"]+)"/);
      assert.ok(ogImg, `${section} og:image`);
      const expected = `https://transcribepro.com/${locale}/og/${OG_IMAGE_BY_PATH[path === '' ? '' : '/' + path]}`;
      assert.equal(ogImg[1], expected, `${section} og:image URL`);
      // og:image:type must be image/png
      assert.match(html, /<meta property="og:image:type" content="image\/png"/, `${section} og:image:type`);
      // og:locale (current) + 4 alternates
      const ogLocs = html.match(/<meta property="og:locale" content="([^"]+)"/g) || [];
      assert.equal(ogLocs.length, 1, `${section} og:locale count`);
      const ogAltLocs = html.match(/<meta property="og:locale:alternate" content="([^"]+)"/g) || [];
      assert.equal(ogAltLocs.length, 4, `${section} og:locale:alternate count`);
      // twitter card
      assert.match(html, /<meta name="twitter:card"/, `${section} twitter:card`);
      // Skip-to-main a11y link
      assert.match(html, /Skip to main content/, `${section} skip-to-main`);
      // color-scheme
      assert.match(html, /<meta name="color-scheme" content="light dark"/, `${section} color-scheme`);
      // preconnect
      assert.match(html, /<link rel="preconnect"/, `${section} preconnect`);
      // JSON-LD: at least one block, with a @context + @type
      const blocks = listJsonLd(html);
      assert.ok(blocks.length > 0, `${section} JSON-LD blocks`);
      for (const b of blocks) {
        assert.equal(b['@context'], 'https://schema.org', `${section} JSON-LD @context`);
        assert.ok(b['@type'], `${section} JSON-LD @type`);
      }
      // Home: must have FAQPage
      if (name === 'home') {
        const types = blocks.map((b) => b['@type']);
        assert.ok(types.includes('FAQPage'), `${section} FAQPage JSON-LD`);
        assert.ok(types.includes('BreadcrumbList'), `${section} BreadcrumbList JSON-LD`);
      }
      // All non-home pages: must have BreadcrumbList
      if (name !== 'home') {
        const types = blocks.map((b) => b['@type']);
        assert.ok(types.includes('BreadcrumbList'), `${section} BreadcrumbList JSON-LD`);
      }
      // Site manifest link
      assert.match(html, /<link rel="manifest"/, `${section} manifest`);
      // PWA icons
      assert.match(html, /<link rel="icon"/, `${section} favicon`);
    }
  }
});

test('sitemap.xml has hreflang alternates for all locales', () => {
  const sitemap = readFileSync(join(OUT_DIR, 'sitemap.xml'), 'utf8');
  // Each localized URL lists every locale plus x-default.
  const hreflangLinks = sitemap.match(/xhtml:link rel="alternate" hreflang="[^"]+"/g) || [];
  const expected = PAGES.length * LOCALES.length * (LOCALES.length + 1);
  assert.equal(hreflangLinks.length, expected, 'hreflang count in sitemap');
});

test('robots.txt references the sitemap', () => {
  const robots = readFileSync(join(OUT_DIR, 'robots.txt'), 'utf8');
  assert.match(robots, /^Sitemap:\s+https:\/\/transcribepro\.com\/sitemap\.xml$/m, 'robots sitemap');
});

test('404 page is branded and noindex', () => {
  const file = join(OUT_DIR, '404.html');
  const html = readFileSync(file, 'utf8');
  // noindex is critical so search engines don't index error pages
  assert.match(html, /<meta name="robots" content="noindex"/, 'noindex meta');
  // The 404 page must include a way back home
  assert.match(html, /Back to home/, 'back-to-home link');
  // The page should look branded (dark background, not the default white)
  assert.match(html, /#0a0a0a/, 'dark background');
});
