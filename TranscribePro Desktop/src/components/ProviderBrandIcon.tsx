import React, { useId } from 'react'
import { renderBrandMark } from './providerBrandMarks'

export type ProviderBrandId =
  | 'cerebras'
  | 'gemini'
  | 'openrouter'
  | 'openai'
  | 'groq'
  | 'ollama'
  | 'local-gateway'
  | 'anthropic'
  | 'deepseek'
  | 'vertex'
  | 'deepl'
  | 'custom'

const DIRECT_PRESET_BRANDS = new Set<ProviderBrandId>([
  'cerebras',
  'gemini',
  'openrouter',
  'openai',
  'groq',
  'ollama',
  'local-gateway',
  'anthropic',
  'deepseek',
  'vertex',
  'deepl',
])

const BRAND_RULES: { brand: ProviderBrandId; needles: string[] }[] = [
  { brand: 'vertex', needles: ['aiplatform.googleapis.com', 'vertex'] },
  { brand: 'gemini', needles: ['generativelanguage.googleapis.com', 'aistudio', 'gemini'] },
  { brand: 'groq', needles: ['api.groq.com', 'groq'] },
  { brand: 'cerebras', needles: ['api.cerebras.ai', 'cerebras'] },
  { brand: 'openrouter', needles: ['openrouter.ai', 'openrouter'] },
  { brand: 'openai', needles: ['api.openai.com', 'openai', 'chatgpt'] },
  { brand: 'ollama', needles: [':11434', 'ollama'] },
  { brand: 'anthropic', needles: ['anthropic.com', 'anthropic', 'claude'] },
  { brand: 'deepseek', needles: ['deepseek.com', 'deepseek'] },
  { brand: 'deepl', needles: ['deepl.com', 'deepl'] },
  { brand: 'local-gateway', needles: ['127.0.0.1', 'localhost', 'local gateway'] },
]

/** Resolve a canonical brand identifier from a preset id, endpoint URL, or profile display name. */
export function resolveProviderBrand(info: { presetId?: string; name?: string; baseUrl?: string }): ProviderBrandId {
  const presetKey = (info.presetId || '').trim().toLowerCase() as ProviderBrandId
  if (DIRECT_PRESET_BRANDS.has(presetKey)) {
    return presetKey
  }
  const normalizedUrl = (info.baseUrl || '').trim().toLowerCase()
  const normalizedName = (info.name || '').trim().toLowerCase()
  for (const sourceText of [normalizedUrl, normalizedName]) {
    if (!sourceText) continue
    for (const rule of BRAND_RULES) {
      if (rule.needles.some((needle) => sourceText.includes(needle))) {
        return rule.brand
      }
    }
  }
  return 'custom'
}

/** Normalize base URLs when checking if a preset is already configured in saved profiles. */
export function isPresetAlreadyConfigured(presetBaseUrl: string, profiles: { base_url?: string }[]): boolean {
  const target = presetBaseUrl.trim().replace(/\/+$/, '').toLowerCase()
  if (!target) return false
  return profiles.some((profile) => (profile.base_url || '').trim().replace(/\/+$/, '').toLowerCase() === target)
}

interface ProviderBrandIconProps {
  presetId?: string
  name?: string
  baseUrl?: string
  size?: number
}

/** Crisp white icon tile hosting the official-style multicolor mark for an API provider. */
export const ProviderBrandIcon: React.FC<ProviderBrandIconProps> = ({ presetId, name, baseUrl, size = 22 }) => {
  const rawUid = useId()
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '')
  const brand = resolveProviderBrand({ presetId, name, baseUrl })
  return (
    <span
      className={`provider-brand-icon provider-brand-icon--${brand}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24">{renderBrandMark(brand, uid)}</svg>
    </span>
  )
}
