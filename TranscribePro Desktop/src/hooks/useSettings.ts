/**
 * TranscribePro - Settings management hook
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { api } from '../api/client'
import type { AppSettings } from '../types'

/**
 * Pure-JS helper extracted from the hook so the buffer/replay logic is
 * unit-testable without React. Kept as a named export; the hook uses it
 * internally.
 */
export class SettingsPatchBuffer {
  private buffer: Partial<AppSettings> | null = null
  /** Returns true if the patch was buffered (i.e. caller is not ready yet). */
  stage(patch: Partial<AppSettings>, ready: boolean): boolean {
    if (ready) return false
    this.buffer = { ...(this.buffer || {}), ...patch }
    return true
  }
  /** Returns the buffered patch (if any) and clears the buffer. */
  drain(): Partial<AppSettings> | null {
    const pending = this.buffer
    this.buffer = null
    return pending
  }
  peek(): Partial<AppSettings> | null {
    return this.buffer
  }
}

export function useSettings() {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Holds any partial update that arrived before the initial load finished;
  // it will be replayed once `settings` is populated. This avoids the
  // previous behaviour where calling `update()` during first paint silently
  // dropped the change because `setSettings((prev) => prev ? ... : prev)`
  // short-circuited on the null initial state.
  const pendingPatchRef = useRef<SettingsPatchBuffer>(new SettingsPatchBuffer())

  const load = useCallback(async () => {
    try {
      setLoading(true)
      const data = await api.getSettings()
      setSettings(data)
      setError(null)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  const update = useCallback(
    async (partial: Partial<AppSettings>) => {
      // If the initial load hasn't completed yet, we can't safely merge the
      // patch into local state, and the backend request would race the load.
      // Capture the patch and re-run update once the load finishes so nothing
      // is silently dropped on slow first-paint.
      const ready = !loading && settings !== null
      const wasBuffered = pendingPatchRef.current.stage(partial, ready)
      if (wasBuffered) return
      try {
        await api.updateSettings(partial)
        setSettings((prev) => (prev ? { ...prev, ...partial } : prev))
      } catch (err: any) {
        setError(err?.message ?? 'settings update failed')
      }
    },
    [loading, settings]
  )

  // Replay any patches the caller asked for while we were still loading.
  useEffect(() => {
    if (!loading && settings !== null) {
      const pending = pendingPatchRef.current.drain()
      if (pending) void update(pending)
    }
  }, [loading, settings, update])

  useEffect(() => {
    load()
  }, [load])

  return { settings, loading, error, load, update }
}
