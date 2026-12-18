/**
 * TranscribePro - Native-styled desktop toast notification window.
 *
 * Renders a branded, non-focusable notification card in the bottom-right corner
 * of the primary display work area so Windows never falls back to a raw dev-path balloon.
 */

import { app, BrowserWindow, screen, type WebContents } from 'electron'
import fs from 'fs'
import path from 'path'
import { APP_DISPLAY_NAME } from '../../src/shared/product'
import { logger } from './logger'
import { protectWindowNavigation } from './security'

export interface DesktopToastOptions {
  title: string
  body: string
  theme?: 'light' | 'dark'
}

const TOAST_WIDTH = 388
const TOAST_HEIGHT = 116
const EDGE_MARGIN_X = 18
const EDGE_MARGIN_Y = 18
const AUTO_HIDE_MS = 6500

let cachedIconDataUrl: string | null = null

function resolveAppIconDataUrl(): string {
  if (cachedIconDataUrl !== null) return cachedIconDataUrl
  try {
    const iconPath = app.isPackaged
      ? path.join(process.resourcesPath, 'build', 'icon-256.png')
      : path.resolve(app.getAppPath(), 'build', 'icon-256.png')
    if (fs.existsSync(iconPath)) {
      cachedIconDataUrl = `data:image/png;base64,${fs.readFileSync(iconPath).toString('base64')}`
      return cachedIconDataUrl
    }
  } catch (err) {
    logger.debug(`Failed to load toast app icon: ${err}`)
  }
  cachedIconDataUrl = ''
  return cachedIconDataUrl
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function pickBottomRightBounds(): Electron.Rectangle {
  const area = screen.getPrimaryDisplay().workArea
  return {
    x: Math.round(area.x + area.width - TOAST_WIDTH - EDGE_MARGIN_X),
    y: Math.round(area.y + area.height - TOAST_HEIGHT - EDGE_MARGIN_Y),
    width: TOAST_WIDTH,
    height: TOAST_HEIGHT,
  }
}

function buildToastCss(isDark: boolean): string {
  const palette = isDark
    ? {
        cardBg: '#181c24', cardBorder: 'rgba(255, 255, 255, 0.12)',
        title: '#f8fafc', body: '#cbd5e1', brand: '#94a3b8',
        close: '#94a3b8', closeHoverBg: 'rgba(255, 255, 255, 0.08)',
        shadow: '0 12px 28px rgba(0, 0, 0, 0.45)',
      }
    : {
        cardBg: '#ffffff', cardBorder: 'rgba(15, 23, 42, 0.10)',
        title: '#0f172a', body: '#475569', brand: '#64748b',
        close: '#64748b', closeHoverBg: 'rgba(15, 23, 42, 0.06)',
        shadow: '0 10px 26px rgba(15, 23, 42, 0.16)',
      }
  return `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: transparent;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", sans-serif;
    -webkit-font-smoothing: antialiased; }
  .wrap { width: 100%; height: 100%; padding: 8px 10px 12px; display: flex; }
  .card { flex: 1; display: flex; align-items: flex-start; gap: 12px; background: ${palette.cardBg};
    border: 1px solid ${palette.cardBorder}; border-left: 3.5px solid #f97316; border-radius: 12px;
    box-shadow: ${palette.shadow}; padding: 12px 12px 12px 13px; }
  .icon { width: 36px; height: 36px; border-radius: 8px; flex-shrink: 0; margin-top: 2px; object-fit: cover; }
  .icon-fallback { width: 36px; height: 36px; border-radius: 8px; flex-shrink: 0; margin-top: 2px;
    background: #f97316; color: #fff; font-size: 13px; font-weight: 700; display: grid; place-items: center; }
  .content { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .brand { font-size: 11px; font-weight: 600; color: ${palette.brand}; letter-spacing: 0.02em; }
  .close { width: 22px; height: 22px; border: 0; border-radius: 6px; background: transparent;
    color: ${palette.close}; font-size: 15px; line-height: 1; cursor: pointer; display: grid; place-items: center; flex-shrink: 0; }
  .close:hover { background: ${palette.closeHoverBg}; }
  .title { font-size: 13px; font-weight: 700; color: ${palette.title}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .body { font-size: 12.2px; line-height: 1.42; color: ${palette.body};
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }`
}

function buildToastHtml(opts: DesktopToastOptions): string {
  const safeTitle = escapeHtml(opts.title || APP_DISPLAY_NAME)
  const safeBody = escapeHtml(opts.body)
  const iconDataUrl = resolveAppIconDataUrl()
  const iconMarkup = iconDataUrl
    ? `<img class="icon" src="${iconDataUrl}" alt="${escapeHtml(APP_DISPLAY_NAME)}" />`
    : `<div class="icon-fallback">TP</div>`

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'" />
<style>${buildToastCss(opts.theme === 'dark')}</style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      ${iconMarkup}
      <div class="content">
        <div class="top">
          <span class="brand">${escapeHtml(APP_DISPLAY_NAME)}</span>
          <button id="close-btn" class="close" type="button" aria-label="Close">×</button>
        </div>
        <div class="title">${safeTitle}</div>
        <div class="body">${safeBody}</div>
      </div>
    </div>
  </div>
  <script>
    document.getElementById('close-btn')?.addEventListener('click', () => {
      window.electronAPI?.dismissDesktopToast?.()
    })
  </script>
</body>
</html>`
}

export class DesktopToastWindowManager {
  private win: BrowserWindow | null = null
  private hideTimer: NodeJS.Timeout | null = null
  private showTicket = 0

  owns(contents: WebContents): boolean {
    return Boolean(this.win && !this.win.isDestroyed() && this.win.webContents.id === contents.id)
  }

  show(options: DesktopToastOptions): void {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer)
      this.hideTimer = null
    }
    const bounds = pickBottomRightBounds()
    const win = this.ensureWindow(bounds)
    win.setBounds(bounds)
    const ticket = ++this.showTicket
    const html = buildToastHtml(options)

    win.webContents.once('did-finish-load', () => {
      if (ticket !== this.showTicket || win.isDestroyed()) return
      win.setAlwaysOnTop(true, 'screen-saver')
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
      win.showInactive()
      this.hideTimer = setTimeout(() => this.hide(), AUTO_HIDE_MS)
    })

    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  }

  hide(): void {
    this.showTicket += 1
    if (this.hideTimer) {
      clearTimeout(this.hideTimer)
      this.hideTimer = null
    }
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
      focusable: false,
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
    win.on('closed', () => {
      if (this.win === win) this.win = null
    })
    this.win = win
    return win
  }
}

export const desktopToastWindowManager = new DesktopToastWindowManager()
