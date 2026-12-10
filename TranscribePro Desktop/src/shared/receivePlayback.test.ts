import { describe, expect, it } from 'vitest'
import { buildReceiveOutputOptions, shouldWarnReceiveLoopback } from './receivePlayback'

describe('receivePlayback helpers', () => {
  it('warns only on Windows when receive playback runs alongside all-apps capture', () => {
    expect(shouldWarnReceiveLoopback({
      macAudio: false,
      receiveTtsEnabled: true,
      selectedDevice: 'system:default',
      selectedProcess: '',
    })).toBe(true)

    expect(shouldWarnReceiveLoopback({
      macAudio: false,
      receiveTtsEnabled: true,
      selectedDevice: 'system:default',
      selectedProcess: '1234',
    })).toBe(false)

    expect(shouldWarnReceiveLoopback({
      macAudio: false,
      receiveTtsEnabled: true,
      selectedDevice: 'mic:0',
      selectedProcess: '',
    })).toBe(false)

    expect(shouldWarnReceiveLoopback({
      macAudio: true,
      receiveTtsEnabled: true,
      selectedDevice: 'system:default',
      selectedProcess: '',
    })).toBe(false)

    expect(shouldWarnReceiveLoopback({
      macAudio: false,
      receiveTtsEnabled: false,
      selectedDevice: 'system:default',
      selectedProcess: '',
    })).toBe(false)
  })

  it('builds physical headset options prefixed with default speaker', () => {
    const options = buildReceiveOutputOptions(
      [
        { id: 'system', name: 'Ignored' },
        { id: '2', name: 'Headphones (USB Audio)' },
      ],
      'Default headset',
    )
    expect(options).toEqual([
      { label: 'Default headset', val: 'system' },
      { label: 'Headphones (USB Audio)', val: '2' },
    ])
  })
})
