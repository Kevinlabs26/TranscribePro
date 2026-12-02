/**
 * Map raw engine/API errors → stable codes + UI actions.
 */

export type ErrorCode =
  | 'daemon'
  | 'network'
  | 'provider_blocked'
  | 'provider_config'
  | 'api_key'
  | 'rate_limit'
  | 'quota'
  | 'ollama'
  | 'audio_device'
  | 'permission'
  | 'model'
  | 'backlog'
  | 'recorder'
  | 'vad'
  | 'drain_timeout'
  | 'unknown'

export type ErrorActionId =
  | 'use_energy_vad'
  | 'retry_start'
  | 'retry_daemon'
  | 'open_api'
  | 'open_settings'
  | 'copy_diagnostics'
  | 'dismiss'

/** Settings tab to open for this error (HashRouter: /settings?tab=...) */
export type SettingsTabHint = 'general' | 'api' | 'asr' | 'mt' | 'tts' | 'subtitle' | 'advanced'

export interface ClassifiedError {
  code: ErrorCode
  /** i18n key under errors.* */
  titleKey: string
  messageKey: string
  /** fallback English if i18n missing */
  titleFallback: string
  messageFallback: string
  actions: ErrorActionId[]
  settingsTab?: SettingsTabHint
}

const RULES: {
  code: ErrorCode
  patterns: RegExp[]
  actions: ErrorActionId[]
  settingsTab?: SettingsTabHint
}[] = [
  { code: 'vad', patterns: [/silero.*no speech/i], actions: ['use_energy_vad', 'open_settings', 'dismiss'], settingsTab: 'asr' },
  { code: 'drain_timeout', patterns: [/finishing the session timed out/i], actions: ['copy_diagnostics', 'dismiss'] },
  {
    // Must run before generic "access denied" / network rules (Groq Cloudflare 403).
    code: 'provider_blocked',
    patterns: [
      /access denied\.?\s*please check your network settings/i,
      /check your network settings/i,
      /http 403/i,
      /failed with http 403/i,
      /403.*access denied/i,
      /provider_blocked/i,
    ],
    actions: ['open_api', 'copy_diagnostics', 'retry_start', 'dismiss'],
    settingsTab: 'api',
  },
  {
    // Mis-selected legacy/custom provider without Base URL (not a missing Groq key).
    code: 'provider_config',
    patterns: [
      /base url/i,
      /openai-compatible/i,
      /provider_config/i,
      /switch to groq/i,
      /translation provider/i,
    ],
    actions: ['open_api', 'copy_diagnostics', 'dismiss'],
    settingsTab: 'api',
  },
  {
    code: 'api_key',
    patterns: [
      /api key/i,
      /not configured/i,
      /unauthorized/i,
      /401/,
      /invalid.*key/i,
      /invalid_api_key/i,
      /authentication/i,
    ],
    actions: ['open_api', 'copy_diagnostics', 'dismiss'],
    settingsTab: 'api',
  },
  {
    code: 'rate_limit',
    patterns: [/rate limit/i, /429/, /too many requests/i, /quota.*exceed/i],
    actions: ['retry_start', 'open_api', 'copy_diagnostics', 'dismiss'],
    settingsTab: 'api',
  },
  {
    code: 'quota',
    patterns: [/quota exhausted/i, /balance/i, /insufficient.*minute/i, /no minutes/i],
    actions: ['open_settings', 'copy_diagnostics', 'dismiss'],
    settingsTab: 'api',
  },
  {
    code: 'ollama',
    patterns: [/ollama/i, /11434/, /connection refused.*local/i],
    actions: ['open_settings', 'copy_diagnostics', 'retry_start', 'dismiss'],
    settingsTab: 'mt',
  },
  {
    code: 'audio_device',
    patterns: [/audio device/i, /device unavailable/i, /no default/i, /wasapi/i, /loopback/i, /microphone/i],
    actions: ['open_settings', 'copy_diagnostics', 'retry_start', 'dismiss'],
    settingsTab: 'asr',
  },
  {
    code: 'permission',
    patterns: [/permission/i, /not allowed/i],
    actions: ['open_settings', 'copy_diagnostics', 'dismiss'],
    settingsTab: 'asr',
  },
  {
    code: 'network',
    patterns: [
      /network/i,
      /timeout/i,
      /timed out/i,
      /econnrefused/i,
      /fetch failed/i,
      /dns/i,
      /offline/i,
      /connection failed/i,
      /connection refused/i,
    ],
    actions: ['retry_start', 'copy_diagnostics', 'dismiss'],
  },
  {
    code: 'model',
    patterns: [/model failed/i, /model load/i, /out of memory/i, /nllb/i, /faster-whisper/i, /local asr/i],
    actions: ['open_settings', 'copy_diagnostics', 'dismiss'],
    settingsTab: 'asr',
  },
  {
    code: 'backlog',
    patterns: [/backlog is full/i, /segment was skipped/i],
    actions: ['copy_diagnostics', 'dismiss'],
  },
  {
    code: 'recorder',
    patterns: [/recorder_start_failed/i, /recorder_write_failed/i, /recorder_close_failed/i],
    actions: ['dismiss'],
  },
  {
    code: 'daemon',
    patterns: [/daemon/i, /websocket/i, /engine disconnected/i, /not connected/i],
    actions: ['retry_daemon', 'copy_diagnostics', 'dismiss'],
    settingsTab: 'advanced',
  },
]

const META: Record<
  ErrorCode,
  { titleKey: string; messageKey: string; titleFallback: string; messageFallback: string }
> = {
  daemon: {
    titleKey: 'errors.daemon_title',
    messageKey: 'errors.daemon_msg',
    titleFallback: 'Engine disconnected',
    messageFallback: 'The background engine is not connected. Retry or restart the app.',
  },
  network: {
    titleKey: 'errors.network_title',
    messageKey: 'errors.network_msg',
    titleFallback: 'Network problem',
    messageFallback: 'Check your internet connection, then try again.',
  },
  provider_blocked: {
    titleKey: 'errors.provider_blocked_title',
    messageKey: 'errors.provider_blocked_msg',
    titleFallback: 'AI provider blocked this network',
    messageFallback:
      'Groq/Cloudflare rejected this connection (HTTP 403). Common with VPN exits — switch node, split-tunnel api.groq.com, or use an OpenAI-compatible provider in Settings.',
  },
  provider_config: {
    titleKey: 'errors.provider_config_title',
    messageKey: 'errors.provider_config_msg',
    titleFallback: 'Translation provider misconfigured',
    messageFallback:
      'Provider is set to OpenAI-compatible without a Base URL. Choose Groq under Settings → Translation (you do not need a custom supplier if you only use Groq).',
  },
  api_key: {
    titleKey: 'errors.api_key_title',
    messageKey: 'errors.api_key_msg',
    titleFallback: 'API key missing or invalid',
    messageFallback: 'Add or fix your key in Settings → API (BYO), then retry.',
  },
  rate_limit: {
    titleKey: 'errors.rate_limit_title',
    messageKey: 'errors.rate_limit_msg',
    titleFallback: 'Rate limited',
    messageFallback: 'Too many requests. Wait a moment, rotate keys, or switch provider.',
  },
  vad: {
    titleKey: 'errors.vad_title', messageKey: 'errors.vad_msg',
    titleFallback: 'No speech detected',
    messageFallback: 'Audio is arriving but Silero has not detected speech. Switch to energy detection and restart listening.',
  },
  drain_timeout: {
    titleKey: 'errors.drain_timeout_title', messageKey: 'errors.drain_timeout_msg',
    titleFallback: 'Some final subtitles are incomplete',
    messageFallback: 'Finishing timed out. Saved original text and recordings are retained. Check History before retrying.',
  },
  quota: {
    titleKey: 'errors.quota_title',
    messageKey: 'errors.quota_msg',
    titleFallback: 'Quota exhausted',
    messageFallback: 'Your API provider quota is exhausted. Check usage with your provider or choose another key in API settings.',
  },
  ollama: {
    titleKey: 'errors.ollama_title',
    messageKey: 'errors.ollama_msg',
    titleFallback: 'Local Ollama unavailable',
    messageFallback: 'Start Ollama locally, or switch MT engine to a cloud provider in Settings.',
  },
  audio_device: {
    titleKey: 'errors.audio_title',
    messageKey: 'errors.audio_msg',
    titleFallback: 'Audio device problem',
    messageFallback: 'Pick another device on the console, or check Windows privacy settings for mic/system audio.',
  },
  permission: {
    titleKey: 'errors.permission_title',
    messageKey: 'errors.permission_msg',
    titleFallback: 'Permission denied',
    messageFallback: 'Allow microphone / audio access for TranscribePro in system settings.',
  },
  model: {
    titleKey: 'errors.model_title',
    messageKey: 'errors.model_msg',
    titleFallback: 'Model error',
    messageFallback: 'The model failed to load or run. Check Settings and available memory.',
  },
  backlog: {
    titleKey: 'errors.backlog_title',
    messageKey: 'errors.backlog_msg',
    titleFallback: 'Processing overloaded',
    messageFallback: 'Speech came in too fast; one segment was skipped. This is usually temporary.',
  },
  recorder: {
    titleKey: 'errors.recorder_title',
    messageKey: 'errors.recorder_msg',
    titleFallback: 'Recording stopped',
    messageFallback: 'Could not write the recording. Check disk space and the recordings folder, then start a new session.',
  },
  unknown: {
    titleKey: 'errors.unknown_title',
    messageKey: 'errors.unknown_msg',
    titleFallback: 'Something went wrong',
    messageFallback: 'An unexpected error occurred. Retry, or check Settings / engine connection.',
  },
}

/** A completed subtitle proves ASR/MT recovered, but says nothing about TTS or storage. */
export function isRecoveredByTranslation(raw: string, code?: string | null): boolean {
  // A later successful subtitle proves the stream recovered from transient
  // provider failures even when the daemon returned a localized or generic
  // message that no longer contains "ASR"/"MT".
  if (code && ['api_key', 'network', 'provider_blocked', 'rate_limit', 'vad'].includes(code)) return true
  if (/\b(?:TTS|recorder|history|audio device|daemon|websocket)\b/i.test(raw)) return false
  // A later successful subtitle proves an unclassified pipeline error was
  // transient; keep explicit storage, audio, TTS, and connection failures.
  if (code === 'unknown') return true
  // Some older daemon payloads collapse a transient ASR failure to this
  // generic message; a later subtitle proves the stream recovered.
  if (/unknown error|something went wrong|发生未知错误|出了错/i.test(raw)) return true
  return /\b(?:ASR|MT|transcription|translation)\b/i.test(raw)
}

export function classifyError(raw: string, hintCode?: string | null): ClassifiedError {
  const text = (raw || '').trim()
  let code: ErrorCode = 'unknown'
  let actions: ErrorActionId[] = ['retry_start', 'open_settings', 'copy_diagnostics', 'dismiss']
  let settingsTab: SettingsTabHint | undefined

  if (hintCode && hintCode in META) {
    code = hintCode as ErrorCode
    const rule = RULES.find((r) => r.code === code)
    actions = rule?.actions || actions
    settingsTab = rule?.settingsTab
  } else if (hintCode && hintCode.startsWith('recorder_')) {
    // recorder_start_failed / recorder_write_failed / recorder_close_failed
    // all map to the toast-style 'recorder' bucket.
    code = 'recorder'
    actions = ['dismiss']
  } else {
    for (const rule of RULES) {
      if (rule.patterns.some((p) => p.test(text))) {
        code = rule.code
        actions = rule.actions
        settingsTab = rule.settingsTab
        break
      }
    }
  }

  const meta = META[code]
  return {
    code,
    titleKey: meta.titleKey,
    messageKey: meta.messageKey,
    titleFallback: meta.titleFallback,
    // Prefer human copy for known codes; keep raw only for unknown.
    messageFallback: code === 'unknown' ? (text || meta.messageFallback) : meta.messageFallback,
    actions,
    settingsTab,
  }
}
