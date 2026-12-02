/**
 * BYO edition — honest open-source support page.
 * No fake Google login or paid checkout.
 */
import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from '../i18n'
import licenseText from '../../../LICENSE?raw'
import noticeText from '../../../NOTICE?raw'
import {
  APP_VERSION,
  githubIssuesUrl,
  githubReleasesUrl,
  githubRepoUrl,
} from '../shared/product'
import { api } from '../api/client'
import {
  BookIcon,
  DownloadIcon,
  KeyIcon,
  RefreshIcon,
  SlidersIcon,
  ZapIcon,
} from '../components/Icons'

const openUrl = async (url: string) => {
  const target = String(url || '').trim()
  if (!target) return
  try {
    if (window.electronAPI?.openExternal) {
      const res = await window.electronAPI.openExternal(target)
      if (res && typeof res === 'object' && 'ok' in res && !(res as { ok: boolean }).ok) {
        window.open(target, '_blank', 'noopener,noreferrer')
      }
      return
    }
    window.open(target, '_blank', 'noopener,noreferrer')
  } catch {
    window.open(target, '_blank', 'noopener,noreferrer')
  }
}

export const ByoSupportPage: React.FC = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  // Diagnostics: download the privacy-safe diagnostic pack to a file, or
  // copy a short text summary to the clipboard for quick paste into a
  // bug report. The user has to opt in - nothing is uploaded.
  const [diagBusy, setDiagBusy] = useState<'download' | 'copy' | null>(null)
  const [diagMsg, setDiagMsg] = useState<string>('')

  const handleDownloadDiag = async () => {
    if (diagBusy) return
    setDiagBusy('download')
    setDiagMsg('')
    try {
      const blob = await api.downloadDiagnostics()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `transcribepro-diagnostics-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`
      a.click()
      URL.revokeObjectURL(url)
      setDiagMsg(t('byo_support.diag_downloaded', 'Downloaded.'))
    } catch (e: any) {
      setDiagMsg(t('byo_support.diag_failed', `Failed: ${e?.message || 'unknown'}`))
    } finally {
      setDiagBusy(null)
    }
  }

  const handleCopyDiag = async () => {
    if (diagBusy) return
    setDiagBusy('copy')
    setDiagMsg('')
    try {
      const pack = await api.getDiagnostics()
      // Compact one-screen summary (avoids the giant log tails in the JSON).
      const lines: string[] = []
      lines.push(`TranscribePro v${APP_VERSION} diagnostics`)
      lines.push(`Captured: ${new Date().toISOString()}`)
      const os = (pack as any)?.os
      if (os) lines.push(`OS: ${os.platform || '?'} ${os.release || ''} ${os.arch || ''}`)
      const python = (pack as any)?.python
      if (python?.version) lines.push(`Python: ${python.version}`)
      const settings = (pack as any)?.settings
      if (settings) {
        const keys = Object.keys(settings).filter((k) => !k.includes('key') && !k.includes('secret'))
        lines.push(`Settings: ${keys.length} non-secret keys`)
      }
      const devices = (pack as any)?.devices
      if (devices && Array.isArray(devices)) lines.push(`Audio devices: ${devices.length}`)
      const lines_text = lines.join('\n')
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(lines_text)
      } else {
        // Fallback for environments without clipboard API
        const ta = document.createElement('textarea')
        ta.value = lines_text
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      setDiagMsg(t('byo_support.diag_copied', 'Copied to clipboard.'))
    } catch (e: any) {
      setDiagMsg(t('byo_support.diag_failed', `Failed: ${e?.message || 'unknown'}`))
    } finally {
      setDiagBusy(null)
    }
  }

  const cards = [
    {
      id: 'setup',
      icon: <KeyIcon size={18} />,
      title: t('byo_support.setup_title', 'Get set up'),
      desc: t(
        'byo_support.setup_desc',
        'Add a provider under Settings → API, or use Ollama / Offline mode for on-device translation.',
      ),
      points: [
        t('byo_support.setup_p1', 'Cloud API key (OpenAI-compatible / Groq)'),
        t('byo_support.setup_p2', 'Ollama for local translation'),
        t('byo_support.setup_p3', 'Offline: local ASR + Ollama + Windows voice'),
      ],
      primary: {
        label: t('byo_support.open_api', 'Open API settings'),
        onClick: () => navigate('/settings?tab=api'),
      },
      secondary: {
        label: t('byo_support.open_offline', 'Offline settings'),
        onClick: () => navigate('/settings?tab=api'),
      },
    },
    {
      id: 'updates',
      icon: <DownloadIcon size={18} />,
      title: t('byo_support.updates_title', 'Updates'),
      desc: t(
        'byo_support.updates_desc',
        'Download the latest Windows installer from GitHub Releases. In-app check uses the same Releases API by default.',
      ),
      points: [
        t('byo_support.updates_p1', 'Installer builds for Windows x64'),
        t('byo_support.updates_p2', 'Settings → Advanced → Check for updates'),
        t('byo_support.updates_p3', 'No account required to update'),
      ],
      primary: {
        label: t('byo_support.open_releases', 'Open Releases'),
        onClick: () => openUrl(githubReleasesUrl()),
      },
      secondary: {
        label: t('byo_support.open_update_settings', 'Update settings'),
        onClick: () => navigate('/settings?tab=advanced'),
      },
    },
    {
      id: 'help',
      icon: <BookIcon size={18} />,
      title: t('byo_support.help_title', 'Help & source'),
      desc: t(
        'byo_support.help_desc',
        'Report bugs, request features, or browse the code. Apache-2.0 — contributions welcome.',
      ),
      points: [
        t('byo_support.help_p1', 'GitHub Issues for bugs & ideas'),
        t('byo_support.help_p2', 'Full source under Apache-2.0'),
        t('byo_support.help_p3', 'Copy diagnostics from Settings if stuck'),
      ],
      primary: {
        label: t('byo_support.open_issues', 'Issues'),
        onClick: () => openUrl(githubIssuesUrl()),
      },
      secondary: {
        label: t('byo_support.open_repo', 'Repository'),
        onClick: () => openUrl(githubRepoUrl()),
      },
    },
  ] as const

  return (
    <div className="byo">
      <header className="byo-header">
        <h1 className="byo-title">{t('sidebar.support', 'About')}</h1>
        <p className="byo-lead">
          {t(
            'byo_support.no_cloud_desc',
            'Configure your own provider keys in Settings. Provider usage is billed by the provider; local engines run on your computer.',
          )}
        </p>
      </header>

      <div className="byo-paths" role="group" aria-label={t('byo_support.quick_paths', 'Quick paths')}>
        <button type="button" className="byo-chip" onClick={() => navigate('/settings?tab=api')}>
          <KeyIcon size={14} />
          {t('byo_support.chip_api', 'API keys')}
        </button>
        <button type="button" className="byo-chip" onClick={() => navigate('/settings?tab=mt')}>
          <RefreshIcon size={14} />
          {t('byo_support.chip_ollama', 'Ollama')}
        </button>
        <button type="button" className="byo-chip" onClick={() => navigate('/settings?tab=api')}>
          <ZapIcon size={14} />
          {t('byo_support.chip_offline', 'Offline mode')}
        </button>
        <button type="button" className="byo-chip" onClick={() => navigate('/')}>
          {t('byo_support.chip_console', 'Open console')}
        </button>
      </div>

      <div className="byo-grid">
        {cards.map((card) => (
          <article key={card.id} className={`byo-card byo-card--${card.id}`}>
            <div className="byo-card-top">
              <span className="byo-card-icon" aria-hidden>
                {card.icon}
              </span>
              <h2 className="byo-card-title">{card.title}</h2>
            </div>
            <p className="byo-card-desc">{card.desc}</p>
            <ul className="byo-card-list">
              {card.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <div className="byo-card-actions">
              <button type="button" className="byo-btn byo-btn--primary" onClick={card.primary.onClick}>
                {card.primary.label}
              </button>
              <button type="button" className="byo-btn byo-btn--ghost" onClick={card.secondary.onClick}>
                {card.secondary.label}
              </button>
            </div>
            {card.id === 'help' && (
              <details className="byo-license">
                <summary>{t('byo_support.license')}</summary>
                <h3>LICENSE</h3>
                <pre tabIndex={0} aria-label="LICENSE">{licenseText}</pre>
                <h3>NOTICE</h3>
                <pre tabIndex={0} aria-label="NOTICE">{noticeText}</pre>
              </details>
            )}
          </article>
        ))}

        <article className="byo-card byo-card--diagnostics">
          <div className="byo-card-top">
            <span className="byo-card-icon" aria-hidden>
              <SlidersIcon size={18} />
            </span>
            <h2 className="byo-card-title">{t('byo_support.diag_title', 'Diagnostics')}</h2>
          </div>
          <p className="byo-card-desc">
            {t(
              'byo_support.diag_desc',
              'When something is stuck, grab a snapshot of the app state (settings, devices, recent logs). The pack is privacy-safe - API keys are stripped. Nothing is uploaded automatically.',
            )}
          </p>
          {diagMsg && <p className="byo-diag-msg" role="status">{diagMsg}</p>}
          <div className="byo-card-actions">
            <button
              type="button"
              className="byo-btn byo-btn--primary"
              disabled={!!diagBusy}
              onClick={() => void handleDownloadDiag()}
            >
              {diagBusy === 'download'
                ? t('byo_support.diag_working', 'Working...')
                : t('byo_support.diag_download', 'Download diagnostic pack')}
            </button>
            <button
              type="button"
              className="byo-btn byo-btn--ghost"
              disabled={!!diagBusy}
              onClick={() => void handleCopyDiag()}
            >
              {diagBusy === 'copy'
                ? t('byo_support.diag_working', 'Working...')
                : t('byo_support.diag_copy', 'Copy short summary')}
            </button>
          </div>
        </article>
      </div>
    </div>
  )
}
