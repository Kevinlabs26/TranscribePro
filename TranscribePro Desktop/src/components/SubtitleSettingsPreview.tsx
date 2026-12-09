import React, { useEffect, useState } from 'react'
import type { AppSettings } from '../types'
import { useTranslation } from '../i18n'
import { normalizeSubtitleMode } from '../shared/subtitleMode'
import type { ResolvedTheme } from '../shared/theme'
import { getCurrentResolvedTheme, resolvePanelSubtitleColor } from '../shared/subtitleColor'

type PreviewSettings = Partial<AppSettings>

export const SubtitleSettingsPreview: React.FC<{
  settings: PreviewSettings
  theme?: ResolvedTheme
}> = ({ settings, theme }) => {
  const { t } = useTranslation()
  const mode = normalizeSubtitleMode(settings.subtitle_mode)
  const [observedTheme, setObservedTheme] = useState<ResolvedTheme>(getCurrentResolvedTheme)

  useEffect(() => {
    const handleThemeChange = (event: Event) => {
      const detail = (event as CustomEvent<{ resolved?: ResolvedTheme }>).detail
      setObservedTheme(detail?.resolved ?? getCurrentResolvedTheme())
    }
    window.addEventListener('app-theme-change', handleThemeChange)
    return () => window.removeEventListener('app-theme-change', handleThemeChange)
  }, [])

  const activeTheme = theme ?? observedTheme

  return (
    <div className="subtitle-preview-grid">
      {(['panel', 'floating'] as const).map(kind => {
        const size = kind === 'panel' ? settings.subtitle_panel_font_size ?? 13 : settings.subtitle_floating_font_size ?? 18
        const isLightPanel = kind === 'panel' && activeTheme === 'light'
        const resolvedColor = isLightPanel
          ? resolvePanelSubtitleColor(settings.subtitle_color, 'light')
          : (settings.subtitle_color ?? '#ececec')
        const surfaceBackground = kind === 'floating'
          ? `rgba(0, 0, 0, ${settings.subtitle_opacity ?? 0.8})`
          : (isLightPanel ? '#f8fafc' : '#171717')
        const sourceColor = isLightPanel ? '#64748b' : 'rgba(255,255,255,0.85)'

        return (
          <div key={kind}>
            <p className="subtitle-preview-label">{t(kind === 'panel' ? 'settings.subtitle.panel_preview' : 'settings.subtitle.floating_window', kind === 'panel' ? 'Subtitle panel' : 'Floating subtitles')}</p>
            <div className="subtitle-preview-surface">
              <div
                className={`subtitle-preview subtitle-preview--${kind} subtitle-preview--${mode}`}
                style={{
                  fontSize: size,
                  color: resolvedColor,
                  background: surfaceBackground,
                  border: isLightPanel ? '1px solid rgba(15, 23, 42, 0.08)' : undefined,
                }}
              >
                {mode !== 'target_only' && (
                  <p style={{ fontSize: kind === 'floating' ? size * 0.8 : Math.max(11, size - 1), color: sourceColor }}>
                    {t('settings.subtitle.sample_source', 'Welcome to the meeting.')}
                  </p>
                )}
                {mode !== 'source_only' && (
                  <p style={{ fontWeight: kind === 'floating' ? 700 : 500 }}>
                    {t('settings.subtitle.sample_target', '欢迎参加会议。')}
                  </p>
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
