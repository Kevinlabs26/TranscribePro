/**
 * TranscribePro - Electron main process logger
 *
 * Logs to console in dev, writes to file in production
 */

import { app } from 'electron'
import path from 'path'
import fs from 'fs'

class Logger {
  private logFile: string | null = null
  private stream: fs.WriteStream | null = null

  constructor() {
    const ignoreBrokenPipe = (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') throw error
    }
    process.stdout.on('error', ignoreBrokenPipe)
    process.stderr.on('error', ignoreBrokenPipe)

    // Always keep a logs folder (dev uses Temp\transcribepro-desktop-dev).
    const logDir = path.join(app.getPath('userData'), 'logs')
    try {
      fs.mkdirSync(logDir, { recursive: true })
    } catch {
      /* ignore */
    }
    if (app.isPackaged) {
      this.logFile = path.join(logDir, `transcribepro-electron_${this.timestamp()}.log`)
      this.stream = fs.createWriteStream(this.logFile, { flags: 'a' })
    } else {
      // Dev: still write a small electron log so “Open logs” is never empty/missing.
      this.logFile = path.join(logDir, `transcribepro-electron-dev.log`)
      try {
        this.stream = fs.createWriteStream(this.logFile, { flags: 'a' })
      } catch {
        this.stream = null
      }
    }
  }

  private timestamp(): string {
    const now = new Date()
    return now.toISOString().replace(/[:.]/g, '-').slice(0, 19)
  }

  private format(level: string, message: string): string {
    const time = new Date().toISOString().slice(11, 23)
    return `[${time}] [${level}] ${message}`
  }

  private write(level: string, message: string): void {
    const line = this.format(level, message)
    if (this.stream) {
      this.stream.write(line + '\n')
    } else {
      try {
        console.log(line)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EPIPE') throw error
      }
    }
  }

  info(message: string): void { this.write('INFO', message) }
  warn(message: string): void { this.write('WARN', message) }
  error(message: string): void { this.write('ERROR', message) }
  debug(message: string): void {
    if (!app.isPackaged) {
      this.write('DEBUG', message)
    }
  }

  destroy(): void {
    this.stream?.end()
  }
}

export const logger = new Logger()
