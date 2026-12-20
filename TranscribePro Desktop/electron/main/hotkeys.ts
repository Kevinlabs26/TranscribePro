/**
 * TranscribePro - Global hotkey manager
 *
 * Registers system-level hotkeys via Electron globalShortcut
 * Hotkeys are sent to renderer via IPC
 * Supports loading custom hotkeys from file
 */

import { globalShortcut, BrowserWindow, ipcMain } from 'electron'
import { logger } from './logger'
import fs from 'fs'
import path from 'path'
import { app } from 'electron'

export interface HotkeyBinding {
 /** Hotkeys, 'CommandOrControl+Shift+R' */
  accelerator: string
 /** , */
  action: string
 /** */
  description: string
}

/** */
const DEFAULT_HOTKEYS: HotkeyBinding[] = [
 { accelerator: 'CommandOrControl+Shift+R', action: 'toggle_receive', description: 'Toggle receive' },
 { accelerator: 'CommandOrControl+Shift+S', action: 'toggle_send', description: 'Toggle microphone captions' },
  { accelerator: 'CommandOrControl+Shift+T', action: 'toggle_subtitle', description: 'Toggle floating subtitles' },
  { accelerator: 'CommandOrControl+Shift+Space', action: 'toggle_all',  description: 'Toggle all translation' },
  { accelerator: 'CommandOrControl+Alt+P', action: 'toggle_send_pause', description: 'Pause / resume sending to the other party' },
]

/** settings.json hotkey_xxx Electron accelerator */
const HOTKEY_SETTING_MAP: Record<string, { action: string; description: string }> = {
 hotkey_toggle_receive: { action: 'toggle_receive', description: 'Toggle receive' },
 hotkey_toggle_send: { action: 'toggle_send', description: 'Toggle microphone captions' },
  hotkey_toggle_subtitle: { action: 'toggle_subtitle', description: 'Toggle floating subtitles' },
  hotkey_toggle_all:      { action: 'toggle_all',      description: 'Toggle all translation' },
  hotkey_toggle_send_pause: { action: 'toggle_send_pause', description: 'Pause / resume sending to the other party' },
}

/** Python (ctrl+shift+r) → Electron (CommandOrControl+Shift+R) */
function toElectronAccelerator(pythonKey: string): string | null {
  // Split on `+` and drop empty parts. Without filtering, an input
  // like `+a` or `ctrl++` produces malformed accelerators that
  // Electron silently fails to register, leaving the user wondering
  // why their hotkey never works.
  const parts = pythonKey
    .toLowerCase()
    .split('+')
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
  if (parts.length === 0) {
    return null
  }
  // Electron's globalShortcut accepts names like `A`-`Z`, `0`-`9`,
  // `F1`-`F24`, or one of the named keys below. Reject anything
  // that doesn't match so a typo (`ctrl+shft+r`) doesn't produce
  // a useless `Ctrl+Shft+R` accelerator that registers as nothing.
  const KEY_RE = /^[a-z0-9]$|^f([1-9]|1\d|2[0-4])$|^(tab|enter|escape|backspace|delete|insert|home|end|pageup|pagedown|up|down|left|right|numlock|capslock|printscreen|scrolllock|pause|num0|num1|num2|num3|num4|num5|num6|num7|num8|num9|numdec|numadd|numsub|nummult|numdiv|minus|plus|equal|comma|period|slash|backslash|semicolon|quote|backquote|bracketleft|bracketright)$/
  const mapped: string[] = []
  for (const raw of parts) {
    let mappedPart: string
    if (raw === 'ctrl') mappedPart = 'CommandOrControl'
    else if (raw === 'shift') mappedPart = 'Shift'
    else if (raw === 'alt') mappedPart = 'Alt'
    else if (raw === 'space') mappedPart = 'Space'
    else if (raw === 'super' || raw === 'meta' || raw === 'cmd' || raw === 'win') {
      // 'cmd' is Mac-only, 'super'/'win' is not supported by
      // globalShortcut on most platforms. Map cmd to CommandOrControl
      // and reject super/win outright.
      if (raw === 'cmd') mappedPart = 'CommandOrControl'
      else return null
    } else if (KEY_RE.test(raw)) {
      mappedPart = raw.charAt(0).toUpperCase() + raw.slice(1)
    } else {
      return null
    }
    mapped.push(mappedPart)
  }
  // The accelerator must end in a non-modifier key. Otherwise the
  // binding is just a modifier chord, which Electron does not
  // support for globalShortcut.
  const last = mapped[mapped.length - 1]
  if (last === 'CommandOrControl' || last === 'Shift' || last === 'Alt') {
    return null
  }
  return mapped.join('+')
}

/** Electron → Python （，） */
export function fromElectronAccelerator(acc: string): string {
  return acc
    .replace(/CommandOrControl/gi, 'ctrl')
    .replace(/Control/gi, 'ctrl')
    .replace(/Shift/gi, 'shift')
    .replace(/Alt/gi, 'alt')
    .toLowerCase()
}

export class HotkeyManager {
  private mainWindow: BrowserWindow | null = null
  private bindings: HotkeyBinding[] = []
  private _enabled = false

  init(mainWindow: BrowserWindow): void {
    this.mainWindow = mainWindow
  }

 /** settings.json Hotkeys */
  private loadFromSettings(): HotkeyBinding[] {
    const resolved = path.join(app.getPath('userData'), 'config', 'settings.json')
    if (!fs.existsSync(resolved)) {
      logger.warn('settings.json not found, using default hotkeys')
      return DEFAULT_HOTKEYS
    }
    try {
      // The Python side rewrites this file via tmp+fsync+os.replace, so a
      // concurrent write could in theory be observed as empty/partial bytes.
      // JSON.parse would throw on that; retry up to 3 times with a small
      // backoff before giving up. The file is tiny so a busy-wait is fine.
      let data: Record<string, unknown> = {}
      let lastError: unknown = null
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const raw = fs.readFileSync(resolved, 'utf-8')
          const parsed = JSON.parse(raw)
          if (parsed && typeof parsed === 'object') {
            data = parsed as Record<string, unknown>
            break
          }
        } catch (err) {
          lastError = err
          // 5ms / 15ms / 30ms
          const wait = 5 * Math.pow(3, attempt)
          const busyUntil = Date.now() + wait
          while (Date.now() < busyUntil) {
            /* spin */
          }
        }
      }
      if (Object.keys(data).length === 0 && lastError) {
        throw lastError
      }
      return this.buildBindingsFromSettings(data)
    } catch (e) {
      logger.warn(`Failed to load hotkey settings: ${e}`)
      return DEFAULT_HOTKEYS
    }
  }

  /**
   * Build hotkey bindings from a parsed settings object. Public so tests can
   * exercise the mapping without going through the filesystem.
   */
  private buildBindingsFromSettings(data: Record<string, unknown>): HotkeyBinding[] {
    try {
      const bindings: HotkeyBinding[] = []
      const skipped: string[] = []
      for (const [key, meta] of Object.entries(HOTKEY_SETTING_MAP)) {
        const pythonKey = data[key]
        if (pythonKey && typeof pythonKey === 'string') {
          const accelerator = toElectronAccelerator(pythonKey)
          if (accelerator) {
            bindings.push({
              accelerator,
              action: meta.action,
              description: meta.description,
            })
          } else {
            // The user typed a hotkey we cannot represent in Electron
            // (e.g. "super+r", "ctrl+shft+r", "ctrl+"). Skip this one
            // and keep the other bindings; surface the reason in the
            // log so the user can see it in diagnostics.
            skipped.push(`${key}="${pythonKey}"`)
          }
        }
      }
      if (skipped.length > 0) {
        logger.warn(`Skipped invalid hotkey bindings: ${skipped.join(', ')}`)
      }
      return bindings.length > 0 ? bindings : DEFAULT_HOTKEYS
    } catch (e) {
      logger.warn(`Failed to build hotkey bindings: ${e}`)
      return DEFAULT_HOTKEYS
    }
  }

 /** Hotkeys */
  registerAll(bindings?: HotkeyBinding[]): void {
    this.unregisterAll()

 // bindings， settings.json 
    this.bindings = bindings ?? this.loadFromSettings()

    for (const binding of this.bindings) {
      try {
        const registered = globalShortcut.register(binding.accelerator, () => {
 logger.debug(`: ${binding.accelerator} -> ${binding.action}`)
          this.sendAction(binding.action)
        })

        if (registered) {
 logger.info(`: ${binding.accelerator} (${binding.description})`)
        } else {
 logger.warn(` (): ${binding.accelerator}`)
        }
      } catch (err) {
 logger.error(` ${binding.accelerator}: ${err}`)
      }
    }

    this._enabled = true
  }

 /** Hotkeys */
  unregisterAll(): void {
    globalShortcut.unregisterAll()
    this._enabled = false
  }

 /** Checking */
  get enabled(): boolean {
    return this._enabled
  }

 /** */
  getBindings(): HotkeyBinding[] {
    return [...this.bindings]
  }

 /** IPC */
  private sendAction(action: string): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('hotkey-action', action)
    }
  }

  destroy(): void {
    this.unregisterAll()
    this.mainWindow = null
  }
}

export const hotkeyManager = new HotkeyManager()
