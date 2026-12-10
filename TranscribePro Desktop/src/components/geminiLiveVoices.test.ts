import { describe, expect, it } from 'vitest'
import enLocale from '../i18n/en.json'
import zhLocale from '../i18n/zh.json'
import { ALL_GEMINI_LIVE_VOICES, GEMINI_LIVE_VOICE_GROUPS } from './geminiLiveVoices'

describe('geminiLiveVoices catalog', () => {
  it('exposes all 30 unique prebuilt voices grouped by gender and style', () => {
    expect(GEMINI_LIVE_VOICE_GROUPS).toHaveLength(6)
    GEMINI_LIVE_VOICE_GROUPS.forEach((voiceGroup) => {
      expect(voiceGroup.voices.length).toBeGreaterThan(0)
      expect(enLocale).toHaveProperty(voiceGroup.labelKey)
      expect(zhLocale).toHaveProperty(voiceGroup.labelKey)
    })

    const voiceNames = ALL_GEMINI_LIVE_VOICES.map((option) => option.value)
    expect(voiceNames).toHaveLength(30)
    expect(new Set(voiceNames).size).toBe(30)

    ALL_GEMINI_LIVE_VOICES.forEach((option) => {
      expect(enLocale).toHaveProperty(option.labelKey)
      expect(zhLocale).toHaveProperty(option.labelKey)
    })
  })
})
