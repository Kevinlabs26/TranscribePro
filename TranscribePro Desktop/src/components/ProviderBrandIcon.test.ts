import { describe, expect, it } from 'vitest'
import { PROVIDER_PRESETS } from '../shared/providerPresets'
import { isPresetAlreadyConfigured, resolveProviderBrand } from './ProviderBrandIcon'

describe('ProviderBrandIcon helpers', () => {
  it('resolves canonical brands for all built-in presets, URLs, and renamed profiles', () => {
    for (const preset of PROVIDER_PRESETS) {
      expect(resolveProviderBrand({ presetId: preset.id, name: preset.name, baseUrl: preset.base_url })).toBe(preset.id)
    }

    expect(resolveProviderBrand({ name: 'My Backup Route', baseUrl: 'https://api.groq.com/openai/v1' })).toBe('groq')
    expect(resolveProviderBrand({ name: 'Work Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' })).toBe('gemini')
    expect(resolveProviderBrand({ name: 'Vertex Express', baseUrl: 'https://aiplatform.googleapis.com/v1' })).toBe('vertex')
    expect(resolveProviderBrand({ name: 'Local Models', baseUrl: 'http://localhost:11434/v1' })).toBe('ollama')
    expect(resolveProviderBrand({ name: 'Claude Team', baseUrl: 'https://api.anthropic.com/v1' })).toBe('anthropic')
    expect(resolveProviderBrand({ name: 'DeepL API', baseUrl: 'https://api-free.deepl.com/v2' })).toBe('deepl')
    expect(resolveProviderBrand({ name: 'DeepSeek V3', baseUrl: 'https://api.deepseek.com/v1' })).toBe('deepseek')
    expect(resolveProviderBrand({ name: 'Gateway', baseUrl: 'http://127.0.0.1:8317/v1' })).toBe('local-gateway')
    expect(resolveProviderBrand({ name: 'Private Relay', baseUrl: 'https://llm.internal.example/v1' })).toBe('custom')
  })

  it('detects whether a preset endpoint is already configured regardless of trailing slashes', () => {
    const profiles = [
      { base_url: 'https://api.groq.com/openai/v1/' },
      { base_url: 'http://localhost:11434/v1' },
    ]
    expect(isPresetAlreadyConfigured('https://api.groq.com/openai/v1', profiles)).toBe(true)
    expect(isPresetAlreadyConfigured('HTTP://LOCALHOST:11434/v1/', profiles)).toBe(true)
    expect(isPresetAlreadyConfigured('https://api.openai.com/v1', profiles)).toBe(false)
  })
})
