/**
 * TranscribePro - Python Daemon process manager
 *
 * Responsibilities:
 * 1. Locate Python runtime (dev: venv/system; prod: PyInstaller exe)
 * 2. Start Uvicorn subprocess (core.server)
 * 3. Checking (GET /api/settings), 
 * 4. 
 * 5. Close
 */

import { spawn, ChildProcess } from 'child_process'
import { randomBytes } from 'crypto'
import path from 'path'
import { app } from 'electron'
import { logger } from './logger'
import { isProjectDaemonProcess } from './security'
import { DAEMON_PORT } from '../../src/shared/constants'

// Node 18+ fetch (Electron 31 Node 20)
const nodeFetch = globalThis.fetch

export const DAEMON_TOKEN = randomBytes(32).toString('hex')
const HEALTH_CHECK_URL = `http://127.0.0.1:${DAEMON_PORT}/api/settings`
const HEALTH_CHECK_TIMEOUT_MS = 20_000
const MAX_RESTART_ATTEMPTS = 5
const RESTART_BACKOFF_MS = 2_000

type DaemonFailureListener = (info: { attempts: number; maxAttempts: number; message: string }) => void

export class PythonDaemon {
  private proc: ChildProcess | null = null
  private healthTimer: ReturnType<typeof setInterval> | null = null
  /** Pending crash-recovery respawn timer. Must be cleared in stop() so the
   *  daemon does not reappear after the user quits. */
  private restartTimer: ReturnType<typeof setTimeout> | null = null
  private restartAttempts = 0
  private isStopping = false
  /** In-flight restart, if any 鈥?health checks and extra restart calls join it instead of racing. */
  private restarting: Promise<void> | null = null
  private failureListener: DaemonFailureListener | null = null

  /** Notify main window / UI when restarts are exhausted */
  onFailure(listener: DaemonFailureListener | null): void {
    this.failureListener = listener
  }

 /** Project root */
  private get projectRoot(): string {
    if (app.isPackaged) {
 // : extraResources 
      return process.resourcesPath
    }
 // : (package.json )
    return path.resolve(app.getAppPath())
  }

 /** Python */
  private get pythonExe(): string {
    if (process.platform === 'darwin') {
      return app.isPackaged
        ? path.join(process.resourcesPath, 'python', 'bin', 'python3')
        : 'python3'
    }
    if (app.isPackaged) {
 // : PyInstaller daemon Python
      const bundled = path.join(process.resourcesPath, 'transcribepro-daemon.exe')
      const fs = require('fs')
      if (fs.existsSync(bundled)) {
        return bundled
      }
 // resources python
      const pyEmbed = path.join(process.resourcesPath, 'python', 'python.exe')
      if (fs.existsSync(pyEmbed)) {
        return pyEmbed
      }
      return 'transcribepro-daemon.exe'
    }

    const fs = require('fs')
    const runtimePython = path.resolve(this.projectRoot, '.runtime', 'python314', 'python.exe')
    if (fs.existsSync(runtimePython)) {
      return runtimePython
    }

 // : venv Python
    const venvPython = path.resolve(this.projectRoot, '.venv', 'Scripts', 'python.exe')
    if (fs.existsSync(venvPython)) {
      return venvPython
    }
 return 'python' // PATH
  }

 /** Python daemon */
  async start(): Promise<void> {
    if (this.proc) {
      logger.warn('Python daemon already running, skipping start()')
      return
    }

    this.isStopping = false
    this.restartAttempts = 0

    await this.spawnDaemon()
    try {
      await this.waitForHealth()
    } catch (err) {
      // spawnDaemon already started the child, but waitForHealth
      // timed out (daemon never became healthy). Without cleanup
      // this.proc would still point at the live child, the next
      // start() would early-return (line 90-93), and the leaked
      // process would hold the port indefinitely. Kill the spawned
      // child before re-throwing so the next start() can respawn
      // from a clean state.
      logger.error(`Daemon failed to become healthy; cleaning up: ${err}`)
      const spawned = this.proc as ChildProcess | null
      this.proc = null
      if (spawned) {
        try {
          spawned.kill('SIGKILL')
        } catch (killErr) {
          logger.warn(`Failed to kill unhealthy daemon: ${killErr}`)
        }
      }
      throw err
    }
    this.startHealthCheck()

 logger.info('Python Daemon ')
  }

 /** */
  private async spawnDaemon(): Promise<void> {
    // In development environment on Windows, ensure port is not occupied by stale python processes
    if (!app.isPackaged && process.platform === 'win32') {
      try {
        const { execSync, execFileSync } = require('child_process')
        const portStr = String(DAEMON_PORT)
        const cmd = `netstat -ano | findstr :${portStr} | findstr LISTENING`
        const netstatOutput = execSync(cmd, { encoding: 'utf8', timeout: 2000 })
        const lines = netstatOutput.trim().split('\n')
        for (const line of lines) {
          const parts = line.trim().split(/\s+/)
          const pid = parts[parts.length - 1]
          if (/^[1-9]\d*$/.test(pid)) {
            const processInfo = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
              `Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}' | Select-Object ExecutablePath,CommandLine | ConvertTo-Json -Compress`],
            { encoding: 'utf8', timeout: 3000, windowsHide: true })
            if (isProjectDaemonProcess(JSON.parse(processInfo), this.pythonExe)) {
              execFileSync('taskkill.exe', ['/f', '/pid', pid], { timeout: 2000, windowsHide: true })
              logger.info(`Successfully killed residual python process ${pid}`)
            } else {
              logger.warn(`Port ${portStr} is occupied by an unrecognized process (PID: ${pid}); leaving it running`)
            }
          }
        }
      } catch (e) {
        // netstat throws error when no match found, which is expected.
      }
    }

    const exe = this.pythonExe
    const root = this.projectRoot

 // PyInstaller exe ( .py )
    const isBundled = path.basename(exe) === 'transcribepro-daemon.exe'

    const args = isBundled
 ? [] // PyInstaller exe
      : ['-I', '-B', '-c', `import sys, runpy; sys.path.insert(0, ${JSON.stringify(root)}); runpy.run_module("core.server", run_name="__main__")`]

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONPATH: root,
      PYTHONUNBUFFERED: '1',
      TRANSCRIBEPRO_DAEMON_PORT: String(DAEMON_PORT),
      TRANSCRIBEPRO_DAEMON_TOKEN: DAEMON_TOKEN,
      TRANSCRIBEPRO_DATA_DIR: app.getPath('userData'),
    }

 logger.info(` Python Daemon: ${exe} ${args.join(' ')}`)
    logger.info(`  cwd: ${root}`)
    logger.info(`  PYTHONPATH: ${root}`)

    this.proc = spawn(exe, args, {
      cwd: root,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })

 // 
    // Force UTF-8 decoding. On Windows, Node defaults to the system code page
    // (cp936 / cp1252) which mangles non-ASCII log lines. Python's daemon
    // emits UTF-8 to stdout/stderr, so we decode explicitly to keep CJK
    // characters readable in the Electron log.
    const decode = (data: Buffer): string =>
      data.toString('utf8').replace(/\uFFFD/g, '?')

    this.proc.stdout?.on('data', (data: Buffer) => {
      for (const line of decode(data).trim().split('\n')) {
        logger.info(`[daemon] ${line}`)
      }
    })

    this.proc.stderr?.on('data', (data: Buffer) => {
      for (const line of decode(data).trim().split('\n')) {
 // uvicorn stderr, 
        if (line.includes('ERROR') || line.includes('Traceback') || line.includes('Error')) {
          logger.error(`[daemon] ${line}`)
        } else {
          logger.info(`[daemon] ${line}`)
        }
      }
    })

    this.proc.on('exit', (code, signal) => {
      const reason = code !== null ? `exit code ${code}` : `signal ${signal}`
 logger.warn(`Python Daemon : ${reason}`)

      if (!this.isStopping) {
        this.handleCrash()
      }
      this.proc = null
    })

    this.proc.on('error', (err) => {
 logger.error(`Python Daemon : ${err.message}`)
      if (!this.isStopping) {
        this.handleCrash()
      }
    })
  }

 /** Checking */
  private waitForHealth(): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false

      const timeout = setTimeout(() => {
        settled = true
 reject(new Error(`Daemon Checking (${HEALTH_CHECK_TIMEOUT_MS}ms)`))
      }, HEALTH_CHECK_TIMEOUT_MS)

      const poll = async () => {
        if (settled) return
        try {
          const controller = new AbortController()
          const timeoutId = setTimeout(() => controller.abort(), 2000)
          const res = await nodeFetch(HEALTH_CHECK_URL, {
            method: 'GET',
            headers: { 'X-TranscribePro-Token': DAEMON_TOKEN },
            signal: controller.signal,
          })
          clearTimeout(timeoutId)
          if (res.ok) {
            settled = true
            clearTimeout(timeout)
            resolve()
            return
          }
        } catch {
 // , 
        }
        if (!settled) setTimeout(poll, 200)
      }
      poll()
    })
  }

 /** Checking ( 15 ) */
  private startHealthCheck(): void {
    this.healthTimer = setInterval(async () => {
      // Skip while a restart is already in flight (mutex in restart()).
      if (this.isStopping || this.restarting || !this.proc) return

      try {
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), 3000)
        const res = await nodeFetch(HEALTH_CHECK_URL, {
          headers: { 'X-TranscribePro-Token': DAEMON_TOKEN },
          signal: controller.signal,
        })
        clearTimeout(timeoutId)
        if (!res.ok) {
 logger.warn(`Daemon Checking ${res.status}, `)
          this.restart()
        }
      } catch {
 logger.warn('Daemon Checking (), ')
        this.restart()
      }
    }, 15_000)
  }

 /** */
  private handleCrash(): void {
    if (this.isStopping) return

    this.restartAttempts++
    if (this.restartAttempts > MAX_RESTART_ATTEMPTS) {
      const message =
        `Local engine failed after ${MAX_RESTART_ATTEMPTS} restart attempts. ` +
        `Use Reconnect in the app, or quit and start TranscribePro again.`
      logger.error(message)
      try {
        this.failureListener?.({
          attempts: this.restartAttempts,
          maxAttempts: MAX_RESTART_ATTEMPTS,
          message,
        })
      } catch (err) {
        logger.error(`Daemon failure listener error: ${err}`)
      }
      return
    }

    const delay = RESTART_BACKOFF_MS * Math.pow(2, this.restartAttempts - 1)
    logger.info(`Waiting ${delay}ms before restart attempt #${this.restartAttempts}`)

    // Mark the respawn as in-flight so the 15s health-check tick
    // (which runs in parallel) doesn't fire `restart()` and start a
    // second spawn while this one is still pending. Without the
    // mutex the health check would see a not-yet-ready daemon and
    // call stop()+start(), double-spawning the python child.
    this.restarting = (async () => {
      try {
        // Track the timer so stop() can cancel it. Without this, a
        // pending respawn will fire after the user quits and re-spawn
        // the daemon, leaving an orphaned python process holding the
        // port.
        await new Promise<void>((resolve) => {
          this.restartTimer = setTimeout(() => {
            this.restartTimer = null
            resolve()
          }, delay)
        })
        if (this.isStopping) return
        try {
          await this.spawnDaemon()
          await this.waitForHealth()
 // ,
          this.restartAttempts = 0
          logger.info('Daemon recovered successfully')
        } catch (err) {
          logger.error(`Daemon respawn failed: ${err}`)
        }
      } finally {
        this.restarting = null
      }
    })()
  }

 /** daemon */
  async restart(): Promise<void> {
    // Mutex: overlapping restarts (health-check tick during a slow restart)
    // used to stop/spawn concurrently and corrupt state. Join any in-flight
    // restart instead of starting a second one.
    if (this.restarting) {
      logger.info('Daemon restart already in progress — joining')
      return this.restarting
    }
    this.restarting = (async () => {
      try {
        logger.info('Restarting Python Daemon...')
        await this.stop()
        // Grace period so the port is released before rebinding.
        await new Promise((r) => setTimeout(r, 1000))
        await this.start()
      } finally {
        this.restarting = null
      }
    })()
    return this.restarting
  }

 /** Close daemon */
  async stop(): Promise<void> {
    this.isStopping = true

 // StopChecking
    if (this.healthTimer) {
      clearInterval(this.healthTimer)
      this.healthTimer = null
    }

    // Cancel any pending crash-recovery respawn. Without this the timer
    // would fire after the user quits and re-spawn the daemon, leaving
    // an orphaned python process holding port 18321.
    if (this.restartTimer) {
      clearTimeout(this.restartTimer)
      this.restartTimer = null
    }

    if (!this.proc) {
      logger.info('Daemon already stopped, nothing to do')
      return
    }

 // 1. HTTP Close
    try {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 2000)
      await nodeFetch(`http://127.0.0.1:${DAEMON_PORT}/api/shutdown`, {
        method: 'POST',
        headers: { 'X-TranscribePro-Token': DAEMON_TOKEN },
        signal: controller.signal,
      })
      clearTimeout(timeoutId)
    } catch {
 // , SIGTERM
    }

 // 2. 
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
 // 3. SIGKILL
        if (this.proc) {
 logger.warn('Daemon 5 , SIGKILL')
          this.proc.kill('SIGKILL')
        }
        resolve()
      }, 5000)

      if (this.proc) {
        // once: repeated stop() calls must not pile exit listeners on the
        // same child process.
        this.proc.once('exit', () => {
          clearTimeout(timeout)
          resolve()
        })
        // On Windows, `child.kill('SIGTERM')` is implemented as TerminateProcess
        // which is equivalent to SIGKILL and never gives the daemon a chance to
        // flush SQLite / save settings. Use `taskkill /pid <pid> /T` without
        // /F, which sends WM_CLOSE to GUI processes and lets console
        // processes handle CTRL_CLOSE_EVENT so they can shut down cleanly.
        if (process.platform === 'win32' && this.proc.pid) {
          try {
            const { spawn: spawnSync } = require('child_process')
            spawnSync('taskkill', ['/pid', String(this.proc.pid), '/T'], {
              stdio: 'ignore',
              windowsHide: true,
            })
          } catch (err) {
            logger.warn(`taskkill failed, falling back to SIGTERM: ${err}`)
            this.proc.kill('SIGTERM')
          }
        } else {
          this.proc.kill('SIGTERM')
        }
      } else {
        clearTimeout(timeout)
        resolve()
      }
    })

    this.proc = null
    this.restartAttempts = 0
    logger.info('Python Daemon Stopped')
  }

 /** Checking daemon */
  get isRunning(): boolean {
    return this.proc !== null && !this.proc.killed
  }
}

// 
export const pythonDaemon = new PythonDaemon()
