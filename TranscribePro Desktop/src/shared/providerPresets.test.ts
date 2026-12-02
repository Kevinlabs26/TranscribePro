import { describe, expect, it } from 'vitest'
import { PROVIDER_PRESETS } from './providerPresets'

describe('PROVIDER_PRESETS', () => {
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
