/**
 * TranscribePro - Frameless custom popover window for the system tray menu.
 *
 * Replaces the generic Windows native context menu with a theme-aware card
 * matching the application's visual style.
 */

import { app, BrowserWindow, screen, type WebContents } from 'electron'
import fs from 'fs'
import path from 'path'
import { logger } from './logger'
import { protectWindowNavigation } from './security'
import { buildTrayMenuHtml, type TrayMenuState } from './tray-menu-html'

const MENU_WIDTH = 252
const MENU_HEIGHT = 274
const SCREEN_MARGIN = 6

let cachedBrandIconUrl: string | null = null

function resolveBrandIconDataUrl(): string {
  if (cachedBrandIconUrl !== null) return cachedBrandIconUrl
  try {
    const iconPath = app.isPackaged
      ? path.join(process.resourcesPath, 'build', 'icon-256.png')
      : path.resolve(app.getAppPath(), 'build', 'icon-256.png')
    if (fs.existsSync(iconPath)) {
      cachedBrandIconUrl = `data:image/png;base64,${fs.readFileSync(iconPath).toString('base64')}`
      return cachedBrandIconUrl
    }
  } catch (err) {
    logger.debug(`Failed to load tray menu icon: ${err}`)
  }
  cachedBrandIconUrl = ''
  return cachedBrandIconUrl
}

function pickBoundsNearCursor(): Electron.Rectangle {
  const cursor = screen.getCursorScreenPoint()
  const area = screen.getDisplayNearestPoint(cursor).workArea
  // Anchor above the cursor when invoked from the bottom taskbar or overflow tray.
  const preferLeft = cursor.x - Math.round(MENU_WIDTH * 0.5)
  const preferTop = cursor.y - MENU_HEIGHT - 4
  const x = Math.round(Math.max(area.x + SCREEN_MARGIN, Math.min(area.x + area.width - MENU_WIDTH - SCREEN_MARGIN, preferLeft)))
  const y = Math.round(Math.max(area.y + SCREEN_MARGIN, Math.min(area.y + area.height - MENU_HEIGHT - SCREEN_MARGIN, preferTop)))
  return { x, y, width: MENU_WIDTH, height: MENU_HEIGHT }
}

export class TrayMenuWindowManager {
  private win: BrowserWindow | null = null
  private showTicket = 0

  owns(contents: WebContents): boolean {
    return Boolean(this.win && !this.win.isDestroyed() && this.win.webContents.id === contents.id)
  }

  showAtCursor(state: TrayMenuState): void {
    const bounds = pickBoundsNearCursor()
    const win = this.ensureWindow(bounds)
    win.setBounds(bounds)
    const ticket = ++this.showTicket
    const html = buildTrayMenuHtml(state, resolveBrandIconDataUrl())

    win.webContents.once('did-finish-load', () => {
      if (ticket !== this.showTicket || win.isDestroyed()) return
      win.setAlwaysOnTop(true, 'pop-up-menu')
      win.show()
      win.focus()
    })
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  }

  hide(): void {
    this.showTicket += 1
    if (this.win && !this.win.isDestroyed() && this.win.isVisible()) {
      this.win.hide()
    }
  }

  destroy(): void {
    this.hide()
    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy()
    }
    this.win = null
  }

  private ensureWindow(bounds: Electron.Rectangle): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win
    const win = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    protectWindowNavigation(win)
    win.on('blur', () => this.hide())
    win.on('closed', () => {
      if (this.win === win) this.win = null
    })
    this.win = win
    return win
  }
}

export const trayMenuWindowManager = new TrayMenuWindowManager()
