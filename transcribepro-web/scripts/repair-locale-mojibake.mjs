import fs from 'node:fs';

const root = new URL('../messages/', import.meta.url);
const base = JSON.parse(fs.readFileSync(new URL('en.json', root), 'utf8'));
const suspicious = /[鈥銉鞚锛€�靷頇臧霃瑷繙銈鍒桝婵鐢搴縺偗儣]/;
function repair(value, fallback) {
  if (typeof value === 'string') return suspicious.test(value) ? fallback : value;
  if (Array.isArray(value)) return value.map((item, i) => repair(item, fallback?.[i] ?? item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, repair(item, fallback?.[key])]));
  }
  return value;
}
for (const locale of ['zh', 'ja', 'ko', 'fr']) {
  const file = new URL(locale + '.json', root);
  const input = JSON.parse(fs.readFileSync(file, 'utf8'));
  const output = repair(input, base);
  fs.writeFileSync(file, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.log(locale + ': repaired');
}
