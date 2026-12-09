import { describe, expect, it } from 'vitest'
import {
  getVisibleSettingsTabs,
  isGeminiLiveHidingLegacyTabs,
  resolveActiveSettingsTab,
  type SettingsTabKey,
} from './settingsVisibility'

const ALL_TABS: { key: SettingsTabKey }[] = [
  { key: 'general' },
  { key: 'api' },
  { key: 'mt' },
  { key: 'asr' },
  { key: 'tts' },
  { key: 'subtitle' },
  { key: 'data' },
  { key: 'advanced' },
]

describe('settingsVisibility', () => {
  it('shows all 8 settings tabs in standard pipeline mode', () => {
    const standardSettings = { live_speech_mode: 'pipeline' as const, offline_mode: false }
    expect(isGeminiLiveHidingLegacyTabs(standardSettings)).toBe(false)
    const keys = getVisibleSettingsTabs(ALL_TABS, standardSettings).map((tab) => tab.key)
    expect(keys).toEqual([
      'general', 'api', 'mt', 'asr', 'tts', 'subtitle', 'data', 'advanced',
    ])
    expect(keys.indexOf('mt')).toBe(2)
    expect(resolveActiveSettingsTab('asr', standardSettings)).toBe('asr')
    expect(resolveActiveSettingsTab('tts', standardSettings)).toBe('tts')
  })

  it('hides ASR and TTS tabs and keeps MT stationary at index 2 when Gemini Live is active', () => {
    const geminiSettings = { live_speech_mode: 'gemini_live' as const, offline_mode: false }
    expect(isGeminiLiveHidingLegacyTabs(geminiSettings)).toBe(true)
    const keys = getVisibleSettingsTabs(ALL_TABS, geminiSettings).map((tab) => tab.key)
    expect(keys).toEqual([
      'general', 'api', 'mt', 'subtitle', 'data', 'advanced',
    ])
    expect(keys.indexOf('mt')).toBe(2)
    expect(resolveActiveSettingsTab('asr', geminiSettings)).toBe('mt')
    expect(resolveActiveSettingsTab('tts', geminiSettings)).toBe('mt')
    expect(resolveActiveSettingsTab('subtitle', geminiSettings)).toBe('subtitle')
  })

  it('keeps ASR and TTS visible when offline mode overrides Gemini Live', () => {
    const offlineSettings = { live_speech_mode: 'gemini_live' as const, offline_mode: true }
    expect(isGeminiLiveHidingLegacyTabs(offlineSettings)).toBe(false)
    expect(getVisibleSettingsTabs(ALL_TABS, offlineSettings)).toHaveLength(8)
    expect(resolveActiveSettingsTab('tts', offlineSettings)).toBe('tts')
  })
})
