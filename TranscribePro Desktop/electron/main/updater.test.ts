import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  app: { isPackaged: true, once: vi.fn() },
  handle: vi.fn(), trusted: vi.fn(() => true),
  updater: null as any,
}))
vi.mock('electron', () => ({ app: mocks.app, ipcMain: { handle: mocks.handle } }))
vi.mock('electron-updater', () => ({ default: { get autoUpdater() { return mocks.updater } } }))
vi.mock('./security', () => ({ isTrustedWindowSender: mocks.trusted }))
vi.mock('./logger', () => ({ logger: { info: vi.fn(), warn: vi.fn() } }))

async function setup() {
  const module = await import('./updater')
  const send = vi.fn()
  const contents = { send }
  const sessionActive = vi.fn(() => false)
  module.setupAutoUpdater(() => ({ isDestroyed: () => false, webContents: contents }) as any, sessionActive)
  const ipc = (name: string, sender = contents) => mocks.handle.mock.calls.find(call => call[0] === name)![1]({ sender })
  return { ...module, ipc, send, sessionActive }
}

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.stubEnv('TRANSCRIBEPRO_UPDATE_FEED', '')
  mocks.app.isPackaged = true
  mocks.trusted.mockReturnValue(true)
  mocks.updater = Object.assign(new EventEmitter(), {
    setFeedURL: vi.fn(),
    checkForUpdates: vi.fn().mockResolvedValue({ updateInfo: { version: '1.0.5' } }),
    quitAndInstall: vi.fn(),
  })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

describe('installed automatic updates', () => {
  it('checks after startup and every six hours without installing on quit', async () => {
    await setup()
    expect(mocks.updater.autoDownload).toBe(true)
    expect(mocks.updater.autoInstallOnAppQuit).toBe(false)
    expect(mocks.updater.allowDowngrade).toBe(false)
    expect(mocks.updater.allowPrerelease).toBe(false)
    await vi.advanceTimersByTimeAsync(8_000)
    expect(mocks.updater.checkForUpdates).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1_000 - 8_000)
    expect(mocks.updater.checkForUpdates).toHaveBeenCalledTimes(2)
    const quit = mocks.app.once.mock.calls.find(call => call[0] === 'before-quit')![1]
    quit()
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1_000)
    expect(mocks.updater.checkForUpdates).toHaveBeenCalledTimes(2)
    expect(mocks.updater.quitAndInstall).not.toHaveBeenCalled()
  })

  it('preserves download progress and readiness for settings opened later', async () => {
    const { ipc, send } = await setup()
    mocks.updater.emit('update-available', { version: '1.0.5' })
    mocks.updater.emit('download-progress', { percent: 42.5 })
    expect(ipc('app-update-status')).toMatchObject({ event: 'progress', percent: 42.5, version: '1.0.5' })
    await ipc('app-update-check')
    expect(mocks.updater.checkForUpdates).not.toHaveBeenCalled()
    mocks.updater.emit('update-downloaded', { version: '1.0.5' })
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1_000)
    expect(ipc('app-update-status')).toMatchObject({ event: 'downloaded', version: '1.0.5' })
    expect(send).toHaveBeenLastCalledWith('app-update-status', expect.objectContaining({ event: 'downloaded' }))
    expect(mocks.updater.quitAndInstall).not.toHaveBeenCalled()
  })

  it('opens the visible installer only after explicit confirmation in the main window', async () => {
    const { ipc, sessionActive } = await setup()
    expect(ipc('app-update-install')).toEqual({ ok: false })
    mocks.updater.emit('update-downloaded', { version: '1.0.5' })
    expect(ipc('app-update-install', { send: vi.fn() })).toEqual({ ok: false })
    sessionActive.mockReturnValue(true)
    expect(ipc('app-update-install')).toEqual({ ok: false })
    expect(mocks.updater.quitAndInstall).not.toHaveBeenCalled()
    sessionActive.mockReturnValue(false)
    expect(ipc('app-update-install')).toEqual({ ok: true })
    expect(ipc('app-update-status')).toMatchObject({ event: 'installing', version: '1.0.5' })
    expect(ipc('app-update-install')).toEqual({ ok: false })
    expect(mocks.updater.quitAndInstall).toHaveBeenCalledExactlyOnceWith(false)
    expect(mocks.updater.autoRunAppAfterInstall).toBe(true)
  })

  it('surfaces installer failures with the version so the app can retry', async () => {
    const { ipc } = await setup()
    mocks.updater.emit('update-downloaded', { version: '1.0.5' })
    mocks.updater.quitAndInstall.mockImplementationOnce(() => mocks.updater.emit('error', new Error('installer unavailable')))
    expect(ipc('app-update-install')).toEqual({ ok: false })
    expect(ipc('app-update-status')).toMatchObject({ event: 'error', version: '1.0.5' })
  })

  it('coalesces manual/startup checks and retries after failure or cancellation', async () => {
    const { ipc } = await setup()
    let finish!: (value: any) => void
    mocks.updater.checkForUpdates.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const first = ipc('app-update-check')
    const second = ipc('app-update-check')
    expect(mocks.updater.checkForUpdates).toHaveBeenCalledTimes(1)
    finish({ updateInfo: { version: '1.0.5' } })
    await Promise.all([first, second])
    mocks.updater.checkForUpdates.mockRejectedValueOnce(new Error('offline'))
    expect(await ipc('app-update-check')).toMatchObject({ ok: false, message: 'offline' })
    expect(await ipc('app-update-check')).toMatchObject({ ok: true })
    mocks.updater.emit('update-available', { version: '1.0.5' })
    mocks.updater.emit('update-cancelled', { version: '1.0.5' })
    expect(await ipc('app-update-check')).toMatchObject({ ok: true })
    expect(mocks.updater.checkForUpdates).toHaveBeenCalledTimes(4)
  })

  it('rejects untrusted IPC without fetching or revealing update state', async () => {
    const { ipc } = await setup()
    mocks.trusted.mockReturnValue(false)
    expect(await ipc('app-update-check')).toMatchObject({ ok: false })
    expect(ipc('app-update-install')).toEqual({ ok: false })
    expect(ipc('app-update-status')).toEqual({ event: 'error', message: 'Untrusted sender' })
    expect(mocks.updater.checkForUpdates).not.toHaveBeenCalled()
  })

  it('does not check, download or schedule in development', async () => {
    mocks.app.isPackaged = false
    const { ipc } = await setup()
    expect(ipc('app-update-status').event).toBe('disabled')
    expect(await ipc('app-update-check')).toMatchObject({ ok: false })
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['http://updates.example/feed', 'file:///C:/feed/', 'https://placeholder-user:placeholder-secret@example.com/', 'https://example.com/#feed', 'invalid'])('refuses unsafe feed %s before any download', async feed => {
    vi.stubEnv('TRANSCRIBEPRO_UPDATE_FEED', feed)
    const { ipc } = await setup()
    expect(ipc('app-update-status').event).toBe('error')
    expect(await ipc('app-update-check')).toMatchObject({ ok: false })
    expect(mocks.updater.setFeedURL).not.toHaveBeenCalled()
    expect(mocks.updater.checkForUpdates).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('accepts HTTPS and allows local files only in development', async () => {
    vi.stubEnv('TRANSCRIBEPRO_UPDATE_FEED', 'https://updates.example/feed/')
    const { assertUpdateFeedIsSecure } = await setup()
    expect(mocks.updater.setFeedURL).toHaveBeenCalledWith({ provider: 'generic', url: 'https://updates.example/feed/' })
    mocks.app.isPackaged = false
    expect(() => assertUpdateFeedIsSecure('file:///C:/feed/', 'FEED')).not.toThrow()
  })
})
