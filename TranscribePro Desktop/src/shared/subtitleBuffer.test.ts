import { describe, expect, it } from 'vitest'
import { upsertBoundedSubtitle } from './subtitleBuffer'
import type { SubtitleEntry } from '../types'

function makeEntry(id: number, text = `line-${id}`): SubtitleEntry {
  return {
    sentenceId: id,
    sourceText: text,
    translatedText: text,
    isFinal: true,
    speakerId: 1,
    timestamp: '09:30:00',
  }
}

describe('upsertBoundedSubtitle', () => {
  it('caps map size at maxEntries by evicting oldest entries while updating in place', () => {
    const map = new Map<number, SubtitleEntry>()
    for (let i = 1; i <= 5; i += 1) {
      upsertBoundedSubtitle(map, makeEntry(i), 3)
    }
    expect(Array.from(map.keys())).toEqual([3, 4, 5])
    upsertBoundedSubtitle(map, makeEntry(4, 'updated-4'), 3)
    expect(Array.from(map.keys())).toEqual([3, 4, 5])
    expect(map.get(4)?.translatedText).toBe('updated-4')
  })
})
