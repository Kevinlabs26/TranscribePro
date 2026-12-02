/**
 * Source-level regression tests for useWebSocket (round 16).
 *
 * The onerror handler used to read `.reason` from the browser `Event`,
 * which is always undefined (the field belongs to `CloseEvent` on
 * `onclose`). The fix reads the right shape so a console grep for
 * `[useWebSocket] error while connecting to <url>` actually finds the
 * failure URL.
 *
 * We assert on the source rather than driving the hook, because the
 * hook needs a full React renderer (no React Testing Library is
 * installed in the desktop project).
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'useWebSocket.ts'), 'utf-8')

describe('useWebSocket onerror diagnostic', () => {
  it('logs the URL and event type, not the bogus .reason field', () => {
    expect(source).toMatch(/ws\.onerror = \(event\) =>/)
    // The old code read .reason from the wrong event type. Make sure the
    // new code reads .type and .target.url instead.
    expect(source).not.toMatch(/\(\s*event as \{ reason\?: string \}/)
    expect(source).toMatch(/target\?\.url/)
    expect(source).toMatch(/while connecting to/)
  })

  it('still has the comment that explains why .reason is wrong', () => {
    // Lock in the rationale so a future refactor cannot quietly drop it.
    expect(source).toMatch(/CloseEvent/)
    expect(source).toMatch(/onclose/)
  })
})
