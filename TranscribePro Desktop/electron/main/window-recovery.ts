/**
 * Electron main-process window recovery, wake repaint, and GPU fallback wiring.
 */

import {
  app,
  BrowserWindow,
  powerMonitor,
  type Details,
  type RenderProcessGoneDetails,
} from 'electron'
import { logger } from './logger'
import {
  GpuCrashBudget,
  RendererReloadBudget,
  persistGpuFallbackMarker,
  shouldDisableHardwareAcceleration,
} from './gpu-fallback'

const REPAINT_RETRY_DELAY_MS = 150
const RESTORE_REPAINT_DELAY_MS = 100
const GPU_RECOVERY_FOLLOWUP_DELAY_MS = 800
const RENDERER_GONE_RELOAD_DELAY_MS = 400
const LOAD_FAILED_RELOAD_DELAY_MS = 600
const ERR_ABORTED_CODE = -3

export function applyStartupGpuFallback(profileDir: string): boolean {
  if (!shouldDisableHardwareAcceleration(profileDir)) {
    return false
  }
  app.disableHardwareAcceleration()
  logger.warn('Hardware acceleration disabled via GPU fallback marker or environment override')
  return true
}

function invalidateWindowIfVisible(windowItem: BrowserWindow): void {
  if (windowItem.isDestroyed() || windowItem.isMinimized() || !windowItem.isVisible()) {
    return
  }
  windowItem.webContents.invalidate()
}

export function repaintVisibleWindows(triggerReason: string): void {
  const openWindows = BrowserWindow.getAllWindows()
  let invalidatedCount = 0

  for (const windowItem of openWindows) {
    if (windowItem.isDestroyed() || windowItem.isMinimized()) {
      continue
    }
    windowItem.webContents.invalidate()
    invalidatedCount += 1
  }

  if (invalidatedCount === 0) {
    return
  }

  logger.info(`Triggered window repaint (${triggerReason}) for ${invalidatedCount} window(s)`)
  // Retry briefly after DWM surface re-creation settles on Windows wake/unlock/GPU restart.
  setTimeout(() => {
    for (const windowItem of BrowserWindow.getAllWindows()) {
      invalidateWindowIfVisible(windowItem)
    }
  }, REPAINT_RETRY_DELAY_MS)
}

function attachWindowVisibilityHandlers(targetWindow: BrowserWindow): void {
  targetWindow.on('unresponsive', () => {
    logger.warn('Main window became unresponsive; invalidating compositor surface')
    if (!targetWindow.isDestroyed()) {
      targetWindow.webContents.invalidate()
    }
  })

  targetWindow.on('responsive', () => {
    logger.info('Main window became responsive again; invalidating surface')
    if (!targetWindow.isDestroyed()) {
      targetWindow.webContents.invalidate()
    }
  })

  targetWindow.on('restore', () => {
    if (targetWindow.isDestroyed()) return
    targetWindow.webContents.invalidate()
    setTimeout(() => {
      invalidateWindowIfVisible(targetWindow)
    }, RESTORE_REPAINT_DELAY_MS)
  })

  targetWindow.on('show', () => {
    if (!targetWindow.isDestroyed()) {
      targetWindow.webContents.invalidate()
    }
  })
}

export function attachMainWindowRecovery(
  targetWindow: BrowserWindow,
  reloadMainWindow: () => void,
): void {
  const reloadBudget = new RendererReloadBudget()

  const scheduleGuardedReload = (triggerLabel: string, delayMs: number): void => {
    if (!reloadBudget.canReload()) {
      logger.error(`Automatic main window reload budget exhausted (${triggerLabel})`)
      return
    }
    const attemptNumber = reloadBudget.recordReload()
    logger.warn(`Scheduling guarded main window reload #${attemptNumber} (${triggerLabel})`)
    setTimeout(() => {
      if (!targetWindow.isDestroyed()) {
        reloadMainWindow()
      }
    }, delayMs)
  }

  targetWindow.webContents.on(
    'render-process-gone',
    (_event, details: RenderProcessGoneDetails) => {
      logger.error(
        `Main window render process gone: reason=${details.reason}, exitCode=${details.exitCode}`,
      )
      if (details.reason === 'clean-exit') return
      scheduleGuardedReload(`render-process-gone:${details.reason}`, RENDERER_GONE_RELOAD_DELAY_MS)
    },
  )

  targetWindow.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedUrl, isMainFrame) => {
      if (!isMainFrame || errorCode === ERR_ABORTED_CODE) return
      logger.error(
        `Main window failed to load (${errorCode} ${errorDescription}): ${validatedUrl}`,
      )
      scheduleGuardedReload(`did-fail-load:${errorCode}`, LOAD_FAILED_RELOAD_DELAY_MS)
    },
  )

  attachWindowVisibilityHandlers(targetWindow)
}

function scheduleGpuRecoveryFollowup(
  getMainWindow: () => BrowserWindow | null,
  reloadMainWindow: () => void,
): void {
  setTimeout(() => {
    const currentMainWindow = getMainWindow()
    if (!currentMainWindow || currentMainWindow.isDestroyed()) {
      return
    }
    if (currentMainWindow.webContents.isCrashed()) {
      logger.warn('Main webContents crashed alongside GPU process; reloading main window')
      reloadMainWindow()
    } else if (!currentMainWindow.isMinimized()) {
      currentMainWindow.webContents.invalidate()
    }
  }, GPU_RECOVERY_FOLLOWUP_DELAY_MS)
}

export function attachAppDisplayRecovery(
  profileDir: string,
  getMainWindow: () => BrowserWindow | null,
  reloadMainWindow: () => void,
): () => void {
  const gpuCrashBudget = new GpuCrashBudget()

  const handleChildProcessGone = (_event: Electron.Event, details: Details): void => {
    if (details.reason === 'clean-exit') return
    logger.error(
      `Child process gone: type=${details.type}, reason=${details.reason}, exitCode=${details.exitCode}`,
    )
    if (details.type !== 'GPU') return

    const crashOutcome = gpuCrashBudget.recordCrash()
    if (crashOutcome.shouldEnableFallback) {
      try {
        persistGpuFallbackMarker(profileDir, details.reason, crashOutcome.recentCrashCount)
        logger.warn(
          `Persisted software-rendering fallback marker after ${crashOutcome.recentCrashCount} GPU crashes`,
        )
      } catch (markerError) {
        logger.warn(`Failed to persist GPU fallback marker: ${markerError}`)
      }
    }

    repaintVisibleWindows('gpu-crash')
    scheduleGpuRecoveryFollowup(getMainWindow, reloadMainWindow)
  }

  const handlePowerResume = (): void => {
    logger.info('System power resume detected; repainting visible windows')
    repaintVisibleWindows('power-resume')
  }

  const handleScreenUnlock = (): void => {
    logger.info('Screen unlock detected; repainting visible windows')
    repaintVisibleWindows('screen-unlock')
  }

  app.on('child-process-gone', handleChildProcessGone)
  powerMonitor.on('resume', handlePowerResume)
  powerMonitor.on('unlock-screen', handleScreenUnlock)

  return () => {
    app.off('child-process-gone', handleChildProcessGone)
    powerMonitor.off('resume', handlePowerResume)
    powerMonitor.off('unlock-screen', handleScreenUnlock)
  }
}
