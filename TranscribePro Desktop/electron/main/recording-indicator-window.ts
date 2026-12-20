/**
 * TranscribePro - Background recording indicator pill window.
 *
 * Shows a compact, non-focusable, always-on-top pill when live capture is
 * active and the main window is minimized, hidden, or unfocused. Content
 * protection keeps the pill invisible during screen sharing.
 */

import { app, BrowserWindow, screen, type WebContents } from 'electron'
import fs from 'fs'
import path from 'path'
import type { RecordingIndicatorStatus } from '../../src/types'
import { logger } from './logger'
import { protectWindowNavigation } from './security'

interface IndicatorPosition {
  x?: number
  y?: number
}

const PILL_WIDTH = 224
const PILL_HEIGHT = 38

function stateFile(): string {
  return path.join(app.getPath('userData'), 'recording-indicator-state.json')
}

function loadSavedPosition(): IndicatorPosition {
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile(), 'utf-8'))
    if (parsed && typeof parsed === 'object') return parsed as IndicatorPosition
  } catch { /* ignore first run */ }
  return {}
}

function savePosition(pos: IndicatorPosition): void {
  try {
    fs.writeFileSync(stateFile(), JSON.stringify(pos, null, 2), 'utf-8')
  } catch (err) {
    logger.debug(`Failed to save recording indicator position: ${err}`)
  }
}

function pickInitialBounds(): Electron.Rectangle {
  const saved = loadSavedPosition()
  const { x, y } = saved
  const matchedDisplay = typeof x === 'number' && typeof y === 'number'
    ? screen.getAllDisplays().find(({ bounds }) => (
      x >= bounds.x && x < bounds.x + bounds.width && y >= bounds.y && y < bounds.y + bounds.height
    ))
    : undefined
  const area = (matchedDisplay ?? screen.getPrimaryDisplay()).workArea
  const defaultX = area.x + Math.round((area.width - PILL_WIDTH) / 2)
  const defaultY = area.y + Math.round((area.height - PILL_HEIGHT) / 2)
  const left = matchedDisplay && x != null ? x : defaultX
  const top = matchedDisplay && y != null ? y : defaultY
  return {
    x: Math.round(Math.max(area.x, Math.min(area.x + area.width - PILL_WIDTH, left))),
    y: Math.round(Math.max(area.y, Math.min(area.y + area.height - PILL_HEIGHT, top))),
    width: PILL_WIDTH,
    height: PILL_HEIGHT,
  }
}

export class RecordingIndicatorWindowManager {
  private win: BrowserWindow | null = null
  private readyToShow = false
  private saveTimer: NodeJS.Timeout | null = null
  private enabled = false
  private mainWindowBackgrounded = false
  private status: RecordingIndicatorStatus = {
    receiving: false,
    sending: false,
    startedAt: 0,
  }

  owns(sender: WebContents): boolean {
    return this.win !== null && !this.win.isDestroyed() && this.win.webContents === sender
  }

  setEnabled(enabled: boolean): void {
    const next = Boolean(enabled)
    if (this.enabled === next) return
    this.enabled = next
    this.syncVisibility()
  }

  setMainWindowBackgrounded(backgrounded: boolean): void {
    if (this.mainWindowBackgrounded === backgrounded) return
    this.mainWindowBackgrounded = backgrounded
    this.syncVisibility()
  }

  updateStatus(receiving: boolean, sending: boolean): void {
    const wasActive = this.status.receiving || this.status.sending
    const isActive = receiving || sending
    const startedAt = isActive
      ? (wasActive && this.status.startedAt > 0 ? this.status.startedAt : Date.now())
      : 0
    this.status = { receiving, sending, startedAt }
    this.syncVisibility()
    this.sendCurrentStatus()
  }

  sendCurrentStatus(): void {
    if (this.win && !this.win.isDestroyed() && !this.win.webContents.isLoading()) {
      this.win.webContents.send('recording-indicator-status', this.status)
    }
  }

  private persistPosition(): void {
    if (!this.win || this.win.isDestroyed()) return
    const bounds = this.win.getBounds()
    savePosition({ x: bounds.x, y: bounds.y })
    this.saveTimer = null
  }

  private ensureWindow(): void {
    if (this.win && !this.win.isDestroyed()) return
    const bounds = pickInitialBounds()
    this.readyToShow = false
    const win = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      alwaysOnTop: true,
      focusable: false,
      skipTaskbar: true,
      show: false,
      hasShadow: false,
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    this.win = win
    win.setBounds(bounds)
    win.setAlwaysOnTop(true, 'screen-saver')
    // Hide the indicator from screen-share / capture tools so meetings stay clean.
    win.setContentProtection(true)
    protectWindowNavigation(win)

    const devServerUrl = !app.isPackaged && process.env.VITE_DEV_SERVER_URL?.replace(/\/$/, '')
    const loadPromise = devServerUrl
      ? win.loadURL(`${devServerUrl}/#/recording-indicator`)
      : win.loadFile(path.join(__dirname, '../../../dist/index.html'), { hash: '/recording-indicator' })
    loadPromise.catch((err) => {
      logger.error(`Recording indicator load failed: ${err}`)
    })

    win.once('ready-to-show', () => {
      this.readyToShow = true
      this.syncVisibility()
      this.sendCurrentStatus()
    })

    const scheduleSave = () => {
      if (this.saveTimer) clearTimeout(this.saveTimer)
      this.saveTimer = setTimeout(() => this.persistPosition(), 400)
    }
    win.on('move', scheduleSave)
    win.on('close', () => {
      if (this.saveTimer) {
        clearTimeout(this.saveTimer)
        this.saveTimer = null
      }
      this.persistPosition()
    })
    win.on('closed', () => {
      this.win = null
      this.readyToShow = false
    })
  }

  private syncVisibility(): void {
    const active = this.status.receiving || this.status.sending
    const shouldShow = this.enabled && active && this.mainWindowBackgrounded
    if (shouldShow) {
      this.ensureWindow()
      if (this.win && !this.win.isDestroyed() && this.readyToShow) {
        this.win.setAlwaysOnTop(true, 'screen-saver')
        if (!this.win.isVisible()) this.win.showInactive()
      }
      return
    }
    if (this.win && !this.win.isDestroyed() && this.win.isVisible()) {
      this.win.hide()
    }
  }

  destroy(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    if (this.win && !this.win.isDestroyed()) {
      this.win.close()
    }
    this.win = null
    this.readyToShow = false
  }
}

export const recordingIndicatorWindowManager = new RecordingIndicatorWindowManager()
