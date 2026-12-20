import { describe, expect, it } from 'vitest'
import { buildSendPrivacyPayload, pauseReasonMessage, stoppedReasonMessage } from './sendPrivacy'
import type { StatusData } from '../types'

const t = (_key: string, fallback: string, vars?: Record<string, string | number>) =>
  fallback.replace(/\{(\w+)\}/g, (_m, name) => String(vars?.[name] ?? `{${name}}`))

const send = (extra: Partial<StatusData> = {}): StatusData => ({ direction: 'send', status: 'Running', running: true, ...extra })
const receive = (extra: Partial<StatusData> = {}): StatusData => ({ direction: 'receive', status: 'Running', running: true, ...extra })

describe('privacy box rows', () => {
  it('is empty when nothing captures audio', () => {
    expect(buildSendPrivacyPayload({}, t).rows).toEqual([])
    expect(buildSendPrivacyPayload({ send: send({ running: false }), receive: receive({ running: false }) }, t).rows).toEqual([])
    expect(buildSendPrivacyPayload({ send: send({ text_only: true }) }, t).rows).toEqual([])
  })

  it('shows one plain-words row per running direction, send first', () => {
    const p = buildSendPrivacyPayload({ receive: receive({ source_kind: 'app', source_label: 'chrome' }), send: send() }, t)
    expect(p.rows.map((r) => r.direction)).toEqual(['send', 'receive'])
    expect(p.rows[0].text).toBe('What you say → AI → the other party')
    expect(p.rows[1].text).toBe("chrome's audio → AI → you")
    expect(p.header).toBe('This computer is sending audio to AI')
  })

  it('names app sources and the whole system output', () => {
    expect(buildSendPrivacyPayload({ send: send({ source_kind: 'app', source_label: 'WhatsApp' }) }, t).rows[0].text)
      .toBe("WhatsApp's audio → AI → the other party")
    expect(buildSendPrivacyPayload({ receive: receive({ source_kind: 'system', source_label: '' }) }, t).rows[0].text)
      .toBe('All computer audio → AI → you')
  })

  it('marks paused rows and the all-paused header', () => {
    const one = buildSendPrivacyPayload({ send: send({ paused: true }), receive: receive() }, t)
    expect(one.rows[0]).toMatchObject({ paused: true, text: 'Paused · what you say no longer goes to AI' })
    expect(one.header).toBe('This computer is sending audio to AI')
    const all = buildSendPrivacyPayload({ send: send({ paused: true }), receive: receive({ paused: true }) }, t)
    expect(all.header).toBe('All paused · no audio goes to AI')
  })

  it('explains each pause reason', () => {
    expect(pauseReasonMessage('locked', t)).toContain('screen locked')
    expect(pauseReasonMessage('manual', t)).toBe('Paused.')
  })
})

describe('presence check', () => {
  it('counts down to stopping everything, whichever direction is on', () => {
    const both = buildSendPrivacyPayload({ send: send({ prompt_reason: 'check_in', prompt_seconds: 42 }), receive: receive() }, t)
    expect(both).toMatchObject({ prompt: true, promptSeconds: 42, confirmLabel: "I'm here" })
    expect(both.promptTitle).toBe('Still there? Everything stops in {seconds} s')
    expect(both.promptDetail).toContain('every 5 minutes')
    const receiveOnly = buildSendPrivacyPayload({ receive: receive({ prompt_reason: 'check_in' }) }, t)
    expect(receiveOnly).toMatchObject({ prompt: true, promptSeconds: 60 })
  })

  it('has no prompt otherwise', () => {
    expect(buildSendPrivacyPayload({ send: send(), receive: receive() }, t).prompt).toBe(false)
  })

  it('says why everything stopped', () => {
    expect(stoppedReasonMessage('check_in', t)).toContain('nobody confirmed')
  })
})
