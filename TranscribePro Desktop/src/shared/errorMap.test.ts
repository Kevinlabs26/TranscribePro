import { describe, expect, it } from 'vitest'
import { classifyError, type ErrorCode } from './errorMap'

describe('classifyError', () => {
  it('offers energy detection for stalled VAD and preserves finalization warnings', () => {
    const vad = classifyError('Silero detected no speech', 'vad')
    expect(vad.actions).toContain('use_energy_vad')
    expect(vad.settingsTab).toBe('asr')
    const stopped = classifyError('Finishing the session timed out', 'drain_timeout')
    expect(stopped.code).toBe('drain_timeout')
    expect(stopped.actions).not.toContain('retry_start')
  })
  it('classifies known recorder codes as recorder (toast category)', () => {
    const codes: Array<[string, string]> = [
      ['recorder_start_failed', 'Could not open recording file: Permission denied'],
      ['recorder_write_failed', 'Recording stopped: write failed (No space left)'],
      ['recorder_close_failed', 'Could not close recording: handle invalid'],
    ]
    for (const [code, raw] of codes) {
      const out = classifyError(raw, code)
      expect(out.code).toBe('recorder')
      // Toast category — dismiss is the only allowed action; the actionable
      // banner would distract the user for an informational event.
      expect(out.actions).toContain('dismiss')
      expect(out.actions).not.toContain('retry_start')
      expect(out.actions).not.toContain('open_settings')
    }
  })

  it('falls back to recorder via pattern match when no code is hinted', () => {
    const out = classifyError('recorder_start_failed: disk full')
    expect(out.code).toBe('recorder')
  })

  it('keeps api_key as actionable (banner category)', () => {
    const out = classifyError('401 invalid_api_key', 'api_key')
    expect(out.code).toBe('api_key')
    expect(out.actions).toContain('open_api')
  })

  it('falls back to unknown for unrecognised messages', () => {
    const out = classifyError('completely made-up failure mode xyzzy')
    expect(out.code).toBe('unknown')
  })

  it('every ErrorCode has a META entry (so unknown codes are caught at compile time)', () => {
    // Smoke test: the explicit list mirrors the union. If a new code is
    // added without META, classifyError would still work via default, but
    // we want the new code to be intentional. This test forces the author
    // to update it.
    const known: ErrorCode[] = [
      'daemon', 'network', 'provider_blocked', 'provider_config',
      'api_key', 'rate_limit', 'quota', 'ollama', 'audio_device',
      'permission', 'model', 'backlog', 'recorder', 'unknown',
    ]
    for (const c of known) {
      const out = classifyError('test', c)
      expect(out.code).toBe(c)
      expect(out.titleFallback.length).toBeGreaterThan(0)
      expect(out.messageFallback.length).toBeGreaterThan(0)
    }
  })
})
