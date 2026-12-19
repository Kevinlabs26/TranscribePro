/**
 * TranscribePro - System tray manager
 *
 * Uses a custom theme-aware popover menu instead of the generic Windows menu.
 */

import { app, Tray, nativeImage, type BrowserWindow } from 'electron'
import path from 'path'
import { logger } from './logger'
import { APP_DISPLAY_NAME } from '../../src/shared/product'
import {
  getTrayTooltip,
  normalizeTrayLocale,
  type TrayLocale,
  type TrayMenuAction,
  type TrayMenuState,
} from './tray-menu-html'
import { trayMenuWindowManager } from './tray-menu-window'

export class TrayManager {
  private tray: Tray | null = null
  private mainWindow: BrowserWindow | null = null
  private _isReceiving = false
  private _isSending = false
  private locale: TrayLocale = 'zh'
  private theme: 'light' | 'dark' = 'light'

  init(mainWindow: BrowserWindow): void {
    this.mainWindow = mainWindow
    const iconPath = this.getIconPath()
    let icon: Electron.NativeImage
    try {
      icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
    } catch {
      icon = nativeImage.createEmpty()
    }
    this.tray = new Tray(icon)
    this.updateTooltip()
    this.tray.on('click', () => this.showMainWindow())
    this.tray.on('right-click', () => {
      trayMenuWindowManager.showAtCursor(this.getState())
    })
    logger.info('Tray ready')
  }

  private getState(): TrayMenuState {
    return {
      isReceiving: this._isReceiving,
      isSending: this._isSending,
      locale: this.locale,
      theme: this.theme,
    }
  }

  private getIconPath(): string {
    const icon = process.platform === 'darwin' ? 'icon-256.png' : 'tray-icon.ico'
    if (app.isPackaged) {
      return path.join(process.resourcesPath, 'build', icon)
    }
    return path.resolve(app.getAppPath(), 'build', icon)
  }

  private showMainWindow(): void {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return
    if (this.mainWindow.isMinimized()) this.mainWindow.restore()
    if (!this.mainWindow.isVisible()) this.mainWindow.show()
    this.mainWindow.focus()
  }

  private updateTooltip(): void {
    this.tray?.setToolTip(getTrayTooltip(this.getState()) || APP_DISPLAY_NAME)
  }

  private sendAction(action: string): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('tray-action', action)
    }
  }

  handleMenuAction(action: TrayMenuAction): void {
    trayMenuWindowManager.hide()
    if (action === 'show_window') {
      this.showMainWindow()
      return
    }
    if (action === 'quit') {
      this.sendAction('quit')
      app.quit()
      return
    }
    if (action === 'toggle_receive' || action === 'toggle_send' || action === 'toggle_subtitle') {
      this.sendAction(action)
    }
  }

  setLocale(locale: string): void {
    const nextLocale = normalizeTrayLocale(locale)
    if (nextLocale === this.locale) return
    this.locale = nextLocale
    this.updateTooltip()
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.theme = theme === 'dark' ? 'dark' : 'light'
  }

  updateStatus(isReceiving: boolean, isSending: boolean): void {
    if (this._isReceiving === isReceiving && this._isSending === isSending) return
    this._isReceiving = isReceiving
    this._isSending = isSending
    this.updateTooltip()
  }

  destroy(): void {
    trayMenuWindowManager.destroy()
    this.tray?.destroy()
    this.tray = null
  }
}

export const trayManager = new TrayManager()
