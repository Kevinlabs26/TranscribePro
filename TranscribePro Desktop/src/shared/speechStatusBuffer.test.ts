import { describe, expect, it } from 'vitest'
import type { SpeechOutputData, SubtitleEntry } from '../types'
import {
  applySpeechOutputStatus,
  consumeBufferedSpeechStatus,
  type SpeechStatus,
} from './speechStatusBuffer'

function makeEntry(sentenceId: number, speechStatus?: SpeechStatus): SubtitleEntry {
  return {
    sentenceId,
    sourceText: '你好',
    translatedText: 'Bonjour',
    isFinal: true,
    speakerId: 2,
    timestamp: '12:54:54',
    speechStatus,
  }
}

function makeSpeechEvent(status: SpeechStatus, sentenceId?: number | null): SpeechOutputData {
  return {
    direction: 'send',
    status,
    pending: 0,
    failed: 0,
    sentence_id: sentenceId,
  }
}

describe('speechStatusBuffer', () => {
  it('buffers out-of-order speech_output events until the translation entry arrives', () => {
    const subtitleMap = new Map<number, SubtitleEntry>()
    const pendingMap = new Map<number, SpeechStatus>()

    expect(applySpeechOutputStatus(subtitleMap, pendingMap, makeSpeechEvent('synthesizing', 7))).toBe(false)
    expect(applySpeechOutputStatus(subtitleMap, pendingMap, makeSpeechEvent('playing', 7))).toBe(false)
    expect(applySpeechOutputStatus(subtitleMap, pendingMap, makeSpeechEvent('played', 7))).toBe(false)

    expect(consumeBufferedSpeechStatus(pendingMap, 7)).toBe('played')
    expect(pendingMap.has(7)).toBe(false)
    expect(consumeBufferedSpeechStatus(pendingMap, 7, 'queued')).toBe('queued')
  })

  it('updates existing subtitle entries in place when speech_output arrives after translation', () => {
    const subtitleMap = new Map<number, SubtitleEntry>([[3, makeEntry(3)]])
    const pendingMap = new Map<number, SpeechStatus>()

    expect(applySpeechOutputStatus(subtitleMap, pendingMap, makeSpeechEvent('playing', 3))).toBe(true)
    expect(subtitleMap.get(3)?.speechStatus).toBe('playing')
    expect(applySpeechOutputStatus(subtitleMap, pendingMap, makeSpeechEvent('playing', 3))).toBe(false)
    expect(applySpeechOutputStatus(subtitleMap, pendingMap, makeSpeechEvent('played', 3))).toBe(true)
    expect(subtitleMap.get(3)?.speechStatus).toBe('played')
  })

  it('marks both in-flight subtitle rows and buffered statuses as cancelled on global cancel', () => {
    const subtitleMap = new Map<number, SubtitleEntry>([
      [1, makeEntry(1, 'played')],
      [2, makeEntry(2, 'playing')],
    ])
    const pendingMap = new Map<number, SpeechStatus>([
      [3, 'synthesizing'],
      [4, 'played'],
    ])

    expect(applySpeechOutputStatus(subtitleMap, pendingMap, makeSpeechEvent('cancelled', null))).toBe(true)
    expect(subtitleMap.get(1)?.speechStatus).toBe('played')
    expect(subtitleMap.get(2)?.speechStatus).toBe('cancelled')
    expect(consumeBufferedSpeechStatus(pendingMap, 3)).toBe('cancelled')
    expect(consumeBufferedSpeechStatus(pendingMap, 4)).toBe('played')
  })
})
