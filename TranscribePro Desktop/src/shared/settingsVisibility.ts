import type { AppSettings } from '../types'

export type SettingsTabKey = 'general' | 'api' | 'mt' | 'asr' | 'tts' | 'subtitle' | 'privacy' | 'data' | 'advanced'

type SettingsVisibilitySlice = Pick<AppSettings, 'live_speech_mode' | 'offline_mode'> | null | undefined

const LEGACY_SPEECH_TABS = new Set<SettingsTabKey>(['asr', 'tts'])

/** Return true when Gemini Live owns end-to-end live audio and legacy speech tabs are redundant. */
export function isGeminiLiveHidingLegacyTabs(settings: SettingsVisibilitySlice): boolean {
  return Boolean(settings && settings.live_speech_mode === 'gemini_live' && !settings.offline_mode)
}

/** Filter settings tabs so Gemini Live hides legacy ASR and TTS tabs while active. */
export function getVisibleSettingsTabs<T extends { key: SettingsTabKey }>(
  allTabs: readonly T[],
  settings: SettingsVisibilitySlice,
): T[] {
  if (!isGeminiLiveHidingLegacyTabs(settings)) {
    return [...allTabs]
  }
  return allTabs.filter((tab) => !LEGACY_SPEECH_TABS.has(tab.key))
}

/** Redirect hidden legacy tab requests back to the translation tab when Gemini Live is active. */
export function resolveActiveSettingsTab(
  requestedTab: SettingsTabKey,
  settings: SettingsVisibilitySlice,
): SettingsTabKey {
  if (isGeminiLiveHidingLegacyTabs(settings) && LEGACY_SPEECH_TABS.has(requestedTab)) {
    return 'mt'
  }
  return requestedTab
}
