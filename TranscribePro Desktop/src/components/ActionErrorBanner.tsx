import React, { useState } from 'react'
import { useTranslation } from '../i18n'
import { api } from '../api/client'
import { classifyError, type ErrorActionId, type SettingsTabHint } from '../shared/errorMap'

interface Props {
  rawMessage: string
  code?: string | null
  connected?: boolean
  onDismiss: () => void
  onRetryStart?: () => void
  onRetryDaemon?: () => void
  /** Prefer opening a specific settings tab */
  onOpenApi?: (tab?: SettingsTabHint) => void
  onOpenSettings?: (tab?: SettingsTabHint) => void
}

export const ActionErrorBanner: React.FC<Props> = ({
  rawMessage,
  code,
  connected = true,
  onDismiss,
  onRetryStart,
  onRetryDaemon,
  onOpenApi,
  onOpenSettings,
}) => {
  const { t } = useTranslation()
  const [diagMsg, setDiagMsg] = useState('')
  const effectiveRaw = !connected && !rawMessage
    ? 'Engine disconnected'
    : rawMessage
  const classified = classifyError(effectiveRaw, !connected && !code ? 'daemon' : code)

  const title = t(classified.titleKey, classified.titleFallback)
  const detail = t(classified.messageKey, classified.messageFallback)
  const showRaw =
    rawMessage &&
    rawMessage.length < 240 &&
    rawMessage !== classified.messageFallback &&
    !detail.includes(rawMessage.slice(0, 40))

  const copyDiagnostics = async () => {
    try {
      const pack = await api.getDiagnostics()
      const text = JSON.stringify(pack, null, 2)
      await navigator.clipboard.writeText(text)
      setDiagMsg(t('errors.diagnostics_copied', 'Diagnostics copied to clipboard'))
    } catch {
      setDiagMsg(t('errors.diagnostics_failed', 'Could not copy diagnostics'))
    }
    window.setTimeout(() => setDiagMsg(''), 2500)
  }

  const run = (id: ErrorActionId) => {
    switch (id) {
      case 'use_energy_vad':
        void api.updateSettings({ vad_engine: 'energy' }).then(() => onRetryStart?.()).catch((err) => setDiagMsg(String(err?.message || err)))
        break
      case 'retry_start':
        onRetryStart?.()
        break
      case 'retry_daemon':
        onRetryDaemon?.()
        break
      case 'open_api':
        onOpenApi?.(classified.settingsTab || 'api')
        break
      case 'open_settings':
        onOpenSettings?.(classified.settingsTab || 'general')
        break
      case 'copy_diagnostics':
        void copyDiagnostics()
        break
      case 'dismiss':
        onDismiss()
        break
    }
  }

  const label = (id: ErrorActionId) => {
    switch (id) {
      case 'use_energy_vad':
        return t('errors.action_energy_vad', 'Use energy detection and restart')
      case 'retry_start':
        return t('errors.action_retry', 'Retry')
      case 'retry_daemon':
        return t('errors.action_reconnect', 'Reconnect engine')
      case 'open_api':
        return t('errors.action_api', 'API settings')
      case 'open_settings':
        return t('errors.action_settings', 'Settings')
      case 'copy_diagnostics':
        return t('errors.action_diagnostics', 'Copy diagnostics')
      case 'dismiss':
        return t('errors.action_dismiss', 'Dismiss')
    }
  }

  return (
    <div className="err-banner" role="alert">
      <div className="err-banner-main">
        <div className="err-banner-title">{title}</div>
        <div className="err-banner-msg">{detail}</div>
        {showRaw && <div className="err-banner-raw">{rawMessage}</div>}
        {diagMsg && <div className="err-banner-raw" style={{ color: 'var(--green, #22c55e)' }}>{diagMsg}</div>}
      </div>
      <div className="err-banner-actions">
        {classified.actions.map((id) => (
          <button
            key={id}
            type="button"
            className={id === 'dismiss' ? 'err-btn err-btn--ghost' : 'err-btn'}
            onClick={() => run(id)}
          >
            {label(id)}
          </button>
        ))}
      </div>
    </div>
  )
}
