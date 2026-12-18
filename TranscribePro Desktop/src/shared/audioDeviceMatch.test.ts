import { describe, expect, it } from 'vitest'
import {
  extractDeviceDisplayName,
  normalizeDeviceName,
  resolvePersistedDevice,
  type DeviceOption,
} from './audioDeviceMatch'

const SAMPLE_RECEIVE_DEVICES: DeviceOption[] = [
  { val: 'system:default', label: '🖥 System Audio (Default Output)' },
  { val: 'system:4', label: '🖥 Speakers (Realtek High Definition Audio)' },
  { val: 'mic:7', label: '🎤 Headset Microphone (Jabra EVOLVE)' },
]

describe('audioDeviceMatch', () => {
  it('normalizes device labels by stripping leading emoji icons and extra spaces', () => {
    expect(normalizeDeviceName('🖥   Speakers (Realtek)  ')).toBe('speakers (realtek)')
    expect(normalizeDeviceName('🎤 Headset   Mic')).toBe('headset mic')
  })

  it('excludes placeholders and app captures when extracting display names', () => {
    expect(extractDeviceDisplayName(SAMPLE_RECEIVE_DEVICES, 'system:default')).toBe('')
    expect(extractDeviceDisplayName(SAMPLE_RECEIVE_DEVICES, 'mic:default')).toBe('')
    expect(extractDeviceDisplayName(SAMPLE_RECEIVE_DEVICES, 'default')).toBe('')
    expect(extractDeviceDisplayName(SAMPLE_RECEIVE_DEVICES, 'system')).toBe('')
    expect(extractDeviceDisplayName(SAMPLE_RECEIVE_DEVICES, 'vb-cable')).toBe('')
    expect(extractDeviceDisplayName(SAMPLE_RECEIVE_DEVICES, 'app:1234')).toBe('')
    expect(extractDeviceDisplayName(SAMPLE_RECEIVE_DEVICES, 'system:4')).toBe(
      'Speakers (Realtek High Definition Audio)',
    )
    expect(extractDeviceDisplayName(SAMPLE_RECEIVE_DEVICES, 'mic:7')).toBe(
      'Headset Microphone (Jabra EVOLVE)',
    )
  })

  it('keeps exact ID when device index is unchanged', () => {
    const resolved = resolvePersistedDevice(
      'system:4',
      'Speakers (Realtek High Definition Audio)',
      SAMPLE_RECEIVE_DEVICES,
      'system:default',
    )
    expect(resolved).toEqual({ val: 'system:4', remapped: false })
  })

  it('remaps device ID by normalized name after Windows index drift', () => {
    const driftedDevices: DeviceOption[] = [
      { val: 'system:default', label: '🖥 System Audio (Default Output)' },
      { val: 'system:9', label: '🖥 Speakers (Realtek High Definition Audio)' },
      { val: 'mic:11', label: '🎤 Headset Microphone (Jabra EVOLVE)' },
    ]
    const resolved = resolvePersistedDevice(
      'mic:7',
      'Headset Microphone (Jabra EVOLVE)',
      driftedDevices,
      'system:default',
    )
    expect(resolved).toEqual({ val: 'mic:11', remapped: true })
  })

  it('falls back to default computer output when previously selected device is unplugged', () => {
    const resolved = resolvePersistedDevice(
      'system:99',
      'USB DAC Audio',
      SAMPLE_RECEIVE_DEVICES,
      'system:default',
    )
    expect(resolved).toEqual({ val: 'system:default', remapped: true })
  })
})
