import { describe, expect, it } from 'vitest'
import { PROVIDER_PRESETS, isLiveSpeechModel } from './providerPresets'

describe('PROVIDER_PRESETS', () => {
  it('detects live speech models by model name rather than UUID id', () => {
    expect(isLiveSpeechModel('models/gemini-4-live-translate')).toBe(true)
    expect(isLiveSpeechModel('gemini-4-live')).toBe(true)
    expect(isLiveSpeechModel('8f3c1e2a-9b14-4d7c-b0a1-1234567890ab')).toBe(false)
    expect(isLiveSpeechModel('gemini-2.5-flash')).toBe(false)
  })
  it('has unique ids and names', () => {
    const ids = PROVIDER_PRESETS.map((p) => p.id)
    const names = PROVIDER_PRESETS.map((p) => p.name)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(names).size).toBe(names.length)
  })

  it('uses https endpoints except local presets', () => {
    for (const p of PROVIDER_PRESETS) {
      if (p.local) {
        expect(p.base_url.startsWith('http://')).toBe(true)
        expect(p.key_url).toBeUndefined()
      } else {
        expect(p.base_url.startsWith('https://')).toBe(true)
        expect(p.key_url).toMatch(/^https:\/\//)
      }
    }
  })

  it('always suggests a chat-completions text model', () => {
    for (const p of PROVIDER_PRESETS) {
      expect(p.api_format).toBe('chat_completions')
      expect(p.text_model.trim().length).toBeGreaterThan(0)
    }
  })
})
