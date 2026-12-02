import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------
// 1) Generate robots.txt + sitemap.xml + sitemap index into out/.
// ---------------------------------------------------------------------------
const locales = ['en', 'zh', 'ja', 'ko', 'fr'];
const paths = ['', '/desktop', '/live', '/privacy', '/terms'];
// Per-locale link alternates so Google can serve the right translation.
// Format: { '/desktop': { en: 'https://transcribepro.com/en/desktop/', ... }, ... }
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://transcribepro.com';
const outDir = path.resolve('out');

if (!fs.existsSync(outDir)) {
  console.log('[postbuild] out/ missing — skipping');
  process.exit(0);
}

const robots = `User-agent: *
Allow: /
Disallow: /404

Sitemap: ${SITE_URL}/sitemap.xml
`;
fs.writeFileSync(path.join(outDir, 'robots.txt'), robots, 'utf8');

const today = new Date().toISOString().slice(0, 10);

const urlEntries = paths.flatMap((p) => {
  const alternates = locales
    .map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${SITE_URL}/${l}${p}/" />`)
    .join('\n');
  const xDefault = `    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE_URL}/en${p}/" />`;
  // Homepage and product pages are more volatile; legal pages change rarely.
  const lastmod = (p === '/privacy' || p === '/terms') ? '2026-07-15' : today;
  const priority = p === '' ? '1.0' : p === '/desktop' ? '0.9' : '0.7';
  return locales.map((locale) => `  <url>
    <loc>${SITE_URL}/${locale}${p}/</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${p === '/privacy' || p === '/terms' ? 'yearly' : 'weekly'}</changefreq>
    <priority>${priority}</priority>
${alternates}
${xDefault}
  </url>`);
}).flat().join('\n');

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urlEntries}
</urlset>
`;
fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemap, 'utf8');

// ---------------------------------------------------------------------------
// 2) Rewrite leading-slash URLs in the static export to RELATIVE paths so the
//    site works both when double-clicked from disk (file://) AND when deployed
//    under a real HTTP root.
// ---------------------------------------------------------------------------
const TRAILING_SLASH_FILES = new Set(['.html', '.htm', '.json', '.xml', '.txt', '.js', '.mjs', '.css']);

let touched = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (!TRAILING_SLASH_FILES.has(path.extname(entry.name).toLowerCase())) continue;

    const txt = fs.readFileSync(full, 'utf8');
    const rel = path.relative(outDir, path.dirname(full)).split(path.sep).filter(Boolean);
    const depth = rel.length;
    const toRoot = depth === 0 ? './' : '../'.repeat(depth);

    const attrRe = /(\b(?:href|src|action|formaction|content|poster|ping|manifest)\s*=\s*)"(\/(?!\/)[^"]*)"/gi;
    const jsonRe = /("(?:href|src|action|formaction|content|poster|ping|manifest)"\s*:\s*)"(\/(?!\/)[^"]*)"/g;

    let rewritten = txt
      .replace(attrRe, (m, prefix, p) => prefix + '"' + toRoot + p.slice(1) + '"')
      .replace(jsonRe, (m, prefix, p) => prefix + '"' + toRoot + p.slice(1) + '"');

    if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
      const jsStrRe = /"(\/[a-zA-Z#][^"\\\n]{0,80})"/g;
      rewritten = rewritten.replace(jsStrRe, (m, inner) => {
        if (inner === '/') return m;
        if (/^\/(?:[a-z]{2}(?:\/|$)|_|en|zh|ja|ko|fr|#|desktop|live|privacy|terms|404|_not-found)/.test(inner)) {
          return '"' + toRoot + inner.slice(1) + '"';
        }
        return m;
      });
    }

    if (rewritten !== txt) {
      fs.writeFileSync(full, rewritten, 'utf8');
      touched++;
    }
  }
}

walk(outDir);

// ---------------------------------------------------------------------------
// 3) Clean up Next.js 16 static-export debug artifacts.
// ---------------------------------------------------------------------------
const debugFileRe = /^(?:__next\.[A-Za-z_$.-]+|__PAGE__)\.txt$|^index\.txt$/;
const debugDirRe = /^__next\.\$d\$.+$/;
let removedFiles = 0;
let removedDirs = 0;

function cleanJunk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (debugDirRe.test(entry.name)) {
        fs.rmSync(full, { recursive: true, force: true });
        removedDirs++;
        continue;
      }
      cleanJunk(full);
      continue;
    }
    if (debugFileRe.test(entry.name)) {
      fs.rmSync(full, { force: true });
      removedFiles++;
    }
  }
}

cleanJunk(outDir);

// ---------------------------------------------------------------------------
// 4) Provide a real top-level entry instead of exposing a directory listing
//    when a static host serves / directly. Locale-prefixed routes remain the
//    canonical pages; this lightweight entry sends visitors to the default
//    locale.
// ---------------------------------------------------------------------------
const rootIndex = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=./en/"><link rel="canonical" href="${SITE_URL}/en/"><title>TranscribePro</title></head><body><p>Redirecting to <a href="./en/">TranscribePro</a>…</p></body></html>`;
fs.writeFileSync(path.join(outDir, 'index.html'), rootIndex, 'utf8');

console.log(`[postbuild] robots.txt + sitemap.xml (${paths.length * locales.length} urls); rewrote paths in ${touched} files; removed ${removedFiles} debug files + ${removedDirs} debug dirs; added root redirect`);
