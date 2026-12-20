/**
 * Privacy overlay: the always-on-top box while anything is sent to the AI (it
 * flashes during a presence check) and an immediate pause on lock / sleep.
 * The box can be turned off in Settings; lock / sleep still pauses.
 *
 * Every action goes straight to the daemon (not through the renderer), so it
 * works even when the main window is hidden or busy.
 */

import { BrowserWindow, powerMonitor, screen } from 'electron'
import { logger } from './logger'
import { DAEMON_TOKEN } from './daemon'
import { DAEMON_PORT } from '../../src/shared/constants'
import { protectWindowNavigation } from './security'
import {
  BOX_WIDTH,
  bannerHtml,
  boxHeight,
  dataUrl,
  overlayColor,
  parseBannerAction,
  sanitizeOverlayState,
  type SendPrivacyOverlayState,
} from './send-privacy-view'

const OVERLAY_WEB_PREFS: Electron.WebPreferences = {
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  javascript: true,
}

export class SendPrivacyOverlay {
  private state: SendPrivacyOverlayState = sanitizeOverlayState(null)
  private banner: BrowserWindow | null = null
  private bannerReady = false
  /** Where the user dragged the box to; kept while the app runs. */
  private bannerPos: { x: number; y: number } | null = null
  private dragTimer: NodeJS.Timeout | null = null
  private mainWindow: BrowserWindow | null = null
  private enabled = true

  init(mainWindow: BrowserWindow): void {
    this.mainWindow = mainWindow
    // Leaving the desk: pause everything at once, whatever the renderer is doing.
    powerMonitor.on('lock-screen', () => { void this.postPrivacy({ action: 'pause', reason: 'locked' }) })
    powerMonitor.on('suspend', () => { void this.postPrivacy({ action: 'pause', reason: 'locked' }) })
  }

  update(raw: unknown): void {
    const previous = this.state
    const next = sanitizeOverlayState(raw)
    this.state = next
    if (next.prompt && !previous.prompt) this.mainWindow?.flashFrame(true)
    if (!next.prompt && previous.prompt) this.mainWindow?.flashFrame(false)
    if (next.sending && this.enabled) this.showBanner()
    else this.hideBanner()
  }

  /** Settings switch for the box (and with it the 5-minute check, run by the daemon). */
  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return
    this.enabled = enabled
    this.update(this.state)
  }

  destroy(): void {
    this.hideBanner()
  }

  /** Live level for a row's voice indicator (renderer forwards volume events). */
  level(direction: unknown, value: unknown): void {
    const win = this.banner
    if (!win || win.isDestroyed() || !this.bannerReady || !this.state.sending) return
    if (direction !== 'send' && direction !== 'receive') return
    const x = typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
    void win.webContents.executeJavaScript(`window.level('${direction}',${x.toFixed(4)})`).catch(() => {})
  }

  private async postPrivacy(body: Record<string, string | number>): Promise<void> {
    try {
      await fetch(`http://127.0.0.1:${DAEMON_PORT}/api/send/privacy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-TranscribePro-Token': DAEMON_TOKEN },
        body: JSON.stringify(body),
      })
    } catch (error) {
      logger.warn(`Privacy request failed: ${error}`)
    }
  }

  // -- box ------------------------------------------------------------------------
  private showBanner(): void {
    const height = boxHeight(this.state.rows.length)
    if (!this.banner || this.banner.isDestroyed()) {
      const area = screen.getPrimaryDisplay().workArea
      const start = this.bannerPos
        ? this.clampToScreen(this.bannerPos.x, this.bannerPos.y, height)
        : { x: Math.round(area.x + (area.width - BOX_WIDTH) / 2), y: area.y + 12 }
      const win = new BrowserWindow({
        x: start.x,
        y: start.y,
        width: BOX_WIDTH,
        height,
        // Transparent so Windows 11 does not round the corners; the page paints a square box.
        transparent: true,
        thickFrame: false,
        frame: false,
        resizable: false,
        minimizable: false,
        maximizable: false,
        closable: false,
        focusable: false,
        skipTaskbar: true,
        hasShadow: false,
        alwaysOnTop: true,
        show: false,
        webPreferences: OVERLAY_WEB_PREFS,
      })
      protectWindowNavigation(win)
      win.setAlwaysOnTop(true, 'screen-saver')
      win.setVisibleOnAllWorkspaces(true)
      win.setContentProtection(true)
      win.on('page-title-updated', (event, title) => {
        event.preventDefault()
        const parsed = parseBannerAction(title)
        if (!parsed) return
        if (parsed.action === 'drag-start') this.startDrag(win)
        else if (parsed.action === 'drag-end') this.stopDrag()
        else if (parsed.action === 'stopall') void this.postPrivacy({ action: 'stop_all' })
        else if (parsed.action === 'confirm') void this.postPrivacy({ action: 'confirm' })
        else void this.postPrivacy({ action: parsed.action, direction: parsed.direction ?? '', reason: 'manual' })
      })
      win.webContents.on('did-finish-load', () => {
        this.bannerReady = true
        this.renderBanner()
        if (!win.isDestroyed()) win.showInactive()
      })
      this.banner = win
      this.bannerReady = false
      void win.loadURL(dataUrl(bannerHtml()))
      return
    }
    const bounds = this.banner.getBounds()
    if (bounds.height !== height || bounds.width !== BOX_WIDTH) this.banner.setBounds({ x: bounds.x, y: bounds.y, width: BOX_WIDTH, height })
    this.renderBanner()
    if (!this.banner.isVisible()) this.banner.showInactive()
  }

  private renderBanner(): void {
    const win = this.banner
    if (!win || win.isDestroyed() || !this.bannerReady) return
    const view = { ...this.state, color: overlayColor(this.state) }
    void win.webContents.executeJavaScript(`window.render(${JSON.stringify(view)})`).catch(() => {})
  }

  // -- drag ------------------------------------------------------------------------
  private startDrag(win: BrowserWindow): void {
    this.stopDrag()
    const cursor = screen.getCursorScreenPoint()
    const origin = win.getBounds()
    const offset = { x: cursor.x - origin.x, y: cursor.y - origin.y }
    this.bannerPos = { x: origin.x, y: origin.y }
    const startedAt = Date.now()
    this.dragTimer = setInterval(() => {
      // A lost "drag-end" must not leave the box glued to the cursor.
      if (win.isDestroyed() || Date.now() - startedAt > 60_000) { this.stopDrag(); return }
      const point = screen.getCursorScreenPoint()
      // Always write the intended size: reading getBounds() back and re-applying it
      // grows the window a pixel at a time under Windows display scaling.
      const height = boxHeight(this.state.rows.length)
      const next = this.clampToScreen(point.x - offset.x, point.y - offset.y, height)
      const pos = this.bannerPos
      if (!pos || next.x !== pos.x || next.y !== pos.y) win.setBounds({ x: next.x, y: next.y, width: BOX_WIDTH, height })
      this.bannerPos = next
    }, 16)
  }

  private stopDrag(): void {
    if (this.dragTimer) clearInterval(this.dragTimer)
    this.dragTimer = null
  }

  /** Keep the whole box on the screen it is over. */
  private clampToScreen(x: number, y: number, height: number): { x: number; y: number } {
    const area = screen.getDisplayNearestPoint({ x: Math.round(x + BOX_WIDTH / 2), y: Math.round(y + height / 2) }).workArea
    return {
      x: Math.round(Math.min(Math.max(x, area.x), area.x + area.width - BOX_WIDTH)),
      y: Math.round(Math.min(Math.max(y, area.y), area.y + area.height - height)),
    }
  }

  private hideBanner(): void {
    this.stopDrag()
    if (this.banner && !this.banner.isDestroyed()) this.banner.destroy()
    this.banner = null
    this.bannerReady = false
  }
}

export const sendPrivacyOverlay = new SendPrivacyOverlay()
