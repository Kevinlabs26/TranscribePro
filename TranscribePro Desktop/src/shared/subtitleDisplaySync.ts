export interface SubtitleDisplayPatch {
  subtitle_panel_font_size?: number
  subtitle_color?: string
  subtitle_mode?: string
}

let currentRevision = 0
let pendingPatch: SubtitleDisplayPatch = {}
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let activeFlush: Promise<void> | null = null

export function getSubtitleDisplayRevision(): number {
  return currentRevision
}

export function bumpSubtitleDisplayRevision(): number {
  currentRevision += 1
  return currentRevision
}

function flushQueuedSubtitlePatch(
  persist: (merged: SubtitleDisplayPatch) => Promise<unknown>,
  onError?: (err: unknown) => void,
): Promise<void> {
  if (activeFlush) return activeFlush

  activeFlush = (async () => {
    while (Object.keys(pendingPatch).length > 0) {
      const snapshot = pendingPatch
      pendingPatch = {}
      try {
        await persist(snapshot)
      } catch (err) {
        onError?.(err)
      }
    }
  })().finally(() => {
    activeFlush = null
  })

  return activeFlush
}

/**
 * Synchronously broadcasts display updates across split-view panels with a monotonic revision,
 * while coalescing and serializing backend persistence so slow responses cannot revert newer clicks.
 */
export function broadcastAndSaveSubtitleDisplay(
  patch: SubtitleDisplayPatch,
  persist: (merged: SubtitleDisplayPatch) => Promise<unknown>,
  onError?: (err: unknown) => void,
  debounceMs = 180,
): number {
  const revision = bumpSubtitleDisplayRevision()
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('subtitle-settings-change', { detail: { ...patch, __rev: revision } }))
  }

  pendingPatch = { ...pendingPatch, ...patch }
  if (debounceTimer !== null) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    void flushQueuedSubtitlePatch(persist, onError)
  }, Math.max(0, debounceMs))

  return revision
}

/** Guards event listeners against stale or out-of-order subtitle setting broadcasts. */
export function shouldApplySubtitleEvent(
  detail: Record<string, unknown> | undefined,
  lastAppliedRevision: number,
): { apply: boolean; nextRev: number } {
  const incomingRev = detail?.__rev
  if (typeof incomingRev === 'number') {
    if (incomingRev < lastAppliedRevision) {
      return { apply: false, nextRev: lastAppliedRevision }
    }
    return { apply: true, nextRev: incomingRev }
  }
  return { apply: true, nextRev: bumpSubtitleDisplayRevision() }
}

/** Resets module-level sync state between Vitest cases. */
export function resetSubtitleDisplaySyncForTest(): void {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  pendingPatch = {}
  activeFlush = null
  currentRevision = 0
}
