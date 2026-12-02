import { useState } from 'react'
import { useTranslation } from '../i18n'
import setupCommands from './google-tts-setup.ps1?raw'

function openGuide(url: string) {
  if (window.electronAPI?.openExternal) void window.electronAPI.openExternal(url)
  else window.open(url, '_blank', 'noopener,noreferrer')
}

export function GoogleTtsSetup() {
  const { t } = useTranslation()
  const [copyStatus, setCopyStatus] = useState<'copied' | 'copy_failed' | null>(null)

  const copyCommands = async () => {
    try {
      await navigator.clipboard.writeText(setupCommands)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('copy_failed')
    }
  }

  return (
    <details className="offline-wizard google-tts-setup">
      <summary className="offline-wizard-title">{t('settings.tts.google_setup')}</summary>
      <ol className="offline-wizard-steps">
        <li>
          <span>{t('settings.tts.google_setup_project')}</span>
          <div className="offline-wizard-actions">
            <button type="button" className="s-btn"
              onClick={() => openGuide('https://docs.cloud.google.com/text-to-speech/docs/get-started')}>
              {t('settings.tts.google_setup_project_link')}
            </button>
          </div>
        </li>
        <li>
          <span>{t('settings.tts.google_setup_cli')}</span>
          <div className="offline-wizard-actions">
            <button type="button" className="s-btn"
              onClick={() => openGuide('https://docs.cloud.google.com/sdk/docs/install-sdk#windows')}>
              {t('settings.tts.google_setup_cli_link')}
            </button>
          </div>
        </li>
        <li>
          <span>{t('settings.tts.google_setup_login')}</span>
          <pre className="google-tts-commands"><code>{setupCommands.trimEnd()}</code></pre>
          <div className="offline-wizard-actions">
            <button type="button" className="s-btn" onClick={copyCommands}>
              {t('settings.tts.google_setup_copy')}
            </button>
            <span className="offline-wizard-status" role="status">
              {copyStatus && t(`settings.tts.google_setup_${copyStatus}`)}
            </span>
          </div>
        </li>
        <li><span>{t('settings.tts.google_setup_finish')}</span></li>
      </ol>
    </details>
  )
}
