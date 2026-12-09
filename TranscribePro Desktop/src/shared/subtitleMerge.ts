/**
 * Live subtitle display merge — collapse consecutive same-speaker short scraps.
 * Pure functions for unit tests.
 */

import type { SubtitleEntry } from '../types'

export type MergeLevel = 'off' | 'conservative' | 'normal'
export type MergeableEntry = SubtitleEntry

export interface DisplayEntry extends MergeableEntry {
  key: string
  mergedCount: number
  parts: MergeableEntry[]
}

export interface MergeOptions {
  level?: MergeLevel
  /** Max source chars for a "short" fragment */
  shortSrc?: number
  /** Soft cap for merged source length */
  maxMergedSrc?: number
  /** Max silence between fragments (ms) */
  mergeGapMs?: number
  /** Tighter gap for medium pairs (ms) */
  mergeGapTightMs?: number
}

const DEFAULTS: Required<MergeOptions> = {
  level: 'conservative',
  shortSrc: 10,
  maxMergedSrc: 80,
  mergeGapMs: 1800,
  mergeGapTightMs: 1000,
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/

export function joinUtterance(a: string, b: string): string {
  const left = (a || '').trimEnd()
  const right = (b || '').trimStart()
  if (!left) return right
  if (!right) return left
  const leftLast = left[left.length - 1]
  const rightFirst = right[0]
  if (CJK_RE.test(leftLast) && CJK_RE.test(rightFirst)) return left + right
  if (/[，。！？、；：,.!?;:…)]$/.test(leftLast)) {
    return CJK_RE.test(rightFirst) ? left + right : `${left} ${right}`
  }
  if (!CJK_RE.test(leftLast) && !CJK_RE.test(rightFirst)) return `${left} ${right}`
  return left + right
}

function gapMs(prev: MergeableEntry, next: MergeableEntry): number | null {
  const prevEnd = prev.endMs ?? prev.startMs
  const nextStart = next.startMs ?? next.endMs
  if (prevEnd != null && nextStart != null) return Math.max(0, nextStart - prevEnd)
  return null
}

export function shouldMerge(
  prev: MergeableEntry,
  next: MergeableEntry,
  opts: MergeOptions = {},
): boolean {
  const o = { ...DEFAULTS, ...opts }
  if (o.level === 'off') return false
  if (prev.entryKind === 'resume_divider' || next.entryKind === 'resume_divider') return false
  if (prev.inputKind === 'typed' || next.inputKind === 'typed') return false
  if (prev.speakerId !== next.speakerId) return false

  const prevSrc = (prev.sourceText || '').trim()
  const nextSrc = (next.sourceText || '').trim()
  const prevLen = prevSrc.length
  const nextLen = nextSrc.length
  if (prevLen + nextLen > o.maxMergedSrc) return false

  const gap = gapMs(prev, next)
  if (gap != null && gap > o.mergeGapMs) return false

  // Conservative: only glue very short scraps (typical ASR crumbs)
  if (o.level === 'conservative') {
    if (nextLen > 0 && nextLen <= o.shortSrc && (gap == null || gap <= o.mergeGapMs)) return true
    if (prevLen > 0 && prevLen <= o.shortSrc && nextLen <= o.shortSrc + 4 && (gap == null || gap <= o.mergeGapMs)) {
      return true
    }
    return false
  }

  // Normal: a bit more aggressive
  if (nextLen > 0 && nextLen <= o.shortSrc && (gap == null || gap <= o.mergeGapMs)) return true
  if (prevLen > 0 && prevLen <= o.shortSrc && nextLen <= 36 && (gap == null || gap <= o.mergeGapMs)) return true
  if (prevLen + nextLen <= 40 && (gap == null || gap <= o.mergeGapTightMs)) return true
  if (gap == null && prevLen <= o.shortSrc && nextLen <= o.shortSrc) return true
  return false
}

export function mergeForDisplay(
  list: MergeableEntry[],
  opts: MergeOptions = {},
  normalizeText: (s: string) => string = (s) => s,
): DisplayEntry[] {
  const o = { ...DEFAULTS, ...opts }
  const out: DisplayEntry[] = []
  for (const e of list) {
    const sourceText = normalizeText(e.sourceText || '')
    const translatedText = normalizeText(e.translatedText || '')
    const last = out[out.length - 1]
    const candidate = { ...e, sourceText, translatedText }
    if (last && shouldMerge(last, candidate, o)) {
      last.sourceText = joinUtterance(last.sourceText, sourceText)
      last.translatedText = joinUtterance(last.translatedText, translatedText)
      last.isFinal = last.isFinal && e.isFinal
      last.endMs = e.endMs ?? last.endMs
      if (e.startMs != null && (last.startMs == null || e.startMs < last.startMs)) {
        last.startMs = e.startMs
      }
      last.key = `${last.key}+${e.sentenceId}`
      last.mergedCount += 1
      last.parts.push(candidate)
    } else {
      out.push({
        ...candidate,
        key: String(e.sentenceId),
        mergedCount: 1,
        parts: [candidate],
      })
    }
  }
  return out
}

/** Valid transcript locate timestamp (ms). Reject NaN / negative / absurd values. */
export function isValidLocateMs(ms: unknown, maxMs = 12 * 60 * 60 * 1000): ms is number {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return false
  if (ms < 0 || ms > maxMs) return false
  return true
}
