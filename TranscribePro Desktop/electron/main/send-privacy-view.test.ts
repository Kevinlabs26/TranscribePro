import { describe, expect, it } from 'vitest'
import {
  ALERT_BG,
  LIVE_BG,
  PAUSED_BG,
  bannerHtml,
  boxHeight,
  levelToLoudness,
  overlayColor,
  parseBannerAction,
  sanitizeOverlayState,
} from './send-privacy-view'

const row = (direction: string, paused = false, text = 'x') => ({ direction, paused, text })

describe('privacy box view', () => {
  it('treats malformed input as nothing running', () => {
    for (const raw of [null, undefined, 'x', 1, {}, { rows: 'no' }, { rows: [{ direction: 'other' }] }]) {
      const s = sanitizeOverlayState(raw)
      expect(s.sending).toBe(false)
      expect(s.prompt).toBe(false)
    }
  })

  it('keeps one row per direction, send first, clipped and without control characters', () => {
    const s = sanitizeOverlayState({ rows: [row('receive'), row('send', false, 'a\u0000b'.padEnd(300, 'c')), row('send')] })
    expect(s.rows.map((r) => r.direction)).toEqual(['send', 'receive'])
    expect(s.rows[0].text).not.toMatch(/\u0000/)
    expect(s.rows[0].text.length).toBeLessThanOrEqual(120)
  })

  it('is pale red while anything goes out, grey only when everything is paused', () => {
    expect(overlayColor(sanitizeOverlayState({ rows: [row('send'), row('receive', true)] }))).toBe(LIVE_BG)
    const allPaused = sanitizeOverlayState({ rows: [row('send', true), row('receive', true)] })
    expect(allPaused.paused).toBe(true)
    expect(overlayColor(allPaused)).toBe(PAUSED_BG)
    expect(overlayColor(sanitizeOverlayState({ rows: [row('receive')], prompt: true }))).toBe(LIVE_BG)
  })

  it('flashes the box (no screen frame) during a presence check', () => {
    const html = bannerHtml()
    expect(html).toContain('#box.prompt{animation:alarm')
    expect(html).toContain(ALERT_BG)
  })

  it('caps the countdown', () => {
    expect(sanitizeOverlayState({ rows: [row('send')], prompt: true, promptSeconds: 99999 }).promptSeconds).toBe(600)
    expect(sanitizeOverlayState({ rows: [row('send')], prompt: true, promptSeconds: -5 }).promptSeconds).toBe(0)
  })

  it('grows with the number of rows', () => {
    expect(boxHeight(2)).toBeGreaterThan(boxHeight(1))
    expect(boxHeight(0)).toBe(boxHeight(1))
  })

  it('maps loudness so quiet speech is visible and silence stays flat', () => {
    expect(levelToLoudness(0)).toBe(0)
    expect(levelToLoudness(0.001)).toBe(0)
    expect(levelToLoudness(0.005)).toBeGreaterThan(0.3)
    expect(levelToLoudness(0.5)).toBe(1)
    expect(levelToLoudness(Number.NaN)).toBe(0)
  })

  it('parses only well-formed box actions', () => {
    expect(parseBannerAction('act:pause-send:3')).toEqual({ action: 'pause', direction: 'send' })
    expect(parseBannerAction('act:resume-receive:4')).toEqual({ action: 'resume', direction: 'receive' })
    expect(parseBannerAction('act:drag-start:5')).toEqual({ action: 'drag-start' })
    expect(parseBannerAction('act:drag-end:6')).toEqual({ action: 'drag-end' })
    expect(parseBannerAction('act:confirm:5')).toEqual({ action: 'confirm' })
    expect(parseBannerAction('act:stopall:6')).toEqual({ action: 'stopall' })
    for (const bad of ['act:pause:1', 'act:pause-other:1', 'act:stop:1', 'act:confirm', 'x act:confirm:1', '']) {
      expect(parseBannerAction(bad)).toBeNull()
    }
  })

  it('page: square, no shadow, CSP locked, mic + speaker icons, level per direction', () => {
    const html = bannerHtml()
    expect(html).toContain("default-src 'none'")
    expect(html).not.toMatch(/border-radius:\s*[1-9][^;]*;[^}]*#box|box-shadow/)
    expect(html).toContain('window.level=function(dir,x)')
    expect(html).toContain('ICONS={send:')
    expect(html).not.toContain('canvas')
    // window.level is the page API: no page variable may shadow it
    expect(html).not.toMatch(/var [^;]*\blevel\s*=/)
  })
})
