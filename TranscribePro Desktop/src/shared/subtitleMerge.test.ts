import { describe, expect, it } from 'vitest'
import { isValidLocateMs, joinUtterance, mergeForDisplay, shouldMerge } from './subtitleMerge'

describe('joinUtterance', () => {
  it('joins CJK without space', () => {
    expect(joinUtterance('你好', '世界')).toBe('你好世界')
  })
  it('joins Latin with space', () => {
    expect(joinUtterance('hello', 'world')).toBe('hello world')
  })
})

describe('shouldMerge / mergeForDisplay', () => {
  const base = {
    sentenceId: 1,
    sourceText: '可能',
    translatedText: 'Possible',
    isFinal: true,
    speakerId: 1,
    timestamp: '12:00:00',
    startMs: 1000,
    endMs: 1500,
  }

  it('keeps the playback check attached to its own sentence in a merged row', () => {
    const [row] = mergeForDisplay([
      { ...base, speechStatus: 'played' },
      { ...base, sentenceId: 2, sourceText: '好', translatedText: 'Okay', speechStatus: 'queued' },
    ], { level: 'normal' })
    expect(row.mergedCount).toBe(2)
    expect(row.parts.map(({ sentenceId, speechStatus }) => [sentenceId, speechStatus])).toEqual([
      [1, 'played'], [2, 'queued'],
    ])
  })

  it('does not merge when level is off', () => {
    const a = { ...base, key: '1', mergedCount: 1 }
    const b = { ...base, sentenceId: 2, sourceText: '我', startMs: 1600, endMs: 1800 }
    expect(shouldMerge(a, b, { level: 'off' })).toBe(false)
  })

  it('merges short scraps conservatively', () => {
    const list = [
      { ...base, sentenceId: 1, sourceText: '可能', startMs: 1000, endMs: 1200 },
      { ...base, sentenceId: 2, sourceText: '我哪个', startMs: 1300, endMs: 1600 },
    ]
    const out = mergeForDisplay(list, { level: 'conservative' })
    expect(out).toHaveLength(1)
    expect(out[0].mergedCount).toBe(2)
    expect(out[0].sourceText).toContain('可能')
  })

  it('does not merge long sentences even when close in time', () => {
    const list = [
      {
        ...base,
        sentenceId: 1,
        sourceText: '这是一段很长的句子用来测试不要被错误合并到一起去',
        startMs: 1000,
        endMs: 2000,
      },
      {
        ...base,
        sentenceId: 2,
        sourceText: '这是另一段也很长的句子同样不应该被合并进来',
        startMs: 2100,
        endMs: 3000,
      },
    ]
    const out = mergeForDisplay(list, { level: 'conservative' })
    expect(out).toHaveLength(2)
  })

  it('does not merge different speakers', () => {
    const list = [
      { ...base, sentenceId: 1, speakerId: 1, sourceText: '嗨', startMs: 0, endMs: 100 },
      { ...base, sentenceId: 2, speakerId: 2, sourceText: '你好', startMs: 150, endMs: 300 },
    ]
    expect(mergeForDisplay(list, { level: 'normal' })).toHaveLength(2)
  })
})

describe('isValidLocateMs', () => {
  it('accepts reasonable timestamps', () => {
    expect(isValidLocateMs(0)).toBe(true)
    expect(isValidLocateMs(12_345)).toBe(true)
  })
  it('rejects garbage', () => {
    expect(isValidLocateMs(-1)).toBe(false)
    expect(isValidLocateMs(Number.NaN)).toBe(false)
    expect(isValidLocateMs(undefined)).toBe(false)
    expect(isValidLocateMs(99 * 60 * 60 * 1000)).toBe(false)
  })
})
