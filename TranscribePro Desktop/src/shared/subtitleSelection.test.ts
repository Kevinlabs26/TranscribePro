import { expect, it } from 'vitest'
import type { SubtitleEntry } from '../types'
import { finalizedSubtitles } from './subtitleSelection'

it('keeps the copy boundary before any unfinished sentence', () => {
  const entry = (sentenceId: number, isFinal: boolean): SubtitleEntry => ({
    sentenceId, isFinal, sourceText: 'original', translatedText: '',
    timestamp: '', speakerId: 1,
  })
  const first = entry(1, true)
  const pending = entry(2, false)
  const third = entry(3, true)
  expect(finalizedSubtitles([first, pending, third])).toEqual([first])
  expect(finalizedSubtitles([first, { ...pending, isFinal: true }, third]).map(row => row.sentenceId)).toEqual([1, 2, 3])
})
