/**
 * Compact floating indicator shown when live capture is running while the main
 * window is minimized or behind other applications.
 */

import React, { useEffect, useState } from 'react'
import { useTranslation } from '../i18n'
import type { RecordingIndicatorStatus } from '../types'
import { StopIcon } from '../components/Icons'

function formatElapsed(startedAt: number, nowMs: number): string {
  if (!startedAt || nowMs <= startedAt) return '00:00'
  const totalSec = Math.floor((nowMs - startedAt) / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export const RecordingIndicatorPage: React.FC = () => {
  const { t } = useTranslation()
  const [status, setStatus] = useState<RecordingIndicatorStatus>({
    receiving: false,
    sending: false,
    startedAt: 0,
  })
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background
    const prevBodyBg = document.body.style.background
    document.documentElement.style.background = 'transparent'
    document.body.style.background = 'transparent'
    return () => {
      document.documentElement.style.background = prevHtmlBg
      document.body.style.background = prevBodyBg
    }
  }, [])

  useEffect(() => {
    const unsub = window.electronAPI?.onRecordingIndicatorStatus?.((next) => {
      setStatus(next)
      setNowMs(Date.now())
    })
    window.electronAPI?.requestRecordingIndicatorStatus?.()
    return () => { unsub?.() }
  }, [])

  const isActive = status.receiving || status.sending
  useEffect(() => {
    if (!isActive || !status.startedAt) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [isActive, status.startedAt])

  const label = status.receiving && status.sending
    ? t('privacy.indicator_both', 'Recording')
    : status.receiving
      ? t('privacy.indicator_receiving', 'Listening')
      : status.sending
        ? t('privacy.indicator_sending', 'Speaking')
        : t('privacy.indicator_idle', 'Stopped')

  return (
    <div className="rec-indicator-root">
      <div className="rec-indicator-pill" title={t('privacy.indicator_drag_hint', 'Drag dot to move')}>
        <span className="rec-indicator-drag" aria-hidden="true">
          <span className="rec-indicator-dot" />
        </span>
        <button
          type="button"
          className="rec-indicator-main"
          onClick={() => window.electronAPI?.focusMainWindow?.()}
          title={t('privacy.indicator_focus_hint', 'Click to bring main window to front')}
        >
          <span className="rec-indicator-label">{label}</span>
          <span className="rec-indicator-time">{formatElapsed(status.startedAt, nowMs)}</span>
        </button>
        <button
          type="button"
          className="rec-indicator-stop"
          onClick={() => window.electronAPI?.stopAllFromIndicator?.()}
          title={t('privacy.indicator_stop', 'Stop')}
          aria-label={t('privacy.indicator_stop', 'Stop')}
        >
          <StopIcon size={10} />
          <span>{t('privacy.indicator_stop', 'Stop')}</span>
        </button>
      </div>
    </div>
  )
}
