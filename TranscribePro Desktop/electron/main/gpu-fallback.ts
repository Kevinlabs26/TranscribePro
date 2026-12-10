/**
 * Pure Node helpers for GPU fallback persistence and crash/reload budgets.
 */

import fs from 'node:fs'
import path from 'node:path'

export const GPU_FALLBACK_MARKER_FILENAME = 'gpu-fallback.json'
export const GPU_FALLBACK_MAX_MARKER_BYTES = 16_384
export const GPU_CRASH_WINDOW_MS = 60_000
export const GPU_CRASH_THRESHOLD = 2
export const RENDERER_RELOAD_WINDOW_MS = 60_000
export const RENDERER_RELOAD_MAX_ATTEMPTS = 3
export const RENDERER_RELOAD_COOLDOWN_MS = 1_500

export interface GpuFallbackMarker {
  disabled: boolean
  reason: string
  crashCount: number
  updatedAt: string
}

export interface GpuCrashRecordOutcome {
  recentCrashCount: number
  shouldEnableFallback: boolean
}

export function resolveGpuFallbackMarkerPath(profileDir: string): string {
  return path.join(profileDir, GPU_FALLBACK_MARKER_FILENAME)
}

export function shouldDisableHardwareAcceleration(
  profileDir: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if ((env.TRANSCRIBEPRO_FORCE_GPU || '').trim() === '1') {
    return false
  }
  if ((env.TRANSCRIBEPRO_DISABLE_GPU || '').trim() === '1') {
    return true
  }

  const markerPath = resolveGpuFallbackMarkerPath(profileDir)
  try {
    const markerStat = fs.lstatSync(markerPath)
    if (
      markerStat.isSymbolicLink()
      || !markerStat.isFile()
      || markerStat.size > GPU_FALLBACK_MAX_MARKER_BYTES
    ) {
      return false
    }
    const rawContent = fs.readFileSync(markerPath, 'utf8')
    const parsedMarker = JSON.parse(rawContent) as Partial<GpuFallbackMarker> | null
    return parsedMarker?.disabled === true
  } catch {
    // Missing or corrupted marker defaults to hardware acceleration enabled.
    return false
  }
}

export function persistGpuFallbackMarker(
  profileDir: string,
  reason: string,
  crashCount: number,
  now: Date = new Date(),
): void {
  fs.mkdirSync(profileDir, { recursive: true })
  const markerPath = resolveGpuFallbackMarkerPath(profileDir)
  try {
    const existingStat = fs.lstatSync(markerPath)
    if (existingStat.isSymbolicLink() || !existingStat.isFile()) {
      throw new Error('Refusing to overwrite non-regular GPU fallback marker')
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      throw err
    }
  }
  const stagingPath = `${markerPath}.${process.pid}.tmp`
  const markerPayload: GpuFallbackMarker = {
    disabled: true,
    reason,
    crashCount,
    updatedAt: now.toISOString(),
  }
  const serializedMarker = `${JSON.stringify(markerPayload, null, 2)}\n`

  try {
    fs.writeFileSync(stagingPath, serializedMarker, 'utf8')
    fs.renameSync(stagingPath, markerPath)
  } catch {
    // Clean up failed staging file and fall back to direct write if rename fails.
    try {
      if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath)
    } catch {
      /* ignore */
    }
    fs.writeFileSync(markerPath, serializedMarker, 'utf8')
  }
}

function pruneExpiredTimestamps(timestamps: number[], windowMs: number, nowMs: number): number[] {
  const cutoffMs = nowMs - windowMs
  return timestamps.filter((recordedMs) => recordedMs >= cutoffMs && recordedMs <= nowMs)
}

export class GpuCrashBudget {
  private recentCrashTimestamps: number[] = []

  recordCrash(nowMs: number = Date.now()): GpuCrashRecordOutcome {
    const activeTimestamps = pruneExpiredTimestamps(
      this.recentCrashTimestamps,
      GPU_CRASH_WINDOW_MS,
      nowMs,
    )
    activeTimestamps.push(nowMs)
    this.recentCrashTimestamps = activeTimestamps
    const recentCrashCount = activeTimestamps.length
    return {
      recentCrashCount,
      shouldEnableFallback: recentCrashCount >= GPU_CRASH_THRESHOLD,
    }
  }
}

export class RendererReloadBudget {
  private recentReloadTimestamps: number[] = []

  canReload(nowMs: number = Date.now()): boolean {
    const activeTimestamps = pruneExpiredTimestamps(
      this.recentReloadTimestamps,
      RENDERER_RELOAD_WINDOW_MS,
      nowMs,
    )
    this.recentReloadTimestamps = activeTimestamps
    if (activeTimestamps.length >= RENDERER_RELOAD_MAX_ATTEMPTS) {
      return false
    }
    const lastReloadMs = activeTimestamps[activeTimestamps.length - 1]
    if (lastReloadMs !== undefined && nowMs - lastReloadMs < RENDERER_RELOAD_COOLDOWN_MS) {
      return false
    }
    return true
  }

  recordReload(nowMs: number = Date.now()): number {
    const activeTimestamps = pruneExpiredTimestamps(
      this.recentReloadTimestamps,
      RENDERER_RELOAD_WINDOW_MS,
      nowMs,
    )
    activeTimestamps.push(nowMs)
    this.recentReloadTimestamps = activeTimestamps
    return activeTimestamps.length
  }
}
