import { describe, expect, it } from 'vitest'
import { SCENE_ORDER, SCENES, sceneSettingsPatch } from './scenes'

describe('scene presets', () => {
  it('never silently mute outgoing voice synthesis across any scene preset', () => {
    for (const sceneId of SCENE_ORDER) {
      expect(SCENES[sceneId].settings.tts_mute).toBe(false)
      expect(sceneSettingsPatch(sceneId).tts_mute).toBe(false)
      expect(SCENES[sceneId].settings.auto_record).toBe(false)
    }
  })
})
