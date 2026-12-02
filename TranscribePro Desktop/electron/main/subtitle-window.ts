/**
 * TranscribePro - Floating subtitle window
 *
 * Standalone always-on-top transparent overlay for real-time subtitles
 * Supports: drag, transparent, fade animations, font size
 *
 * Position + size are persisted to a small JSON file under the OS userData
 * dir (separate from the main settings.json so the window geometry
 * survives even if the user resets their settings).
 */

import { BrowserWindow, screen, app, type WebContents } from 'electron'
import path from 'path'
import fs from 'fs'
import { logger } from './logger'
import { DAEMON_TOKEN } from './daemon'
import { protectWindowNavigation } from './security'
import type { Direction, FloatingSubtitle, FloatingSubtitles } from '../../src/types'

/** Vite dev server port (set by tryStartVite in index.ts) */
export let DEV_SERVER_PORT = 5175

export function setDevServerPort(port: number): void {
  DEV_SERVER_PORT = port
  logger.debug(`SubtitleWindow dev port updated to ${port}`)
}

interface FloatingWindowState {
  x?: number
  y?: number
  width?: number
  height?: number
}

const DEFAULT_WIDTH = 420
const DEFAULT_HEIGHT = 200
const MIN_WIDTH = 330
const MIN_HEIGHT = 110

function stateFile(): string {
  return path.join(app.getPath('userData'), 'floating-window-state.json')
}

function loadState(): FloatingWindowState {
  try {
    const raw = fs.readFileSync(stateFile(), 'utf-8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') return parsed as FloatingWindowState
  } catch {
    /* first run, or file got corrupted - just use defaults */
  }
  return {}
}

function saveState(state: FloatingWindowState): void {
  try {
    fs.writeFileSync(stateFile(), JSON.stringify(state, null, 2), 'utf-8')
  } catch (e) {
    logger.warn(`Failed to save floating window state: ${e}`)
  }
}

function pickInitialGeometry(): Electron.Rectangle {
  const saved = loadState()
  const { x, y } = saved
  const display = typeof x === 'number' && typeof y === 'number'
    ? screen.getAllDisplays().find(({ bounds }) =>
      x >= bounds.x && x < bounds.x + bounds.width && y >= bounds.y && y < bounds.y + bounds.height)
    : undefined
  const area = (display ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())).workArea
  const savedWidth = typeof saved.width === 'number' && Number.isFinite(saved.width) ? saved.width : DEFAULT_WIDTH
  const savedHeight = typeof saved.height === 'number' && Number.isFinite(saved.height) ? saved.height : DEFAULT_HEIGHT
  const width = Math.min(area.width, Math.max(MIN_WIDTH, savedWidth))
  const height = Math.min(area.height, Math.max(MIN_HEIGHT, savedHeight))
  const left = display && x != null ? x : area.x + (area.width - width) / 2
  const top = display && y != null ? y : area.y + 80
  return {
    x: Math.round(Math.max(area.x, Math.min(area.x + area.width - width, left))),
    y: Math.round(Math.max(area.y, Math.min(area.y + area.height - height, top))),
    width: Math.round(width),
    height: Math.round(height),
  }
}

export class SubtitleWindowManager {
  private win: BrowserWindow | null = null
  private _isVisible = false
  private _saveTimer: NodeJS.Timeout | null = null
  private subtitles: FloatingSubtitles = {
    receive: { latest: null, translated: null },
    send: { latest: null, translated: null },
  }

  /** Write current bounds to the on-disk state file. */
  private persistState(): void {
    if (!this.win || this.win.isDestroyed()) return
    const b = this.win.getBounds()
    saveState({ x: b.x, y: b.y, width: b.width, height: b.height })
    this._saveTimer = null
  }

 /** */
  show(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.show()
      this.win.focus()
      this._isVisible = true
      return
    }

 // 
    const geometry = pickInitialGeometry()
    this.win = new BrowserWindow({
      ...geometry,
      minWidth: MIN_WIDTH,
      minHeight: MIN_HEIGHT,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: true,
      hasShadow: false,
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        additionalArguments: [`--transcribepro-daemon-token=${DAEMON_TOKEN}`],
      },
    })
    // Apply the saved bounds after creation to avoid the constructor's Windows DPI expansion.
    this.win.setBounds(geometry)

 // ：，
    // Surface load failures: if the dist HTML or dev server is missing the
    // window opens blank and the user has no idea why. We log here so the
    // problem is at least in the Electron log.
    this.win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
      logger.error(
        `Subtitle window failed to load (${errorCode} ${errorDescription}): ${validatedURL}`
      )
    })
    this.win.webContents.on('render-process-gone', (_event, details) => {
      logger.error(`Subtitle window render process gone: ${JSON.stringify(details)}`)
    })
    // Match the main window's loading strategy. `npm run electron` is a
    // local build without a Vite server, even though the app is not packaged;
    // forcing localhost here leaves the floating window blank/unresponsive.
    protectWindowNavigation(this.win)
    const devServerUrl = !app.isPackaged && process.env.VITE_DEV_SERVER_URL?.replace(/\/$/, '')
    const loadPromise = devServerUrl
      ? this.win.loadURL(`${devServerUrl}/#/subtitle`)
      : this.win.loadFile(path.join(__dirname, '../../../dist/index.html'), {
          hash: '/subtitle',
        })
    loadPromise.catch((err) => {
      logger.error(`Subtitle window loadFile/loadURL rejected: ${err}`)
    })

  // Default: Do not ignore mouse events initially so users can drag & adjust the window
    this.win.setIgnoreMouseEvents(false)

    this.win.on('close', () => {
      if (this._saveTimer) clearTimeout(this._saveTimer)
      this.persistState()
    })
    this.win.on('closed', () => {
      this.win = null
      this._isVisible = false
    })

    // Persist geometry on move/resize, debounced so we don't write the
    // file on every pixel of a drag.
    const scheduleSave = () => {
      if (this._saveTimer) clearTimeout(this._saveTimer)
      this._saveTimer = setTimeout(() => this.persistState(), 400)
    }
    this.win.on('move', scheduleSave)
    this.win.on('resize', scheduleSave)

    this.win.show()
    this._isVisible = true
    logger.info(`Subtitle window shown (${app.isPackaged ? 'packaged' : 'dev'})`)
  }

  owns(sender: WebContents): boolean {
    return this.win !== null && !this.win.isDestroyed() && this.win.webContents === sender
  }

 /** */
  toggle(): void {
    if (this._isVisible) {
      this.destroy()
    } else {
      this.show()
    }
  }

  sendTranslation(direction: Direction, caption: FloatingSubtitle | null): void {
    const stream = this.subtitles[direction]
    stream.latest = caption
    if (!caption || (caption.isFinal && caption.translatedText)) stream.translated = caption
    this.sendCurrentSubtitles()
  }

  sendCurrentSubtitles(): void {
    if (this.win && !this.win.isDestroyed() && this._isVisible) {
      this.win.webContents.send('subtitle-update', this.subtitles)
    }
  }

 /** */
  setFontSize(size: number): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send('subtitle-font-size', size)
    }
  }

  /** Push a settings subset (mode, font size, color, etc.) to the floating
   *  window. The renderer only forwards the keys it actually cares about;
   *  the manager just routes the payload verbatim. */
  sendSettings(data: Record<string, unknown>): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send('subtitle-settings', data)
    }
  }

  setIgnoreMouse(ignore: boolean): void {
    if (this.win && !this.win.isDestroyed()) {
      if (ignore) {
        this.win.setIgnoreMouseEvents(true, { forward: true })
      } else {
        this.win.setIgnoreMouseEvents(false)
      }
    }
  }

 /** Checking */
  get isVisible(): boolean {
    return this._isVisible && this.win !== null && !this.win.isDestroyed()
  }

 /** */
  destroy(): void {
    this.win?.close()
  }
}

export const subtitleWindowManager = new SubtitleWindowManager()
