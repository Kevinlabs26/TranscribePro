import { describe, expect, it } from 'vitest'
import {
  RESUME_STALE_MS,
  countRealSubtitles,
  isResumeDivider,
  resolveResumeActionMode,
  type ResumableSession,
} from './sessionResume'
import { mergeForDisplay } from './subtitleMerge'
import { finalizedSubtitles } from './subtitleSelection'
import type { SubtitleEntry } from '../types'

function makeEntry(overrides: Partial<SubtitleEntry> = {}): SubtitleEntry {
  return {
    sentenceId: 1,
    sourceText: 'Bonjour',
    translatedText: '你好',
    isFinal: true,
    speakerId: 1,
    timestamp: '10:00:00',
    startMs: 100,
    endMs: 400,
    ...overrides,
  }
}

describe('sessionResume helpers', () => {
  const sampleSession: ResumableSession = {
    sessionId: '20261209_210000_abc',
    sessionName: 'Meeting 20261209_210000',
    endedAt: 1_000_000,
    sentenceCount: 4,
  }

  it('resolves fresh, resume_primary, and new_primary action modes', () => {
    expect(resolveResumeActionMode(null, true, 1_001_000)).toBe('fresh')
    expect(resolveResumeActionMode(sampleSession, false, 1_001_000)).toBe('fresh')
    expect(resolveResumeActionMode(sampleSession, true, 1_000_000 + RESUME_STALE_MS - 1000)).toBe('resume_primary')
    expect(resolveResumeActionMode(sampleSession, true, 1_000_000 + RESUME_STALE_MS + 1)).toBe('new_primary')
  })

  it('excludes resume dividers from real counts, merges, and finalized exports', () => {
    const first = makeEntry({ sentenceId: 10, sourceText: 'Hi', translatedText: '嗨', endMs: 500 })
    const divider = makeEntry({
      sentenceId: -1,
      sourceText: '',
      translatedText: '',
      speakerId: 0,
      timestamp: '10:05',
      entryKind: 'resume_divider',
    })
    const second = makeEntry({ sentenceId: 11, sourceText: 'Ok', translatedText: '好的', startMs: 600, endMs: 900 })

    expect(isResumeDivider(divider)).toBe(true)
    expect(isResumeDivider(first)).toBe(false)
    expect(countRealSubtitles([first, divider, second])).toBe(2)

    const merged = mergeForDisplay([first, divider, second], { level: 'normal' })
    expect(merged).toHaveLength(3)
    expect(merged[1].entryKind).toBe('resume_divider')

    const finalized = finalizedSubtitles([first, divider, second, makeEntry({ sentenceId: 12, isFinal: false })])
    expect(finalized.map((item) => item.sentenceId)).toEqual([10, 11])
  })
})
