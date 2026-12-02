import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const LOCALES = ['en', 'zh', 'ja', 'ko', 'fr'];

function keys(value, prefix = '') {
  return Object.entries(value).flatMap(([key, child]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return child && typeof child === 'object' ? keys(child, full) : [full];
  });
}

test('all locales contain the same message keys as English', () => {
  const base = keys(JSON.parse(readFileSync(join('messages', 'en.json'), 'utf8'))).sort();
  for (const locale of LOCALES) {
    const actual = keys(JSON.parse(readFileSync(join('messages', `${locale}.json`), 'utf8'))).sort();
    assert.deepEqual(actual, base, `${locale} message keys`);
  }
});
