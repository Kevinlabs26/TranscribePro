export interface ReceiveLoopbackWarningInput {
  macAudio: boolean
  receiveTtsEnabled: boolean
  selectedDevice: string
  selectedProcess: string
}

export interface SelectOption {
  label: string
  val: string
}

/** Warn on Windows when receive playback runs alongside all-apps loopback capture. */
export function shouldWarnReceiveLoopback({
  macAudio,
  receiveTtsEnabled,
  selectedDevice,
  selectedProcess,
}: ReceiveLoopbackWarningInput): boolean {
  if (macAudio || !receiveTtsEnabled) return false
  if (selectedProcess) return false
  return selectedDevice === 'system:default'
}

/** Build dropdown options for physical headphones/speakers used by receive playback. */
export function buildReceiveOutputOptions(
  devices: { id: string; name: string }[],
  defaultSpeakerLabel: string,
): SelectOption[] {
  const options: SelectOption[] = [{ label: defaultSpeakerLabel, val: 'system' }]
  for (const device of devices) {
    if (device.id !== 'system' && device.id !== 'default') {
      options.push({ label: device.name, val: device.id })
    }
  }
  return options
}
