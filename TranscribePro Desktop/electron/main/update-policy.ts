/**
 * Minimum supported version: reads update-policy.json from the official
 * repository and tells the main window to cover itself when this build is too old.
 *
 * The address is fixed in code (not configurable), so nobody can point the app
 * at another file to lock it. Offline, the last policy read is used, so being
 * blocked cannot be escaped by going offline; a policy that cannot be read and
 * was never seen never blocks.
 */
import { app, BrowserWindow, ipcMain } from 'electron'
import fs from 'fs'
import path from 'path'
import { logger } from './logger'
import { isTrustedWindowSender } from './security'
import { APP_VERSION, DEFAULT_GITHUB_REPO } from '../../src/shared/product'
import { isBelowMinimum, parseUpdatePolicy, type UpdateRequirement } from '../../src/shared/updatePolicy'

export const UPDATE_POLICY_URL = `https://raw.githubusercontent.com/${DEFAULT_GITHUB_REPO}/main/update-policy.json`
const POLICY_HOST = 'raw.githubusercontent.com'
const MAX_POLICY_BYTES = 4096
const CHECK_EVERY_MS = 6 * 60 * 60 * 1_000

let state: UpdateRequirement = { required: false, currentVersion: APP_VERSION, minimumVersion: null }
let getWindow: () => BrowserWindow | null = () => null

function cacheFile(): string {
  return path.join(app.getPath('userData'), 'update-policy.json')
}

function readCachedMinimum(): string | null {
  try {
    return parseUpdatePolicy(JSON.parse(fs.readFileSync(cacheFile(), 'utf-8')))
  } catch {
    return null
  }
}

function writeCachedMinimum(minimum: string | null): void {
  try {
    fs.writeFileSync(cacheFile(), JSON.stringify({ minimum_version: minimum, fetched_at: new Date().toISOString() }), 'utf-8')
  } catch (err) {
    logger.debug(`Failed to cache update policy: ${err}`)
  }
}

function apply(minimum: string | null): void {
  const next: UpdateRequirement = {
    currentVersion: state.currentVersion,
    minimumVersion: minimum,
    required: isBelowMinimum(state.currentVersion, minimum),
  }
  const changed = next.required !== state.required || next.minimumVersion !== state.minimumVersion
  state = next
  if (changed && next.required) logger.warn(`This version (${next.currentVersion}) is below the minimum ${minimum}: update required`)
  const win = getWindow()
  if (win && !win.isDestroyed()) win.webContents.send('update-requirement', state)
}

/** Fetch the policy; returns undefined when it could not be read (keep the cached one). */
async function fetchMinimum(): Promise<string | null | undefined> {
  try {
    const res = await fetch(UPDATE_POLICY_URL, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    const finalUrl = new URL(res.url || UPDATE_POLICY_URL)
    if (finalUrl.protocol !== 'https:' || finalUrl.hostname !== POLICY_HOST) return undefined
    if (res.status === 404) return null // no policy published: nothing is blocked
    if (!res.ok) return undefined
    const text = await res.text()
    if (text.length > MAX_POLICY_BYTES) return undefined
    return parseUpdatePolicy(JSON.parse(text))
  } catch (err) {
    logger.debug(`Update policy not read: ${err}`)
    return undefined
  }
}

export async function refreshUpdatePolicy(): Promise<UpdateRequirement> {
  if (!app.isPackaged) {
    // Development: only a local override, so the blocking screen can be tried out.
    const override = parseUpdatePolicy({ minimum_version: process.env.TRANSCRIBEPRO_DEV_MINIMUM_VERSION || '' })
    apply(override)
    return state
  }
  const minimum = await fetchMinimum()
  if (minimum !== undefined) {
    writeCachedMinimum(minimum)
    apply(minimum)
  }
  return state
}

export function setupUpdatePolicy(getMainWindow: () => BrowserWindow | null): void {
  getWindow = getMainWindow
  state = { ...state, currentVersion: app.isPackaged ? app.getVersion() : APP_VERSION }
  if (app.isPackaged) apply(readCachedMinimum())
  ipcMain.handle('update-requirement', (event) => {
    if (!isTrustedWindowSender(event)) return { required: false, currentVersion: state.currentVersion, minimumVersion: null }
    return state
  })
  ipcMain.handle('update-requirement-refresh', (event) => {
    if (!isTrustedWindowSender(event)) return state
    return refreshUpdatePolicy()
  })
  const startup = setTimeout(() => { void refreshUpdatePolicy() }, 3_000)
  const periodic = setInterval(() => { void refreshUpdatePolicy() }, CHECK_EVERY_MS)
  startup.unref()
  periodic.unref()
  app.once('before-quit', () => {
    clearTimeout(startup)
    clearInterval(periodic)
  })
}
