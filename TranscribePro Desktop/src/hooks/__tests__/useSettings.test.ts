/**
 * Regression test for the useSettings pending-patch buffer.
 *
 * Before the fix, calling `update()` while the initial GET /api/settings was
 * still in flight caused `setSettings((prev) => prev ? ... : prev)` to
 * short-circuit on the null initial state, silently dropping the change.
 * The fix buffers the patch in a SettingsPatchBuffer and replays it once
 * `loading` is false and `settings` is populated.
 *
 * We test the extracted `SettingsPatchBuffer` class directly so this works
 * under the plain Node test environment without React.
 */

import { describe, it, expect } from 'vitest'
import { SettingsPatchBuffer } from '../useSettings'

describe('SettingsPatchBuffer', () => {
  it('returns false (no buffering) when caller is ready', () => {
    const buf = new SettingsPatchBuffer()
    expect(buf.stage({ theme: 'dark' }, true)).toBe(false)
    expect(buf.peek()).toBeNull()
  })

  it('returns true and stores the patch when caller is not ready', () => {
    const buf = new SettingsPatchBuffer()
    expect(buf.stage({ theme: 'dark' }, false)).toBe(true)
    expect(buf.peek()).toEqual({ theme: 'dark' })
  })

  it('merges multiple staged patches in arrival order (last-write-wins)', () => {
    const buf = new SettingsPatchBuffer()
    buf.stage({ theme: 'dark' }, false)
    buf.stage({ fontSize: 18 }, false)
    buf.stage({ theme: 'high-contrast' }, false)
    expect(buf.peek()).toEqual({ theme: 'high-contrast', fontSize: 18 })
  })

  it('drain returns the patch and clears the buffer', () => {
    const buf = new SettingsPatchBuffer()
    buf.stage({ theme: 'dark' }, false)
    expect(buf.drain()).toEqual({ theme: 'dark' })
    expect(buf.peek()).toBeNull()
    // A second drain returns null.
    expect(buf.drain()).toBeNull()
  })

  it('realistic scenario: stage during "loading", drain when ready', () => {
    // Simulates what the hook does on first paint.
    const buf = new SettingsPatchBuffer()
    const apiCalls: Array<Record<string, unknown>> = []

    // Caller fires 2 updates while loading.
    const stage1 = buf.stage({ theme: 'dark' }, false)
    const stage2 = buf.stage({ fontSize: 20 }, false)
    expect(stage1).toBe(true)
    expect(stage2).toBe(true)
    expect(apiCalls).toHaveLength(0)

    // Load finishes; the hook drains and forwards the merged patch.
    const pending = buf.drain()
    expect(pending).toEqual({ theme: 'dark', fontSize: 20 })
    if (pending) apiCalls.push(pending)

    // Subsequent updates go straight through.
    const stage3 = buf.stage({ language: 'fr' }, true)
    expect(stage3).toBe(false)
    apiCalls.push({ language: 'fr' })

    expect(apiCalls).toEqual([
      { theme: 'dark', fontSize: 20 },
      { language: 'fr' },
    ])
  })
})
