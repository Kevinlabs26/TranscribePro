import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'App.tsx'),
  'utf-8',
)

describe('TitleBar window controls', () => {
  it('does not close the window after a successful IPC action', () => {
    expect(source).not.toMatch(/electronAPI\?\.[a-z]+\?\.\(\)\s*\|\|\s*window\.close/)
    expect(source).toContain('if (window.electronAPI?.minimize) window.electronAPI.minimize(); else window.close()')
    expect(source).toContain('if (window.electronAPI?.maximize) window.electronAPI.maximize(); else window.close()')
    expect(source).toContain('if (window.electronAPI?.close) window.electronAPI.close(); else window.close()')
  })
})
