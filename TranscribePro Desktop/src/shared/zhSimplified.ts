/**
 * Display-side Traditional → Simplified Chinese.
 * Product default for language code `zh` is Simplified (简体中文).
 * Backend also normalizes; this catches residual 繁体 in the live panel
 * (older daemon, cached lines, or ASR that slipped past post-process).
 */

import * as OpenCC from 'opencc-js'

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/

let converter: ((text: string) => string) | null = null

function getConverter(): (text: string) => string {
  if (!converter) {
    // Taiwan/HK traditional orthography → Mainland simplified
    converter = OpenCC.Converter({ from: 'tw', to: 'cn' })
  }
  return converter
}

export function hasCjk(text: string): boolean {
  return Boolean(text && CJK_RE.test(text))
}

/** Convert Traditional Chinese characters to Simplified when present. */
export function toSimplifiedChinese(text: string): string {
  if (!text || !hasCjk(text)) return text
  try {
    return getConverter()(text)
  } catch {
    return text
  }
}
