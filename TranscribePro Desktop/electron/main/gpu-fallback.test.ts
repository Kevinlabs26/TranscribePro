import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  GPU_CRASH_WINDOW_MS,
  GPU_FALLBACK_MAX_MARKER_BYTES,
  GpuCrashBudget,
  RENDERER_RELOAD_COOLDOWN_MS,
  RENDERER_RELOAD_WINDOW_MS,
  RendererReloadBudget,
  persistGpuFallbackMarker,
  resolveGpuFallbackMarkerPath,
  shouldDisableHardwareAcceleration,
} from './gpu-fallback'

describe('gpu fallback and recovery budgets', () => {
  let profileDir: string

  beforeEach(() => {
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'transcribepro-gpu-test-'))
  })

  afterEach(() => {
    fs.rmSync(profileDir, { recursive: true, force: true })
  })

  it('keeps hardware acceleration enabled by default when no marker exists', () => {
    expect(shouldDisableHardwareAcceleration(profileDir, {})).toBe(false)
  })

  it('honors environment overrides over persisted fallback markers', () => {
    expect(
      shouldDisableHardwareAcceleration(profileDir, { TRANSCRIBEPRO_DISABLE_GPU: '1' }),
    ).toBe(true)

    persistGpuFallbackMarker(profileDir, 'crashed', 2)
    expect(shouldDisableHardwareAcceleration(profileDir, {})).toBe(true)
    expect(
      shouldDisableHardwareAcceleration(profileDir, { TRANSCRIBEPRO_FORCE_GPU: '1' }),
    ).toBe(false)
  })

  it('persists fallback marker and tolerates malformed JSON', () => {
    persistGpuFallbackMarker(profileDir, 'oom', 2, new Date('2026-12-10T10:00:00.000Z'))
    const markerPath = resolveGpuFallbackMarkerPath(profileDir)
    const savedPayload = JSON.parse(fs.readFileSync(markerPath, 'utf8'))

    expect(savedPayload).toEqual({
      disabled: true,
      reason: 'oom',
      crashCount: 2,
      updatedAt: '2026-12-10T10:00:00.000Z',
    })
    expect(shouldDisableHardwareAcceleration(profileDir, {})).toBe(true)

    fs.writeFileSync(markerPath, '{not-valid-json', 'utf8')
    expect(shouldDisableHardwareAcceleration(profileDir, {})).toBe(false)
  })

  it('enables GPU fallback only after 2 crashes within the 60s window', () => {
    const crashBudget = new GpuCrashBudget()
    expect(crashBudget.recordCrash(1_000)).toEqual({
      recentCrashCount: 1,
      shouldEnableFallback: false,
    })
    expect(crashBudget.recordCrash(1_000 + GPU_CRASH_WINDOW_MS + 1)).toEqual({
      recentCrashCount: 1,
      shouldEnableFallback: false,
    })
    expect(crashBudget.recordCrash(1_000 + GPU_CRASH_WINDOW_MS + 5_000)).toEqual({
      recentCrashCount: 2,
      shouldEnableFallback: true,
    })
  })

  it('enforces renderer reload cooldown and per-window attempt limit', () => {
    const reloadBudget = new RendererReloadBudget()

    expect(reloadBudget.canReload(1_000)).toBe(true)
    expect(reloadBudget.recordReload(1_000)).toBe(1)

    // Blocked inside cooldown
    expect(reloadBudget.canReload(1_000 + RENDERER_RELOAD_COOLDOWN_MS - 1)).toBe(false)

    // Allowed after cooldown (attempts 2 and 3)
    const secondTimeMs = 1_000 + RENDERER_RELOAD_COOLDOWN_MS
    expect(reloadBudget.canReload(secondTimeMs)).toBe(true)
    expect(reloadBudget.recordReload(secondTimeMs)).toBe(2)

    const thirdTimeMs = secondTimeMs + RENDERER_RELOAD_COOLDOWN_MS
    expect(reloadBudget.canReload(thirdTimeMs)).toBe(true)
    expect(reloadBudget.recordReload(thirdTimeMs)).toBe(3)

    // 4th attempt inside 60s window is blocked even after cooldown
    const fourthTimeMs = thirdTimeMs + RENDERER_RELOAD_COOLDOWN_MS
    expect(reloadBudget.canReload(fourthTimeMs)).toBe(false)

    // Allowed again once the 60s window expires
    expect(reloadBudget.canReload(thirdTimeMs + RENDERER_RELOAD_WINDOW_MS + 1)).toBe(true)
  })

  it('ignores oversized fallback marker files above the size cap', () => {
    const markerPath = resolveGpuFallbackMarkerPath(profileDir)
    const padding = ' '.repeat(GPU_FALLBACK_MAX_MARKER_BYTES + 64)
    fs.writeFileSync(markerPath, `{"disabled":true}${padding}`, 'utf8')
    expect(shouldDisableHardwareAcceleration(profileDir, {})).toBe(false)
  })
})
