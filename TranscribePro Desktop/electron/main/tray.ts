/**
 * TranscribePro - System tray manager
 *
 * System tray: start/stop translation, show/hide window, quit
 */

import { app, Menu, Tray, nativeImage, BrowserWindow, MenuItem } from 'electron'
import path from 'path'
import { logger } from './logger'
import { APP_DISPLAY_NAME } from '../../src/shared/product'

export class TrayManager {
  private tray: Tray | null = null
  private mainWindow: BrowserWindow | null = null

  /** Whether receiving translation */
  private _isReceiving = false
  /** Whether sending translation */
  private _isSending = false

 /** , */
  private receiveMenuItem!: MenuItem
  private sendMenuItem!: MenuItem
  private statusMenuItem!: MenuItem

  init(mainWindow: BrowserWindow): void {
    this.mainWindow = mainWindow

 // 
    const iconPath = this.getIconPath()
    let icon: Electron.NativeImage
    try {
      icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
    } catch {
 // 
      icon = nativeImage.createEmpty()
    }
    this.tray = new Tray(icon)
    this.tray.setToolTip(APP_DISPLAY_NAME)

 // 
    this.buildMenu()

 // 
    this.tray.on('click', () => {
      // Use this.mainWindow (not the parameter named `mainWindow`) — the
      // `mainWindow` parameter on init() shadows the class field of the
      // same name, and is NOT in scope inside this arrow function because
      // arrow functions capture their lexical scope. Without `this.`,
      // the click throws ReferenceError and the window never shows.
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        if (this.mainWindow.isVisible()) {
          this.mainWindow.focus()
        } else {
          this.mainWindow.show()
        }
      }
    })

 logger.info('Tray ready')
  }

  private getIconPath(): string {
    const icon = process.platform === 'darwin' ? 'icon-256.png' : 'tray-icon.ico'
    if (app.isPackaged) {
      return path.join(process.resourcesPath, 'build', icon)
    }
    return path.resolve(app.getAppPath(), 'build', icon)
  }

  private buildMenu(): void {
    if (!this.tray) return

    this.statusMenuItem = new MenuItem({
      label: APP_DISPLAY_NAME,
      enabled: false,
    })

    this.receiveMenuItem = new MenuItem({
      label: '📥 Start receive translation',
      click: () => this.sendAction('toggle_receive'),
    })

    this.sendMenuItem = new MenuItem({
      label: '📤 Start microphone captions',
      click: () => this.sendAction('toggle_send'),
    })

    const menu = Menu.buildFromTemplate([
      this.statusMenuItem,
      { type: 'separator' },
      this.receiveMenuItem,
      this.sendMenuItem,
      { type: 'separator' },
      {
 label: '',
        click: () => this.mainWindow?.show(),
      },
      {
 label: '',
        click: () => this.sendAction('toggle_subtitle'),
      },
      { type: 'separator' },
      {
 label: '',
        click: () => {
          this.sendAction('quit')
          app.quit()
        },
      },
    ])

    this.tray.setContextMenu(menu)
  }

 /** IPC */
  private sendAction(action: string): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('tray-action', action)
    }
  }

 /** ( IPC ) */
  updateStatus(isReceiving: boolean, isSending: boolean): void {
    this._isReceiving = isReceiving
    this._isSending = isSending

 this.receiveMenuItem.label = isReceiving ? '📥 Stop' : '📥 Start receive translation'
 this.sendMenuItem.label = isSending ? '📤 Stop' : '📤 Start microphone captions'

    if (isReceiving || isSending) {
      const parts: string[] = []
 if (isReceiving) parts.push('')
 if (isSending) parts.push('')
      this.statusMenuItem.label = `🟢 ${parts.join(' + ')}`
      this.tray?.setToolTip(`${APP_DISPLAY_NAME} - ${parts.join(' + ')}`)
    } else {
      this.statusMenuItem.label = '⏸ Paused'
      this.tray?.setToolTip(APP_DISPLAY_NAME)
    }
  }

  destroy(): void {
    this.tray?.destroy()
    this.tray = null
  }
}

export const trayManager = new TrayManager()
