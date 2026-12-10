/** Standalone Phrasebook window manager for second-screen or always-on-top call use. */

import { app, BrowserWindow, screen, type WebContents } from 'electron'
import fs from 'fs'
import path from 'path'
import { logger } from './logger'
import { protectWindowNavigation } from './security'

interface PhraseWindowState {
  x?: number
  y?: number
  width?: number
  height?: number
  alwaysOnTop?: boolean
}

const DEFAULT_WIDTH = 860
const DEFAULT_HEIGHT = 640
const MIN_WIDTH = 380
const MIN_HEIGHT = 420

function resolveWindowIcon(): string {
  const icon = process.platform === 'darwin' ? 'icon-256.png' : 'icon.ico'
  return app.isPackaged
    ? path.join(process.resourcesPath, 'build', icon)
    : path.resolve(app.getAppPath(), 'build', icon)
}

function stateFile(): string {
  return path.join(app.getPath('userData'), 'phrase-window-state.json')
}

function loadState(): PhraseWindowState {
  try {
    const file = stateFile()
    if (fs.statSync(file).size > 65536) return {}
    const raw = fs.readFileSync(file, 'utf-8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') return parsed as PhraseWindowState
  } catch { /* defaults on first run */ }
  return {}
}

function saveState(state: PhraseWindowState): void {
  try {
    fs.writeFileSync(stateFile(), JSON.stringify(state, null, 2), 'utf-8')
  } catch (err) {
    logger.warn(`Failed to save phrase window state: ${err}`)
  }
}

function pickInitialGeometry(saved: PhraseWindowState): Electron.Rectangle {
  const { x, y } = saved
  const display = typeof x === 'number' && typeof y === 'number'
    ? screen.getAllDisplays().find(({ bounds }) =>
      x >= bounds.x && x < bounds.x + bounds.width && y >= bounds.y && y < bounds.y + bounds.height)
    : undefined
  const area = (display ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())).workArea
  const w = Math.min(area.width, Math.max(MIN_WIDTH, Number.isFinite(saved.width) ? saved.width! : DEFAULT_WIDTH))
  const h = Math.min(area.height, Math.max(MIN_HEIGHT, Number.isFinite(saved.height) ? saved.height! : DEFAULT_HEIGHT))
  const left = display && x != null ? x : area.x + (area.width - w) / 2
  const top = display && y != null ? y : area.y + (area.height - h) / 2
  return {
    x: Math.round(Math.max(area.x, Math.min(area.x + area.width - w, left))),
    y: Math.round(Math.max(area.y, Math.min(area.y + area.height - h, top))),
    width: Math.round(w),
    height: Math.round(h),
  }
}

export class PhraseWindowManager {
  private win: BrowserWindow | null = null
  private _saveTimer: NodeJS.Timeout | null = null
  private _alwaysOnTop = false

  private persistState(): void {
    if (!this.win || this.win.isDestroyed()) return
    const bounds = this.win.getBounds()
    saveState({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, alwaysOnTop: this._alwaysOnTop })
    this._saveTimer = null
  }

  private scheduleSave(): void {
    if (this._saveTimer) clearTimeout(this._saveTimer)
    this._saveTimer = setTimeout(() => this.persistState(), 400)
  }

  show(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.show()
      this.win.focus()
      return
    }
    const saved = loadState()
    this._alwaysOnTop = Boolean(saved.alwaysOnTop)
    const geometry = pickInitialGeometry(saved)
    const win = new BrowserWindow({
      ...geometry,
      minWidth: MIN_WIDTH,
      minHeight: MIN_HEIGHT,
      show: false,
      frame: false,
      alwaysOnTop: this._alwaysOnTop,
      backgroundColor: '#0b1120',
      title: 'TranscribePro · Phrasebook',
      icon: resolveWindowIcon(),
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    this.win = win
    win.setMenuBarVisibility(false)
    protectWindowNavigation(win)
    this.loadAndBindEvents(win)
  }

  private loadAndBindEvents(win: BrowserWindow): void {
    const popoutHash = this._alwaysOnTop ? '/phrases-popout?pin=1' : '/phrases-popout'
    const devServerUrl = !app.isPackaged && process.env.VITE_DEV_SERVER_URL?.replace(/\/$/, '')
    const loadPromise = devServerUrl
      ? win.loadURL(`${devServerUrl}/#${popoutHash}`)
      : win.loadFile(path.join(__dirname, '../../../dist/index.html'), { hash: popoutHash })
    loadPromise.catch((err) => logger.error(`Phrase window load rejected: ${err}`))
    win.once('ready-to-show', () => win.show())
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && (input.control || input.meta) && input.key.toLowerCase() === 'r') {
        event.preventDefault()
        win.webContents.reload()
      }
    })
    win.on('close', () => {
      if (this._saveTimer) clearTimeout(this._saveTimer)
      this.persistState()
    })
    win.on('closed', () => { this.win = null })
    win.on('move', () => this.scheduleSave())
    win.on('resize', () => this.scheduleSave())
  }

  toggle(): void {
    if (this.win && !this.win.isDestroyed()) this.destroy()
    else this.show()
  }

  setAlwaysOnTop(flag: boolean): void {
    this._alwaysOnTop = Boolean(flag)
    if (this.win && !this.win.isDestroyed()) {
      this.win.setAlwaysOnTop(this._alwaysOnTop)
      this.persistState()
    }
  }

  owns(sender: WebContents): boolean {
    return this.win !== null && !this.win.isDestroyed() && this.win.webContents === sender
  }

  destroy(): void {
    this.win?.close()
  }
}

export const phraseWindowManager = new PhraseWindowManager()
