import { useEffect, useState } from 'react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { useTranslation } from '../i18n'
import type { AppUpdateStatus } from '../types'
import { useFeedback } from './AppFeedback'

export function AppUpdateNotice({ busy }: { busy: boolean }) {
  const { t } = useTranslation()
  const { toast } = useFeedback()
  const [update, setUpdate] = useState<AppUpdateStatus>({ event: 'idle' })
  const [completedVersion, setCompletedVersion] = useState<string | null>(null)
  const [dismissedVersion, setDismissedVersion] = useState<string>()
  const [installing, setInstalling] = useState(false)

  useEffect(() => {
    let active = true
    let receivedEvent = false
    const unsubscribe = window.electronAPI?.onAppUpdateStatus?.(status => {
      receivedEvent = true
      if (active) setUpdate(status)
    })
    void window.electronAPI?.getAppUpdateStatus?.().then(status => {
      if (active && !receivedEvent) setUpdate(status)
    }).catch(() => {})
    void window.electronAPI?.getCompletedAppUpdate?.().then(version => {
      if (active) setCompletedVersion(version)
    }).catch(() => {})
    const show = () => setDismissedVersion(undefined)
    window.addEventListener('app-update-show', show)
    return () => {
      active = false
      unsubscribe?.()
      window.removeEventListener('app-update-show', show)
    }
  }, [])

  const { event, version } = update
  const showNotice = Boolean(version) && ['available', 'progress', 'downloaded', 'installing', 'error'].includes(event)
  const launching = installing || event === 'installing'
  const showCompletion = Boolean(completedVersion) && !busy && !launching
  const open = showNotice && !showCompletion && (launching || (!busy && dismissedVersion !== version))
  const close = () => { if (!launching) setDismissedVersion(version) }
  const dialogRef = useDialogFocus(open, close, '[data-update-later]')
  const closeCompletion = () => setCompletedVersion(null)
  const completionRef = useDialogFocus(showCompletion, closeCompletion)
  useEffect(() => {
    if (showCompletion && completedVersion) {
      void window.electronAPI?.markCompletedAppUpdateShown?.(completedVersion).catch(() => {})
    }
  }, [showCompletion, completedVersion])

  if (showCompletion && completedVersion) {
    return (
      <div className="app-modal-overlay" role="presentation" onClick={closeCompletion}>
        <div className="app-modal" ref={completionRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="app-update-completed-title" onClick={e => e.stopPropagation()}>
          <h3 id="app-update-completed-title" className="app-modal-title">{t('updates.completed_title', 'Update complete')}</h3>
          <p className="app-modal-body">
            {t('updates.completed_message', 'TranscribePro has been updated to v{version}.', { version: completedVersion })}
          </p>
          <div className="app-modal-actions">
            <button type="button" className="app-modal-btn app-modal-btn--primary" onClick={closeCompletion}>{t('common.confirm', 'OK')}</button>
          </div>
        </div>
      </div>
    )
  }
  if (!showNotice || !version) return null

  const ready = event === 'downloaded'
  const percent = Math.max(0, Math.min(100, Math.round(update.percent || 0)))
  const title = t('about.update_available', 'Update available: v{version}', { version })
  const message = launching
    ? t('settings.advanced.update_status_installing', 'Opening the installer…')
    : t(`settings.advanced.update_status_${event}`, update.message || '', { version, percent })
  const install = async () => {
    if (!ready || busy || launching) return
    if (!window.dispatchEvent(new Event('app-update-before-install', { cancelable: true }))) {
      toast(t('updates.save_before_install', 'Save your settings before installing the update.'), 'error')
      return
    }
    setInstalling(true)
    try {
      const result = await window.electronAPI?.installAppUpdate?.()
      if (!result?.ok) throw new Error('Installation did not start')
    } catch {
      toast(t('updates.install_failed', 'The installer could not start. Stop any active session and try again.'), 'error')
    } finally {
      setInstalling(false)
    }
  }

  return (
    <>
      <div className="conn-banner" role="status">
        <div className="conn-banner-text">
          <strong>{title}</strong>
          <span>{message}</span>
        </div>
        {!busy && !launching && <button type="button" className="conn-retry conn-retry--ghost" onClick={() => setDismissedVersion(undefined)}>
          {t('updates.view', 'View update')}
        </button>}
      </div>
      {open && (
        <div className="app-modal-overlay" role="presentation" onClick={close}>
          <div className="app-modal" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="app-update-title" onClick={e => e.stopPropagation()}>
            <h3 id="app-update-title" className="app-modal-title">{title}</h3>
            <p className="app-modal-body" role="status">{message}</p>
            {event === 'progress' && <progress max={100} value={percent} aria-label={message} />}
            {ready && !installing && <p className="app-modal-body">
              {t('updates.restart_hint', 'TranscribePro will close, open the installer, and reopen when installation is complete.')}
            </p>}
            {!launching && (
              <div className="app-modal-actions">
                <button type="button" className="app-modal-btn" data-update-later onClick={close}>{t('updates.later', 'Later')}</button>
                {ready && <button type="button" className="app-modal-btn app-modal-btn--primary" onClick={() => void install()}>
                  {t('updates.install_restart', 'Install and restart')}
                </button>}
                {event === 'error' && <button type="button" className="app-modal-btn app-modal-btn--primary" onClick={() => {
                  void window.electronAPI?.checkForAppUpdate?.().catch(() => {})
                }}>{t('errors.action_retry', 'Retry')}</button>}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
