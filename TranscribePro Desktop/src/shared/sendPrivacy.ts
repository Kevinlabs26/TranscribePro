/**
 * What the privacy box shows while anything is sent to the AI, built from the
 * daemon's send and receive status. The Electron shell only renders these strings.
 */
import type { StatusData } from '../types'

type Translate = (key: string, fallback: string, vars?: Record<string, string | number>) => string

export type PrivacyDirection = 'send' | 'receive'
export type SendPauseReason = 'manual' | 'locked'

export interface PrivacyRow {
  direction: PrivacyDirection
  paused: boolean
  text: string
}

export interface SendPrivacyOverlayPayload {
  rows: PrivacyRow[]
  header: string
  pauseLabel: string
  resumeLabel: string
  stopAllLabel: string
  prompt: boolean
  promptSeconds: number
  promptTitle: string
  promptDetail: string
  confirmLabel: string
}

interface Statuses {
  send?: StatusData
  receive?: StatusData
}

/** Is this direction sending audio to the AI right now (paused or not)? */
export function isCapturing(status: StatusData | undefined): boolean {
  return Boolean(status?.running && !status?.text_only)
}

function appName(status: StatusData | undefined, t: Translate): string {
  return (status?.source_label || '').trim() || t('send_privacy.app_unknown', 'the selected app')
}

/** One plain-words line: whose audio → AI → who hears it. */
export function rowText(direction: PrivacyDirection, status: StatusData | undefined, t: Translate): string {
  if (direction === 'send') {
    if (status?.paused) return t('send_privacy.row_send_paused', 'Paused · what you say no longer goes to AI')
    return status?.source_kind === 'app'
      ? t('send_privacy.row_send_app', "{app}'s audio → AI → the other party", { app: appName(status, t) })
      : t('send_privacy.row_send_mic', 'What you say → AI → the other party')
  }
  if (status?.paused) return t('send_privacy.row_receive_paused', 'Paused · call audio no longer goes to AI')
  return status?.source_kind === 'app' && status?.source_label
    ? t('send_privacy.row_receive_app', "{app}'s audio → AI → you", { app: appName(status, t) })
    : t('send_privacy.row_receive_system', 'All computer audio → AI → you')
}

export function pauseReasonMessage(reason: string | null | undefined, t: Translate): string {
  switch (reason) {
    case 'locked':
      return t('send_privacy.reason_locked', 'The screen locked, so sending to AI was paused.')
    default:
      return t('send_privacy.reason_manual', 'Paused.')
  }
}

export function buildSendPrivacyPayload(statuses: Statuses, t: Translate): SendPrivacyOverlayPayload {
  const rows: PrivacyRow[] = []
  for (const direction of ['send', 'receive'] as const) {
    const status = statuses[direction]
    if (!isCapturing(status)) continue
    rows.push({ direction, paused: status?.paused === true, text: rowText(direction, status, t) })
  }
  const allPaused = rows.length > 0 && rows.every((row) => row.paused)
  const promptSource = rows.length ? (statuses.send?.prompt_reason ? statuses.send : statuses.receive) : undefined
  const promptReason = promptSource?.prompt_reason || null
  return {
    rows,
    header: allPaused
      ? t('send_privacy.header_paused', 'All paused · no audio goes to AI')
      : t('send_privacy.header_live', 'This computer is sending audio to AI'),
    pauseLabel: t('send_privacy.pause', 'Pause'),
    resumeLabel: t('send_privacy.resume', 'Resume'),
    stopAllLabel: t('send_privacy.stop_all', 'Stop all'),
    prompt: Boolean(promptReason),
    promptSeconds: typeof promptSource?.prompt_seconds === 'number' ? promptSource.prompt_seconds : 60,
    promptTitle: t('send_privacy.prompt_title', 'Still there? Everything stops in {seconds} s', { seconds: '{seconds}' }),
    promptDetail: t('send_privacy.reason_check_in', 'While translation is on, the app asks every 5 minutes whether you are still there.'),
    confirmLabel: t('send_privacy.confirm_here', "I'm here"),
  }
}

export function stoppedReasonMessage(_reason: string | null | undefined, t: Translate): string {
  return t('send_privacy.toast_stopped', 'Everything stopped: nobody confirmed they were still there.')
}

/** Short local cue (only you hear it): falling tone on pause, rising on resume. */
export function playPrivacyCue(paused: boolean): void {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    const tones = paused ? [880, 587] : [587, 880]
    tones.forEach((freq, index) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      const start = ctx.currentTime + index * 0.16
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14)
      osc.connect(gain).connect(ctx.destination)
      osc.start(start)
      osc.stop(start + 0.15)
    })
    window.setTimeout(() => { void ctx.close() }, 800)
  } catch {
    /* a missing cue must never break the console */
  }
}
