/**
 * One-click provider presets for Settings → API.
 *
 * Free-tier policies change frequently; these values are sane starting
 * points — every field stays editable after applying a preset.
 */
export interface ProviderPreset {
  /** Stable machine id, also used as i18n-free display fallback. */
  id: string
  /** Display name (proper noun, not translated). */
  name: string
  base_url: string
  api_format: 'chat_completions' | 'responses' | 'anthropic_messages'
  /** Suggested default text model; editable. */
  text_model: string
  /** Where to obtain an API key (shown as tooltip / link hint). */
  key_url?: string
  /** Local providers need no API key at all. */
  local?: boolean
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'cerebras',
    name: 'Cerebras',
    base_url: 'https://api.cerebras.ai/v1',
    api_format: 'chat_completions',
    text_model: 'llama-3.3-70b',
    key_url: 'https://cloud.cerebras.ai',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    base_url: 'https://generativelanguage.googleapis.com/v1beta/openai',
    api_format: 'chat_completions',
    text_model: 'gemini-2.5-flash',
    key_url: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    base_url: 'https://openrouter.ai/api/v1',
    api_format: 'chat_completions',
    // Append ':free' to any model id for the free tier.
    text_model: 'meta-llama/llama-3.3-70b-instruct',
    key_url: 'https://openrouter.ai/keys',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    base_url: 'https://api.openai.com/v1',
    api_format: 'chat_completions',
    text_model: 'gpt-4o-mini',
    key_url: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'groq',
    name: 'Groq',
    base_url: 'https://api.groq.com/openai/v1',
    api_format: 'chat_completions',
    // Keep in sync with models Groq actually serves (llama-3.3-* retired).
    text_model: 'openai/gpt-oss-120b',
    key_url: 'https://console.groq.com/keys',
  },
  {
    id: 'ollama',
    name: 'Ollama (local)',
    base_url: 'http://localhost:11434/v1',
    api_format: 'chat_completions',
    // Any model the user has pulled locally works.
    text_model: 'llama3.1',
    local: true,
  },
]
