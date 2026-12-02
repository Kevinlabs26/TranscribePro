/**
 * Source-level regression tests for App.tsx race-condition fix (round 16).
 *
 * The setLanguage / setAppTheme handlers in the Sidebar component used
 * to snapshot `previousLocale = locale` at call time. When the user
 * clicked two language buttons in quick succession, the second click's
 * snapshot captured the FIRST click's optimistic value, so a failed
 * first request would rewind the UI to the wrong language after the
 * second click had already advanced past it.
 *
 * The fix uses a per-action sequence ref: only the LATEST in-flight
 * request is allowed to roll back.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'App.tsx'), 'utf-8')

describe('App.tsx race condition fix', () => {
  it('has a per-action sequence ref (localeRequestSeq or themeRequestSeq)', () => {
    expect(source).toMatch(/localeRequestSeq\s*=\s*useRef\(0\)/)
    expect(source).toMatch(/themeRequestSeq\s*=\s*useRef\(0\)/)
  })

  it('setLanguage only rolls back if it is still the latest request', () => {
    // Find the body of setLanguage and assert on the rollback guard.
    const match = source.match(/const setLanguage = async \([^{]*=>\s*\{([\s\S]*?)\n  \}/)
    expect(match, 'setLanguage not found in App.tsx').toBeTruthy()
    const body = match?.[1] ?? ''
    expect(body).toMatch(/localeRequestSeq\.current === seq/)
    // The seq variable must be incremented at the top, not after the API call.
    expect(body).toMatch(/\+\+localeRequestSeq\.current/)
  })

  it('setAppTheme only rolls back if it is still the latest request', () => {
    const match = source.match(/const setAppTheme = async \([^{]*=>\s*\{([\s\S]*?)\n  \}/)
    expect(match, 'setAppTheme not found in App.tsx').toBeTruthy()
    const body = match?.[1] ?? ''
    expect(body).toMatch(/themeRequestSeq\.current === seq/)
    expect(body).toMatch(/\+\+themeRequestSeq\.current/)
  })

  it('does not roll back a stale request (only the latest in-flight call wins)', () => {
    // The setLocale(previousLocale) rollback line must appear ONLY after
    // the `if (localeRequestSeq.current === seq)` guard, so a slow first
    // response cannot rewind the UI after a faster second click already
    // moved on. We assert the line occurs AFTER the seq check.
    const idxGuard = source.indexOf('if (localeRequestSeq.current === seq)')
    const idxRollback = source.indexOf('setLocale(previousLocale)')
    expect(idxGuard).toBeGreaterThan(0)
    expect(idxRollback).toBeGreaterThan(idxGuard)

    const idxThemeGuard = source.indexOf('if (themeRequestSeq.current === seq)')
    const idxThemeRollback = source.indexOf('setTheme(previousTheme)')
    expect(idxThemeGuard).toBeGreaterThan(0)
    expect(idxThemeRollback).toBeGreaterThan(idxThemeGuard)
  })
})
