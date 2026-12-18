// Helpers for persistent audio device resolution across OS device index changes.

export interface DeviceOption {
  val: string
  label: string
}

const PLACEHOLDER_DEVICE_IDS = new Set([
  'system:default',
  'mic:default',
  'default',
  'system',
  'vb-cable',
])

const LEADING_ICON_PREFIX_RE = /^[\s\u{1F300}-\u{1FAFF}\u2600-\u27BF\uFE0F]+/gu

export function isPlaceholderDeviceId(deviceId: string | undefined): boolean {
  if (!deviceId) return true
  return PLACEHOLDER_DEVICE_IDS.has(deviceId) || deviceId.startsWith('app:')
}

export function stripDeviceIconPrefix(rawLabel: string): string {
  return rawLabel.replace(LEADING_ICON_PREFIX_RE, '').replace(/\s+/g, ' ').trim()
}

export function normalizeDeviceName(rawLabel: string): string {
  return stripDeviceIconPrefix(rawLabel).toLowerCase()
}

// Extract clean device name for persistence; returns empty string for virtual defaults.
export function extractDeviceDisplayName(options: DeviceOption[], deviceId: string): string {
  if (isPlaceholderDeviceId(deviceId)) return ''
  const matchedOption = options.find((opt) => opt.val === deviceId)
  if (!matchedOption) return ''
  return stripDeviceIconPrefix(matchedOption.label)
}

export interface ResolvedDeviceResult {
  val: string
  remapped: boolean
}

// Resolve a saved device ID/name against current device options:
// 1) Exact ID match, 2) Normalized display-name remap (Windows index drift), 3) Fallback.
export function resolvePersistedDevice(
  savedId: string | undefined,
  savedName: string | undefined,
  options: DeviceOption[],
  fallbackVal: string,
): ResolvedDeviceResult {
  const safeFallback = options.some((opt) => opt.val === fallbackVal)
    ? fallbackVal
    : (options[0]?.val || fallbackVal)

  if (options.length === 0) {
    return { val: savedId || fallbackVal, remapped: false }
  }

  if (savedId && options.some((opt) => opt.val === savedId)) {
    return { val: savedId, remapped: false }
  }

  const normalizedSavedName = savedName ? normalizeDeviceName(savedName) : ''
  if (normalizedSavedName) {
    const matchedByName = options.find(
      (opt) => !isPlaceholderDeviceId(opt.val) && normalizeDeviceName(opt.label) === normalizedSavedName,
    )
    if (matchedByName) {
      return { val: matchedByName.val, remapped: matchedByName.val !== savedId }
    }
  }

  return { val: safeFallback, remapped: Boolean(savedId && savedId !== safeFallback) }
}
