import { describe, expect, it } from 'vitest'
import { isRecoveredByTranslation } from './errorMap'

describe('subtitle recovery', () => {
  it('clears a previous ASR authentication failure after a successful subtitle', () => {
    expect(isRecoveredByTranslation('pipeline: Groq ASR failed with HTTP 401: Invalid API Key.')).toBe(true)
  })
  it('clears localized provider failures when the stable code identifies them', () => {
    expect(isRecoveredByTranslation('请求失败', 'api_key')).toBe(true)
    expect(isRecoveredByTranslation('请求失败', 'network')).toBe(true)
  })
  it('clears a generic transient banner once subtitles resume', () => {
    expect(isRecoveredByTranslation('Unknown error')).toBe(true)
    expect(isRecoveredByTranslation('发生未知错误。请重试。')).toBe(true)
    expect(isRecoveredByTranslation('pipeline: transient internal failure', 'unknown')).toBe(true)
  })
  it('preserves failures that a successful subtitle cannot resolve', () => {
    for (const error of ['TTS failed: Invalid API Key', 'History database write failed',
      'System audio device failed to start', 'recorder_write_failed', '']) {
      expect(isRecoveredByTranslation(error)).toBe(false)
    }
  })
})
