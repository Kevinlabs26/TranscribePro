/**
 * Blocking screen for a build below the published minimum version.
 *
 * It covers everything under the title bar (the window can still be moved,
 * minimized and closed) and only offers ways forward: install the downloaded
 * update, retry, or download it by hand. A running translation is not cut off;
 * the screen offers to stop it, which the installer needs anyway.
 */
import { useEffect, useState } from 'react'
import { useTranslation } from '../i18n'
import { githubReleasesUrl } from '../shared/product'
import type { UpdateRequirement } from '../shared/updatePolicy'
import type { AppUpdateStatus } from '../types'

export function useUpdateRequirement(): UpdateRequirement | null {
  const [requirement, setRequirement] = useState<UpdateRequirement | null>(null)
  useEffect(() => {
    let active = true
    const unsubscribe = window.electronAPI?.onUpdateRequirement?.((next) => { if (active) setRequirement(next) })
    void window.electronAPI?.getUpdateRequirement?.().then((next) => { if (active) setRequirement(next) }).catch(() => {})
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [])
  return requirement?.required ? requirement : null
}

interface Props {
  requirement: UpdateRequirement
  sessionActive: boolean
  onStopAll: () => void
}

export function UpdateRequiredOverlay({ requirement, sessionActive, onStopAll }: Props) {
  const { t } = useTranslation()
  const [update, setUpdate] = useState<AppUpdateStatus>({ event: 'idle' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    const unsubscribe = window.electronAPI?.onAppUpdateStatus?.((status) => { if (active) setUpdate(status) })
    void window.electronAPI?.getAppUpdateStatus?.().then((status) => { if (active) setUpdate(status) }).catch(() => {})
    // Make sure a download is under way as soon as the screen appears.
    void window.electronAPI?.checkForAppUpdate?.().catch(() => {})
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [])

  const retry = async () => {
    setBusy(true)
    try {
      await window.electronAPI?.refreshUpdateRequirement?.()
      await window.electronAPI?.checkForAppUpdate?.()
    } finally {
      setBusy(false)
    }
  }
  const install = async () => {
    setBusy(true)
    try {
      await window.electronAPI?.installAppUpdate?.()
    } finally {
      setBusy(false)
    }
  }
  const openDownload = () => { void window.electronAPI?.openExternal(githubReleasesUrl()) }

  const { event } = update
  const ready = event === 'downloaded'
  const installing = event === 'installing'
  const downloading = event === 'available' || event === 'progress' || event === 'checking'
  const failed = event === 'error' || event === 'disabled' || event === 'not-available'

  let statusText: string
  if (installing) statusText = t('update_required.installing', 'Opening the installer…')
  else if (ready) statusText = t('update_required.ready', 'The new version is downloaded and ready to install.')
  else if (event === 'progress') statusText = t('update_required.downloading_pct', 'Downloading the new version… {pct}%', { pct: Math.round(update.percent ?? 0) })
  else if (downloading) statusText = t('update_required.downloading', 'Downloading the new version…')
  else if (failed) statusText = t('update_required.failed', 'Automatic update did not work. Retry, or download the new version and install it by hand.')
  else statusText = t('update_required.preparing', 'Preparing the update…')

  return (
    <div className="update-required" role="alertdialog" aria-modal="true" aria-labelledby="update-required-title">
      <div className="update-required-card">
        <h2 id="update-required-title">{t('update_required.title', 'Update required')}</h2>
        <p>
          {t(
            'update_required.body',
            'Version {current} can no longer be used. Version {minimum} or later includes important security fixes; update to keep using TranscribePro.',
            { current: requirement.currentVersion, minimum: requirement.minimumVersion ?? '' },
          )}
        </p>
        <p className="update-required-status" aria-live="polite">{statusText}</p>
        {event === 'progress' && (
          <div className="update-required-bar" aria-hidden="true">
            <div style={{ width: `${Math.max(2, Math.min(100, update.percent ?? 0))}%` }} />
          </div>
        )}
        {ready && sessionActive && (
          <p className="update-required-note">
            {t('update_required.stop_first', 'Translation is still running. Stop it to install the update.')}
          </p>
        )}
        <div className="update-required-actions">
          {ready && sessionActive && (
            <button type="button" className="app-modal-btn" onClick={onStopAll}>
              {t('update_required.stop_all', 'Stop translation')}
            </button>
          )}
          {ready && (
            <button type="button" className="app-modal-btn app-modal-btn--primary" disabled={busy || installing || sessionActive} onClick={() => void install()}>
              {t('update_required.install', 'Restart and update')}
            </button>
          )}
          {failed && (
            <button type="button" className="app-modal-btn" disabled={busy} onClick={() => void retry()}>
              {t('update_required.retry', 'Retry')}
            </button>
          )}
          <button type="button" className={`app-modal-btn ${failed ? 'app-modal-btn--primary' : ''}`} onClick={openDownload}>
            {t('update_required.manual', 'Download manually')}
          </button>
        </div>
      </div>
    </div>
  )
}
