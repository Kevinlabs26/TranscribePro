import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  broadcastAndSaveSubtitleDisplay,
  getSubtitleDisplayRevision,
  resetSubtitleDisplaySyncForTest,
  shouldApplySubtitleEvent,
  type SubtitleDisplayPatch,
} from './subtitleDisplaySync'

describe('subtitleDisplaySync', () => {
  const originalWindow = globalThis.window
  const originalCustomEvent = globalThis.CustomEvent

  beforeEach(() => {
    vi.useFakeTimers()
    resetSubtitleDisplaySyncForTest()
    const target = new EventTarget()
    ;(globalThis as { window: unknown }).window = {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
    }
    if (typeof CustomEvent === 'undefined') {
      ;(globalThis as { CustomEvent: unknown }).CustomEvent = class<T> extends Event {
        detail: T
        constructor(type: string, init?: { detail?: T }) {
          super(type)
          this.detail = init?.detail as T
        }
      }
    }
  })

  afterEach(() => {
    resetSubtitleDisplaySyncForTest()
    vi.useRealTimers()
    ;(globalThis as { window: unknown }).window = originalWindow
    ;(globalThis as { CustomEvent: unknown }).CustomEvent = originalCustomEvent
  })

  it('broadcasts synchronous monotonic updates to split panels and coalesces rapid persistence', async () => {
    const leftHistory: number[] = []
    const rightHistory: number[] = []
    let leftRev = getSubtitleDisplayRevision()
    let rightRev = getSubtitleDisplayRevision()

    const attachPanel = (history: number[], getRev: () => number, setRev: (next: number) => void) => {
      const listener = (event: Event) => {
        const detail = (event as CustomEvent<Record<string, unknown>>).detail
        const decision = shouldApplySubtitleEvent(detail, getRev())
        setRev(decision.nextRev)
        if (decision.apply && typeof detail?.subtitle_panel_font_size === 'number') {
          history.push(detail.subtitle_panel_font_size)
        }
      }
      window.addEventListener('subtitle-settings-change', listener)
      return () => window.removeEventListener('subtitle-settings-change', listener)
    }

    const detachLeft = attachPanel(leftHistory, () => leftRev, (rev) => { leftRev = rev })
    const detachRight = attachPanel(rightHistory, () => rightRev, (rev) => { rightRev = rev })

    const savedPayloads: SubtitleDisplayPatch[] = []
    const persist = vi.fn(async (merged: SubtitleDisplayPatch) => {
      await Promise.resolve()
      savedPayloads.push(merged)
    })

    broadcastAndSaveSubtitleDisplay({ subtitle_panel_font_size: 12 }, persist, undefined, 180)
    broadcastAndSaveSubtitleDisplay({ subtitle_panel_font_size: 13 }, persist, undefined, 180)
    broadcastAndSaveSubtitleDisplay({ subtitle_panel_font_size: 14 }, persist, undefined, 180)

    expect(leftHistory).toEqual([12, 13, 14])
    expect(rightHistory).toEqual([12, 13, 14])
    expect(persist).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(180)
    expect(persist).toHaveBeenCalledTimes(1)
    expect(savedPayloads).toEqual([{ subtitle_panel_font_size: 14 }])

    // Late or out-of-order lower revision events never bounce either panel back.
    expect(shouldApplySubtitleEvent({ subtitle_panel_font_size: 12, __rev: 1 }, leftRev).apply).toBe(false)
    expect(leftHistory).toEqual([12, 13, 14])
    expect(rightHistory).toEqual([12, 13, 14])

    detachLeft()
    detachRight()
  })

  it('tracks external settings-page changes and detects stale initial getSettings fetches', () => {
    const fetchStartRev = getSubtitleDisplayRevision()
    const decision = shouldApplySubtitleEvent({ subtitle_panel_font_size: 18 }, 0)
    expect(decision.apply).toBe(true)
    expect(decision.nextRev).toBeGreaterThan(fetchStartRev)
    expect(getSubtitleDisplayRevision()).not.toBe(fetchStartRev)
  })
})
