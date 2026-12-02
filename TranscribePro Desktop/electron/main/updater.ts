/**
 * Optional in-app updates via electron-updater (packaged builds only).
 *
 * Enable by configuring electron-builder publish, or set:
 *   TRANSCRIBEPRO_UPDATE_FEED=https://your.cdn/updates/
 * which should host latest.yml + installers produced by electron-builder.
 *
 * Settings uses this installer feed, with the Python informational
 * /api/update/check path as a fallback in unpackaged builds or on failure.
 */
import { app, BrowserWindow, ipcMain } from 'electron'
import electronUpdater from 'electron-updater'
import { logger } from './logger'
import { isTrustedWindowSender } from './security'
import type { AppUpdateStatus } from '../../src/types'

let wired = false
let status: AppUpdateStatus = { event: 'idle' }

/**
 * Reject update feed URLs that would let a network attacker substitute a
 * tampered installer. The Electron updater downloads the .exe / .msi from
 * whatever URL we hand it, so accepting an `http://` URL would let any
 * on-path attacker (corporate proxy, hotel WiFi, malicious DNS) replace
 * the binary with malware that would then run with full user privileges.
 *
 * Allowed schemes:
 *   - `https://` — the only safe choice in production.
 *   - `file://`  — allowed so developers can point the updater at a local
 *                  `latest.yml` during integration testing. We still log
 *                  a warning so it is not used in shipped builds by
 *                  accident.
 *
 * Throws on anything else (http://, ftp://, javascript:, raw hostname, etc).
 */
export function assertUpdateFeedIsSecure(feed: string, envName: string): void {
  let parsed: URL;
  try {
    parsed = new URL(feed);
  } catch {
    throw new Error(`[updater] ${envName} is not a valid URL`);
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new Error(`[updater] ${envName} must not contain credentials or a fragment`);
  }
  if (parsed.protocol === 'https:') {
    return;
  }
  if (parsed.protocol === 'file:' && !app.isPackaged) {
    logger.warn(
      `[updater] ${envName} uses file:// — fine for local development ` +
      `but the updater will refuse to run over plain http. Production ` +
      `feeds MUST be https://.`
    );
    return;
  }
  throw new Error(
    `[updater] ${envName} must use https:// (got ${parsed.protocol}). ` +
    `Plain http:// feeds are rejected because the update download could ` +
    `be replaced by an on-path attacker, leading to silent install of a ` +
    `tampered binary.`
  );
}

function send(win: BrowserWindow | null, payload: AppUpdateStatus) {
  status = payload
  if (win && !win.isDestroyed()) {
    win.webContents.send('app-update-status', payload)
  }
}

export function setupAutoUpdater(getMainWindow: () => BrowserWindow | null, isSessionActive: () => boolean): void {
  if (wired) return
  wired = true

  let check = async (): Promise<{ ok: boolean; message?: string; version?: string }> => ({
    ok: false, message: status.message || 'Auto-update is unavailable',
  })
  let install = (): { ok: boolean } => ({ ok: false })
  ipcMain.handle('app-update-status', event => {
    if (!isTrustedWindowSender(event)) return { event: 'error', message: 'Untrusted sender' }
    return status
  })
  ipcMain.handle('app-update-check', event => {
    if (!isTrustedWindowSender(event)) return { ok: false, message: 'Untrusted sender' }
    return check()
  })
  ipcMain.handle('app-update-install', event => {
    if (!isTrustedWindowSender(event) || event.sender !== getMainWindow()?.webContents) return { ok: false }
    return install()
  })

  if (!app.isPackaged) {
    status = { event: 'disabled', message: 'Auto-update is only available in packaged builds' }
    logger.info('autoUpdater skipped (dev build)')
    return
  }

  try {
    const { autoUpdater } = electronUpdater
    const feed = (process.env.TRANSCRIBEPRO_UPDATE_FEED || '').trim()
    if (feed) {
      assertUpdateFeedIsSecure(feed, 'TRANSCRIBEPRO_UPDATE_FEED')
      autoUpdater.setFeedURL({ provider: 'generic', url: feed })
    }

    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.autoRunAppAfterInstall = true
    autoUpdater.allowDowngrade = false
    autoUpdater.allowPrerelease = false
    let pending: ReturnType<typeof check> | null = null
    check = () => {
      if (['available', 'progress', 'downloaded', 'installing'].includes(status.event)) {
        return Promise.resolve({ ok: true, message: status.message, version: status.version })
      }
      if (pending) return pending
      pending = autoUpdater.checkForUpdates()
        .then(result => ({ ok: true, version: result?.updateInfo.version, message: status.message }))
        .catch((err: Error) => {
          send(getMainWindow(), { event: 'error', message: err.message })
          logger.warn(`autoUpdater check failed: ${err.message}`)
          return { ok: false, message: err.message }
        })
        .finally(() => { pending = null })
      return pending
    }

    autoUpdater.on('checking-for-update', () => {
      send(getMainWindow(), { event: 'checking', message: 'Checking for updates…' })
    })
    autoUpdater.on('update-available', (info) => {
      send(getMainWindow(), {
        event: 'available',
        message: `Update available: ${info.version}`,
        version: info.version,
      })
    })
    autoUpdater.on('update-not-available', () => {
      send(getMainWindow(), { event: 'not-available', message: 'You are on the latest version' })
    })
    autoUpdater.on('error', (err) => {
      logger.warn(`autoUpdater error: ${err}`)
      send(getMainWindow(), { event: 'error', message: String(err), version: status.version })
    })
    autoUpdater.on('update-cancelled', () => {
      send(getMainWindow(), { event: 'error', message: 'Update download cancelled; check again to retry', version: status.version })
    })
    autoUpdater.on('download-progress', (p) => {
      send(getMainWindow(), {
        event: 'progress',
        message: `Downloading… ${Math.round(p.percent)}%`,
        percent: p.percent,
        version: status.version,
      })
    })
    autoUpdater.on('update-downloaded', (info) => {
      send(getMainWindow(), {
        event: 'downloaded',
        message: `Update ${info.version} is ready to install`,
        version: info.version,
      })
    })

    install = () => {
      if (status.event !== 'downloaded' || isSessionActive()) return { ok: false }
      const { version } = status
      send(getMainWindow(), { event: 'installing', version, message: 'Opening the installer…' })
      try {
        autoUpdater.quitAndInstall(false)
        return { ok: (status as AppUpdateStatus).event === 'installing' }
      } catch (err) {
        logger.warn(`autoUpdater install failed: ${err}`)
        send(getMainWindow(), { event: 'error', version, message: String(err) })
        return { ok: false }
      }
    }

    // Keep checking while the app remains open; never interrupt an active session.
    const startup = setTimeout(() => { void check() }, 8_000)
    const periodic = setInterval(() => { void check() }, 6 * 60 * 60 * 1_000)
    startup.unref()
    periodic.unref()
    app.once('before-quit', () => {
      clearTimeout(startup)
      clearInterval(periodic)
    })
  } catch (err) {
    status = { event: 'error', message: err instanceof Error ? err.message : String(err) }
    logger.warn(`electron-updater not available: ${err}`)
  }
}
